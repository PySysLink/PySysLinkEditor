import { Selectable } from "../interfaces/Selectable";
import { Movable, isMovable } from "../interfaces/Movable";
import { CanvasElement } from "../interfaces/CanvasElement";
import { CommunicationManager } from "./CommunicationManager";
import { BlockRenderInformation, IdType, JsonData } from "../../shared/JsonTypes";
import { isRotatable, RotationDirection } from "../interfaces/Rotatable";
import { Copiable } from "../interfaces/Copiable";
import { getCanvasOrigin, getNonce } from "../../shared/util";
import { ElementManager } from "../interfaces/ElementManager";
import { collectIdsInLinkData } from "../../shared/Link";
import { LinkInteractionManager } from "../managers/LinkInteractionManager";
import { isResizeable, Resizeable, ResizeMode } from "../interfaces/Resizeable";


type ClipboardPayload = {
    kind: "pysyslink-copy";
    version: 1;
    center: { x: number; y: number };
    idsToReplace: IdType[];
    data: JsonData;
};

export class SelectableManager extends ElementManager {
    private snappingToGrid = true;

    private snapAppliedTotalX: number = 0;
    private snapAppliedTotalY: number = 0;
    private readonly GRID_SIZE = 10;

    private initialPositionOfEachMovable: Map<IdType, { x: number; y: number }> = new Map();

    private dragStartX = 0;
    private dragStartY = 0;

    private dragThreshold = 5; // Minimum distance to detect a drag
    private isDragging = false;

    private pendingRotations = 0;
    private rotationTimer: number | null = null;
    private pendingRotationDirection: RotationDirection = "clockwise";

    private currentMousePositionX = 0;
    private currentMousePositionY = 0;

    private rotationCallbacks: ((rotationDirection: RotationDirection, centralX: number, centralY: number, selectedSelectableIds: IdType[]) => void)[] = [];

    private selectionBox: HTMLElement | null = null;

    private communicationManager: CommunicationManager;
    private canvas: HTMLElement;

    private getZoomLevelReal: () => number;

    private registeredSelectableLists: (() => Selectable[])[] = [];
    private linkInteractionManager: LinkInteractionManager | undefined = undefined;

    private onMouseUpCallbacks: (() => void)[] = [];
    private onMouseMoveCallbacks: ((e: MouseEvent) => void)[] = [];


    constructor(communicationManager: CommunicationManager, canvas: HTMLElement, getZoomLevelReal: () => number) {
        super();
        this.communicationManager = communicationManager;
        this.canvas = canvas;
        this.getZoomLevelReal = getZoomLevelReal;

        this.canvas.addEventListener('mousedown', this.onMouseDownInCanvas);

        document.addEventListener('keydown', this.onKeyDown);

        document.addEventListener('mousemove', this.recordMousePosition);
    }

    public registerLinkInteractionManager(linkInteractionManager: LinkInteractionManager): void {
        this.linkInteractionManager = linkInteractionManager;
    }
    
    private recordMousePosition = (e: MouseEvent): void => {
        this.currentMousePositionX = e.clientX;
        this.currentMousePositionY = e.clientY;
    };

    private onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === 'Delete') {
            this.communicationManager.print(`Delete called`);
            const selectedSelectables = this.getSelectedSelectables();
            this.communicationManager.freeze();
            selectedSelectables.forEach(selectable => {
                this.communicationManager.print(`Delete selectable`);
                selectable.delete(this.communicationManager);
            });
            this.communicationManager.unfreeze();
            
            this.unselectAll();
            return;
        } 

        const isCtrlOrCmd = e.ctrlKey || e.metaKey;

        if (isCtrlOrCmd && e.key.toLowerCase() === 'c') {
            e.preventDefault();
            e.stopPropagation();
            this.copySelectedToClipboard();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'v') {
            e.preventDefault();
            e.stopPropagation();
            this.pasteFromClipboard();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'r') {
            e.preventDefault(); // prevent browser refresh
            e.stopPropagation(); // prevent event from bubbling up

            // remember direction of this keypress (Shift => counterclockwise)
            this.pendingRotationDirection = e.shiftKey ? "counterClockwise" : "clockwise";

            this.pendingRotations++;
            if (this.rotationTimer !== null) {
                clearTimeout(this.rotationTimer);
            }

            this.rotationTimer = window.setTimeout(() => {
                this.rotateSelectables(this.pendingRotationDirection);
                this.pendingRotations = 0;
                this.rotationTimer = null;
            }, 300); 
            return;
        }
    };

    private setDragging(value: boolean) {
        this.isDragging = value;
        this.communicationManager.setIsDragging(value);

        this.snapAppliedTotalX = 0;
        this.snapAppliedTotalY = 0;

        this.initialPositionOfEachMovable.clear();
        this.getSelectableList().forEach(selectable => {
            if (isMovable(selectable)) {
                const position = selectable.getPosition(this.communicationManager);
                if (position) {
                    this.initialPositionOfEachMovable.set(selectable.getId(), { x: position.x, y: position.y });
                }
            }
        });
        
        if (this.isDragging) {
            this.communicationManager.freeze();
        } else {
            this.communicationManager.unfreeze();
        }
    }

    public updateSelectablesCallbacks(): void {
        this.getSelectableList().forEach(selectable => {
            selectable.addOnMouseDownListener("selectable_manager", this.onMouseDownInSelectable);
        });
    }

    public addCallbackToSelectable(selectable: Selectable): void {
        selectable.addOnMouseDownListener("selectable_manager", this.onMouseDownInSelectable);
    }

    private getSelectableList(): Selectable[] {
        return this.registeredSelectableLists.flatMap(getSelectableList => getSelectableList());
    }

    private unselectAll(): void {
        this.getSelectableList().forEach(selectable => selectable.unselect());
    }

    public getSelectedSelectables(): Selectable[] {
        return this.getSelectableList().filter(selectable => selectable.isSelected());
    }

    public registerSelectableList(getSelectableList: () => Selectable[]): void {
        this.registeredSelectableLists.push(getSelectableList);
    }

    private onMouseDownInSelectable = (canvasElement: CanvasElement, e: MouseEvent): void => {
        this.communicationManager.print(`[link log]: Mouse down event happened`);
        let selectable: Selectable;
        if (!(canvasElement instanceof Selectable)) {
            return;
        }
        else {
            selectable = canvasElement as Selectable;
        }
        
        // Ignore Ctrl + Left Click
        if (e.button === 0 && (e.ctrlKey || e.metaKey)) {
            this.communicationManager.print(`[link log]: Ctrl + Left Click ignored`);
            return;
        }
        if (e.button === 0) {
            this.communicationManager.print(`button not 1`);
            let wasSelectableSelected = selectable.isSelected();
            if (!selectable.isSelected()) {
                if (e.shiftKey) {
                    // Toggle selection if Shift is pressed
                    this.communicationManager.print(`Toggle` );

                    selectable.select();
                } else {
                    // Clear selection and select only this block
                    this.communicationManager.print(`Select only selectable: ${selectable}`);

                    this.unselectAll();
                    selectable.select();
                }
            }

            this.communicationManager.print(`Selectable selected: ${selectable.isSelected()}`);


            // Store the initial mouse position
            this.dragStartX = e.clientX;
            this.dragStartY = e.clientY;
            this.setDragging(false); // Reset dragging state
        
            // Add a temporary mousemove listener to detect drag threshold
            const onMouseMoveThreshold = (moveEvent: MouseEvent) => {
                const deltaX = Math.abs(moveEvent.clientX - this.dragStartX);
                const deltaY = Math.abs(moveEvent.clientY - this.dragStartY);
        
                if (deltaX > this.dragThreshold || deltaY > this.dragThreshold) {
                    // Exceeded drag threshold, start dragging
                    this.setDragging(true);
                    this.communicationManager.freeze();
                    this.communicationManager.print(`Drag started`);

                    document.removeEventListener('mousemove', onMouseMoveThreshold);
        
                    // Start dragging selected blocks
                    if (!selectable.isSelected()) {
                        // If the block is not already selected, add it to the selection
                        selectable.select();
                    }
                    document.addEventListener('mousemove', this.onMouseMoveDrag);
                    document.addEventListener('mouseup', this.onMouseUpDrag);
                }
            };
        
            document.addEventListener('mousemove', onMouseMoveThreshold);
        
            // Handle mouseup to detect a simple click
            const onMouseUpThreshold = () => {
                document.removeEventListener('mousemove', onMouseMoveThreshold);
                document.removeEventListener('mouseup', onMouseUpThreshold);
        
                if (!this.isDragging) {
                    // If no drag occurred, treat it as a simple click
                    if (e.shiftKey) {
                        // Toggle selection if Shift is pressed
                        if (wasSelectableSelected) {
                            selectable.unselect();
                        }
                    } else {
                        // Clear selection and select only this block
                        this.unselectAll();
                        selectable.select();
                    }
                }
                this.communicationManager.print(`Selectable selected 2: ${selectable.isSelected()}`);
            };
        
            document.addEventListener('mouseup', onMouseUpThreshold);
        }
    };

    private onMouseDownInCanvas = (e: MouseEvent): void => {
        if (e.button !== 0) {
            return;
        }

        this.onMouseUpSelectionBox(); // To clear badly remobed boxes
        if (e.target !== this.canvas) {
            return; // Ignore clicks on child elements
        }
        this.startBoxSelection(e);
    };

    private startBoxSelection(e: MouseEvent): void {
        this.unselectAll();
        
        const { x: adjustedX, y: adjustedY } = this.screenToCanvas(e.clientX, e.clientY);
    
        this.selectionBox = document.createElement('div');
        this.selectionBox.className = 'selection-box';
        this.canvas.appendChild(this.selectionBox);
    
        this.dragStartX = adjustedX;
        this.dragStartY = adjustedY;
    
        this.selectionBox.style.left = `${getCanvasOrigin(this.canvas, "x") + this.dragStartX}px`;
        this.selectionBox.style.top = `${getCanvasOrigin(this.canvas, "y") + this.dragStartY}px`;
    
        document.addEventListener('mousemove', this.onMouseMoveSelectionBox);
        document.addEventListener('mouseup', this.onMouseUpSelectionBox);
    }


    public onMouseUpDrag = (): void => {
        console.log(`Drag ended, mouse up`);

        document.removeEventListener('mousemove', this.onMouseMoveDrag);
        document.removeEventListener('mouseup', this.onMouseUpDrag);

        this.communicationManager.updatePortAttachment(this.getSelectedSelectables().map(s => s.getId()));
        this.onMouseUpCallbacks.forEach(callback => callback());
        this.setDragging(false);
    };

    private onMouseUpSelectionBox = (): void => {
        if (this.selectionBox) {
            try {
                this.canvas.removeChild(this.selectionBox);
            } catch (e) {}
            // End box selection
            this.selectionBox = null;
        }

        document.removeEventListener('mousemove', this.onMouseMoveSelectionBox);
        document.removeEventListener('mouseup', this.onMouseUpSelectionBox);
    };

    private onMouseMoveSelectionBox = (e: MouseEvent): void => {
        if ((e.buttons & 1) === 0) {
            // The button was released where we could not see it, e.g. outside the webview
            this.onMouseUpSelectionBox();
            return;
        }

        this.communicationManager.print(`Mouse move selection box` );
        if (this.selectionBox) {
            // Update selection box size
            const { x: adjustedX, y: adjustedY } = this.screenToCanvas(e.clientX, e.clientY);

            const scaledWidth = (adjustedX - this.dragStartX);
            const scaledHeight = (adjustedY - this.dragStartY);

            this.selectionBox.style.left = `${getCanvasOrigin(this.canvas, "x") + Math.min(this.dragStartX, adjustedX)}px`;
            this.selectionBox.style.top = `${getCanvasOrigin(this.canvas, "y") + Math.min(this.dragStartY, adjustedY)}px`;
            this.selectionBox.style.width = `${Math.abs(scaledWidth)}px`;
            this.selectionBox.style.height = `${Math.abs(scaledHeight)}px`;
    
            // Update selected blocks based on the selection box
            this.updateSelectionBox();
        }
    };

    private updateSelectionBox(): void {
        const boxRect = this.selectionBox!.getBoundingClientRect();

        this.getSelectableList().forEach(selectable => {
            const selectableEl = selectable.getElement();
            if (selectableEl) {
                const blockRect = selectableEl.getBoundingClientRect();

                const condition = selectable.selectCondition();

                const toBeSelected =
                    condition === "Intersect"
                        ? (
                            blockRect.left < boxRect.right &&
                            blockRect.right > boxRect.left &&
                            blockRect.top < boxRect.bottom &&
                            blockRect.bottom > boxRect.top
                        )
                        : (
                            blockRect.left >= boxRect.left &&
                            blockRect.right <= boxRect.right &&
                            blockRect.top >= boxRect.top &&
                            blockRect.bottom <= boxRect.bottom
                        );

                if (toBeSelected) {
                    selectable.select();
                } else {
                    selectable.unselect();
                }
            }
        });
    }

    public onMouseMoveDrag = (e: MouseEvent): void => {        
        this.communicationManager.print(`Drag move`);

        const scaledDeltaX = (e.clientX - this.dragStartX) / this.getZoomLevelReal();
        const scaledDeltaY = (e.clientY - this.dragStartY) / this.getZoomLevelReal();
        
        if (this.isDragging) {
            this.moveAllSelectables(scaledDeltaX, scaledDeltaY);


            this.dragStartX = e.clientX;
            this.dragStartY = e.clientY;
        }

        this.onMouseMoveCallbacks.forEach(callback => {
            callback(e);
        });
    };

    private moveAllSelectables(scaledDeltaX: number, scaledDeltaY: number): void {
        let selectedSelectables = this.getSelectedSelectables();
        this.communicationManager.freezeLocalJsonCallback();
        this.communicationManager.freezeLinkUpdates();

        if (!this.snappingToGrid) {
            selectedSelectables.forEach(selectable => {
                if (isMovable(selectable)) {
                    selectable.moveDelta(scaledDeltaX, scaledDeltaY, this.communicationManager, selectedSelectables);
                }
            });
        } else {
            
            this.snapAppliedTotalX += scaledDeltaX;
            this.snapAppliedTotalY += scaledDeltaY;

            selectedSelectables.forEach(selectable => {
                if (isMovable(selectable)) {
                    const currentPosition = selectable.getPosition(this.communicationManager);
                    const initialPosition = this.initialPositionOfEachMovable.get(selectable.getId());
                    let expectedPosition : {x: number, y: number} | undefined = undefined;
                    if (currentPosition && initialPosition) {
                        expectedPosition = {
                            x: initialPosition.x + this.snapAppliedTotalX,
                            y: initialPosition.y + this.snapAppliedTotalY
                        };
                    }
                    if (expectedPosition) {
                        const expectedPositionRoundedX = Math.round(expectedPosition.x / this.GRID_SIZE) * this.GRID_SIZE;
                        const expectedPositionRoundedY = Math.round(expectedPosition.y / this.GRID_SIZE) * this.GRID_SIZE;

                        selectable.moveTo(expectedPositionRoundedX, expectedPositionRoundedY, this.communicationManager, selectedSelectables);
                        this.communicationManager.print(`Expected position during snap move: ${expectedPosition.x}, ${expectedPosition.y}`);
                    }
                }
            });
        }

        this.communicationManager.unfreezeLinkUpdates(false);
        this.communicationManager.unfreezeLocalJsonCallback();
    }

    public rotateSelectables(rotationDirection: RotationDirection): void {
        this.communicationManager.freeze();
        while (this.pendingRotations > 0) {
            let centerPosition = { x: 0, y: 0 };
            let count = 0;

            this.communicationManager.print(`Rotate selectables`);
            const selectedSelectables = this.getSelectedSelectables();

            this.communicationManager.freezeLinkUpdates();

            selectedSelectables.forEach(selectable => {
                if (isMovable(selectable)) {
                    const position = selectable.getPositionForRotation(this.communicationManager);
                    if (position) {
                        centerPosition.x += position.x; 
                        centerPosition.y += position.y; 
                        count++;
                    }
                }
                if (isRotatable(selectable)) {
                    if (rotationDirection === "counterClockwise") {
                        selectable.rotateCounterClockwise(this.communicationManager, selectedSelectables);
                    } else {
                        selectable.rotateClockwise(this.communicationManager, selectedSelectables);
                    }
                }
            });

            if (count > 0) {
                centerPosition.x /= count;
                centerPosition.y /= count;

                console.log(`Center position for rotation: ${centerPosition.x}, ${centerPosition.y}`);

                selectedSelectables.forEach(selectable => {
                    if (isMovable(selectable)) {
                        if (rotationDirection === "counterClockwise") {
                            selectable.moveCounterClockwiseAround(centerPosition.x, centerPosition.y, this.communicationManager, selectedSelectables);
                        } else {
                            selectable.moveClockwiseAround(centerPosition.x, centerPosition.y, this.communicationManager, selectedSelectables);
                        }
                    }
                });

                this.rotationCallbacks.forEach(callback => {
                    callback(rotationDirection, centerPosition.x, centerPosition.y, selectedSelectables.map(s => s.getId()));
                });

                this.communicationManager.updateLinksSourceTargetPosition(selectedSelectables.map(s => s.getId()), true);
            }

            this.communicationManager.unfreezeLinkUpdates();

            this.pendingRotations--;
        }
        this.communicationManager.unfreeze();
    }

    public addOnMouseMoveListener(callback: (e: MouseEvent) => void): void {
        this.onMouseMoveCallbacks.push(callback);
    }
    
    public addOnMouseUpListener(callback: () => void): void {
        this.onMouseUpCallbacks.push(callback);
    }

    public addRotationListener(callback: (rotationDirection: RotationDirection, centralX: number, centralY: number, selectedSelectableIds: IdType[]) => void): void {
        this.rotationCallbacks.push(callback);
    }

    public toggleGridSnapping(checked: boolean): void {
        this.snappingToGrid = checked;
        console.log(`Grid snapping set to: ${this.snappingToGrid}`);
    }

    public isGridSnappingActive(): boolean {
        return this.snappingToGrid;
    }

    private isResizing: boolean = false;
    private resizingResizeable: Resizeable | undefined = undefined;
    private resizeMode: ResizeMode | null = null;
    private resizeStart: {
        x: number;
        y: number;
        width: number;
        height: number;
        resizeableX: number;
        resizeableY: number;
        rotation: number;
        zoom: number;
    } | null = null;


    public startResize = (resizeableId: IdType, e: MouseEvent, mode: ResizeMode): void => {
        if (e.button !== 0) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        const resizeableSelectable = this.getSelectableList().find(s => s.getId() === resizeableId);
        if (!resizeableSelectable) {
            return;
        }

        if (isResizeable(resizeableSelectable)) {
            const rect = resizeableSelectable.getWidthAndHeight();
            this.isResizing = true;
            this.resizeMode = mode;

            let resizeableX = e.clientX;
            let resizeableY = e.clientY;
            if (isMovable(resizeableSelectable)) {
                const position = resizeableSelectable.getPosition(this.communicationManager);
                if (position) {
                    resizeableX = position.x;
                    resizeableY = position.y;
                }
            }
            const rotation = isRotatable(resizeableSelectable)
                ? resizeableSelectable.getRotation(this.communicationManager)
                : 0;
            this.resizeStart = {
                x: e.clientX,
                y: e.clientY,
                width: rect.width,
                height: rect.height,
                resizeableX,
                resizeableY,
                rotation,
                zoom: this.getZoomLevelReal()
            };
            this.resizingResizeable = resizeableSelectable;

            this.communicationManager.freeze();
            document.addEventListener('mousemove', this.onResizeMouseMove);
            document.addEventListener('mouseup', this.onResizeMouseUp);   
        }
    };

    private onResizeMouseMove = (e: MouseEvent): void => {
        if (!this.isResizing || !this.resizeStart || !this.resizeMode || !this.resizingResizeable) {
            return;
        }

        const screenDx = (e.clientX - this.resizeStart.x) / this.resizeStart.zoom;
        const screenDy = (e.clientY - this.resizeStart.y) / this.resizeStart.zoom;
        const radians = this.resizeStart.rotation * Math.PI / 180;
        const cos = Math.round(Math.cos(radians));
        const sin = Math.round(Math.sin(radians));
        const dx = cos * screenDx + sin * screenDy;
        const dy = -sin * screenDx + cos * screenDy;

        const constraints = this.resizingResizeable.getResizeConstraints();

        const snapDelta = (delta: number): number => this.snappingToGrid
            ? Math.round(delta / (this.GRID_SIZE * 2)) * (this.GRID_SIZE * 2)
            : delta;
        const horizontalDelta = this.resizeMode.includes("r")
            ? snapDelta(dx)
            : this.resizeMode.includes("l") ? -snapDelta(dx) : 0;
        const verticalDelta = this.resizeMode.includes("b")
            ? snapDelta(dy)
            : this.resizeMode.includes("t") ? -snapDelta(dy) : 0;

        const width = this.clamp(
            this.resizeStart.width + horizontalDelta,
            constraints.minWidth,
            constraints.maxWidth
        );
        const height = this.clamp(
            this.resizeStart.height + verticalDelta,
            constraints.minHeight,
            constraints.maxHeight
        );

        const widthChange = width - this.resizeStart.width;
        const heightChange = height - this.resizeStart.height;
        const centerShiftX = this.resizeMode.includes("l")
            ? -widthChange / 2
            : this.resizeMode.includes("r") ? widthChange / 2 : 0;
        const centerShiftY = this.resizeMode.includes("t")
            ? -heightChange / 2
            : this.resizeMode.includes("b") ? heightChange / 2 : 0;
        const worldCenterShiftX = cos * centerShiftX - sin * centerShiftY;
        const worldCenterShiftY = sin * centerShiftX + cos * centerShiftY;
        const x = this.resizeStart.resizeableX + worldCenterShiftX - widthChange / 2;
        const y = this.resizeStart.resizeableY + worldCenterShiftY - heightChange / 2;


        this.communicationManager.freezeLocalJsonCallback();

        this.resizingResizeable.setWidthAndHeight(
            width,
            height,
            this.communicationManager
        );

        if (isMovable(this.resizingResizeable)) {
            this.resizingResizeable.moveTo(x, y, this.communicationManager, this.getSelectedSelectables());
        }

        this.communicationManager.unfreezeLocalJsonCallback();
    };

    private clamp(value: number, min: number, max: number): number {
        return Math.min(Math.max(value, min), max);
    }

    private onResizeMouseUp = (e: MouseEvent): void => {
        document.removeEventListener('mousemove', this.onResizeMouseMove);
        document.removeEventListener('mouseup', this.onResizeMouseUp);
        this.communicationManager.unfreeze();

        if (!this.isResizing || !this.resizeMode || !this.resizingResizeable) {
            return;
        }

        this.isResizing = false;
        this.resizeMode = null;
        this.resizeStart = null;
        this.resizingResizeable = undefined;
    };

    private replaceIdsInJson(json: JsonData, idsToReplace: IdType[]): JsonData {
        const idMap = new Map<IdType, IdType>();

        for (const id of idsToReplace) {
            if (!idMap.has(id)) {
                idMap.set(id, getNonce());
            }
        }

        let dataJson = JSON.stringify(json);

        for (const [oldId, newId] of idMap) {
            dataJson = dataJson.replaceAll(
                `"${oldId}"`,
                `"${newId}"`
            );
        }

        return JSON.parse(dataJson) as JsonData;

    }

    private copySelectedToClipboard(): void {
        const selectedSelectables = this.getSelectedSelectables();

        const copiedFragments: JsonData[] = [];
        let idsToReplace: IdType[] = [];

        for (const selectable of selectedSelectables) {
            if (typeof (selectable as any).copy === "function") {
                    const [fragment, idToReplace] = (selectable as Copiable).copy(
                    selectedSelectables,
                    this.communicationManager
                );
                if (fragment) {
                    copiedFragments.push(fragment);
                    idsToReplace.push(...idToReplace);
                }
            }
        }

        idsToReplace = [...new Set(idsToReplace)];
        
        const merged: JsonData = {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: copiedFragments.flatMap(f => f.blocks ?? []),
            links: copiedFragments.flatMap(f => f.links ?? []),
            subsystems: copiedFragments.flatMap(f => f.subsystems ?? [])
        };

        
        const positions: {x: number, y: number}[] = [];
        selectedSelectables.forEach(selectable => {
            if (isMovable(selectable)) {
                const position = selectable.getPosition(this.communicationManager);
                if (position) {
                    positions.push(position);
                }
            }
        });

        let center = {
            x: this.currentMousePositionX,
            y: this.currentMousePositionY
        };

        if (positions.length > 0) {
            const minX = Math.min(...positions.map(p => p.x));
            const maxX = Math.max(...positions.map(p => p.x));
            const minY = Math.min(...positions.map(p => p.y));
            const maxY = Math.max(...positions.map(p => p.y));

            center = {
                x: (minX + maxX) / 2,
                y: (minY + maxY) / 2
            };
        }


        const payload: ClipboardPayload = {
            kind: "pysyslink-copy",
            version: 1,
            center: center,
            idsToReplace: idsToReplace,
            data: merged
        };

        navigator.clipboard.writeText(JSON.stringify(payload, null, 2));    
    }

    private idsToSelectAndMove: IdType[] | undefined = undefined;
    private movementDeltaForSelectablesX = 0;
    private movementDeltaForSelectablesY = 0;

    private async pasteFromClipboard() {
        const payloadText = await navigator.clipboard.readText(); 
        const payload = JSON.parse(payloadText) as ClipboardPayload;

        const dataReplacedIds = this.replaceIdsInJson(payload.data, payload.idsToReplace);
        
        this.idsToSelectAndMove = [];
        dataReplacedIds.blocks?.forEach(b => this.idsToSelectAndMove?.push(b.id));
        dataReplacedIds.links?.forEach(l => this.idsToSelectAndMove?.push(l.id));
        dataReplacedIds.subsystems?.forEach(s => this.idsToSelectAndMove?.push(s.id));

        const canvasPosition = this.computeCanvasPosition(this.currentMousePositionX, this.currentMousePositionY);
        this.movementDeltaForSelectablesX = canvasPosition.x - payload.center.x;
        this.movementDeltaForSelectablesY = canvasPosition.y - payload.center.y;

        console.log(`currentMousePositionX: ${this.currentMousePositionX }`);
        console.log(`this.getZoomLevelReal(): ${this.getZoomLevelReal()}`);
        console.log(`movementDeltaForSelectablesX: ${this.movementDeltaForSelectablesX}`);
        this.unselectAll();

        this.communicationManager.freeze();
        this.communicationManager.pasteJson(dataReplacedIds);
        this.communicationManager.unfreeze();
    }

    private computeCanvasPosition(x: number, y: number): { x: number; y: number } {
        return this.screenToCanvas(x, y);
    }

    private screenToCanvas(x: number, y: number): { x: number; y: number } {
        const rect =
            this.canvas.getBoundingClientRect();

        const zoom =
            this.getZoomLevelReal();

        return {
            x: (x - rect.left) / zoom - this.canvas.clientLeft - getCanvasOrigin(this.canvas, "x"),
            y: (y - rect.top) / zoom - this.canvas.clientTop - getCanvasOrigin(this.canvas, "y")
        };
    }

    updateFromJson(json: JsonData): void {
        if (this.idsToSelectAndMove)
        {
            this.unselectAll();
            this.getSelectableList().forEach(selectable => 
            {
                if (this.idsToSelectAndMove?.includes(selectable.getId())) {
                    selectable.select();
                }
            });

            console.log(`idsToSelectAndMove: ${this.idsToSelectAndMove}`);
            console.log(`link id-s available: ${this.linkInteractionManager?.links.map(link => link.id)}`);
            
            this.linkInteractionManager?.links.forEach(link => {
                if (this.idsToSelectAndMove?.includes(link.id)) {
                    link.selectNodesAndSegments();
                }
            });

            this.idsToSelectAndMove = undefined;

            let selectedSelectables = this.getSelectedSelectables();
            console.log(`Selected selectables after paste: ${selectedSelectables.map(selectable => selectable.getId())}`);
            selectedSelectables.forEach(selectable =>
            {
                if (isMovable(selectable)) {
                    if (!this.snappingToGrid) {
                        selectable.moveDelta(this.movementDeltaForSelectablesX, this.movementDeltaForSelectablesY, this.communicationManager, selectedSelectables);
                    }
                    else {
                        const snappedMovementDeltaForSelectablesX = Math.round(this.movementDeltaForSelectablesX / this.GRID_SIZE) * this.GRID_SIZE;
                        const snappedMovementDeltaForSelectablesY = Math.round(this.movementDeltaForSelectablesY / this.GRID_SIZE) * this.GRID_SIZE;
                        selectable.moveDelta(snappedMovementDeltaForSelectablesX, snappedMovementDeltaForSelectablesY, this.communicationManager, selectedSelectables);
                    }
                } 
            });

            console.log(`Selected selectables now: ${this.getSelectedSelectables().map(selectable => selectable.getId())}`);

        }
    }
}