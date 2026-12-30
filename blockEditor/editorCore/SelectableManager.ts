import { Selectable } from "../interfaces/Selectable";
import { Movable, isMovable } from "../interfaces/Movable";
import { CanvasElement } from "../interfaces/CanvasElement";
import { CommunicationManager } from "./CommunicationManager";
import { BlockRenderInformation, IdType, JsonData } from "../../shared/JsonTypes";
import { isRotatable, RotationDirection } from "../interfaces/Rotatable";
import { Copiable } from "../interfaces/Copiable";
import { getCanvasOrigin, getNonce } from "../../shared/util";
import { ElementManager } from "../interfaces/ElementManager";
import { LinkJson } from "../../shared/Link";
import { deleteBlockFromJson, moveLink } from "../../shared/JsonManager";
import { LinkInteractionManager } from "../managers/LinkInteractionManager";
import { LinkNode, LinkSegment } from "../visualElements/LinkHelpers";
import { isResizeable, Resizeable, ResizeMode } from "../interfaces/Resizeable";
import { BlockType, Library } from "../../shared/BlockPalette";
import { isFromPopup } from "./Popup";
import { getLogger } from '../../shared/Log';

const log = getLogger('selection');

const DUPLICATE_DISTANCE = 20;

/** The time without arrow keys that ends a movement */
const KEY_MOVE_PAUSE = 300;

const ARROW_DIRECTIONS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};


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

    private linksAtDragStart: LinkJson[] = [];

    private dragStartX = 0;
    private dragStartY = 0;

    private dragThreshold = 5; // Minimum distance to detect a drag
    private isDragging = false;

    private pendingRotations = 0;
    private rotationTimer: number | null = null;

    /** Set while the arrow keys are released, but they can still continue the same movement */
    private keyMoveTimer: number | undefined = undefined;

    private currentMousePositionX = 0;
    private currentMousePositionY = 0;

    private rotationCallbacks: ((rotationDirection: RotationDirection, centralX: number, centralY: number, selectedSelectableIds: IdType[]) => void)[] = [];

    private selectionBox: HTMLElement | null = null;

    private communicationManager: CommunicationManager;
    private canvas: HTMLElement;

    private getZoomLevelReal: () => number;

    private registeredSelectableLists: (() => Selectable[])[] = [];
    private linkInteractionManager: LinkInteractionManager | undefined = undefined;
    private drawNow: () => void = () => {};

    private onMouseUpCallbacks: (() => void)[] = [];
    private onMouseMoveCallbacks: ((e: MouseEvent) => void)[] = [];


    constructor(communicationManager: CommunicationManager, canvas: HTMLElement, getZoomLevelReal: () => number) {
        super();
        this.communicationManager = communicationManager;
        this.canvas = canvas;
        this.getZoomLevelReal = getZoomLevelReal;

        this.canvas.addEventListener('mousedown', this.onMouseDownInCanvas);

        document.addEventListener('keydown', this.onKeyDown);
        document.addEventListener('keydown', this.applyCorrectionsLater);
        document.addEventListener('mouseup', this.applyCorrectionsLater);

        document.addEventListener('mousemove', this.recordMousePosition);
    }

    /** To draw the current diagram without waiting for the next update */
    public registerDrawNow(drawNow: () => void): void {
        this.drawNow = drawNow;
    }

    public registerLinkInteractionManager(linkInteractionManager: LinkInteractionManager): void {
        this.linkInteractionManager = linkInteractionManager;
    }
    
    private recordMousePosition = (e: MouseEvent): void => {
        this.currentMousePositionX = e.clientX;
        this.currentMousePositionY = e.clientY;
    };

    // The mouse and the keyboard can change the selection. This has to go after everything else that they do.
    private applyCorrectionsLater = (): void => {
        setTimeout(() => {
            if (!this.isDragging && !this.isResizing) {
                this.linkInteractionManager?.previews.applyCorrections();
            }
        });
    };

    private onKeyDown = (e: KeyboardEvent): void => {
        if (isFromPopup(e)) { return; }

        if (e.key === 'Escape') {
            if (this.keyMoveTimer !== undefined) { this.finishMoveWithKeys(); } // Only cancels it with the key pressed
            if (this.isDragging) {
                this.cancelDrag();
            } else {
                this.unselectAll();
            }
            return;
        }

        const isCtrlOrCmd = e.ctrlKey || e.metaKey;

        const direction = ARROW_DIRECTIONS[e.key];
        if (direction && !isCtrlOrCmd && !e.altKey) {
            if (this.moveWithKeys(...direction)) { e.preventDefault(); }
            return;
        }
        this.finishMoveWithKeys(); // The other keys are for the elements where they are now

        if (e.key === 'Delete') {
            log.debug(`Delete called`);
            this.deleteSelected();
            return;
        } 

        if (isCtrlOrCmd && e.key.toLowerCase() === 'c') {
            e.preventDefault();
            e.stopPropagation();
            this.copySelectedToClipboard();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'x') {
            e.preventDefault();
            e.stopPropagation();
            this.cutSelectedToClipboard();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'd') {
            e.preventDefault();
            e.stopPropagation();
            this.duplicateSelected();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'g') {
            e.preventDefault();
            e.stopPropagation();
            this.createSubsystemFromSelected();
            return;
        }

        if (isCtrlOrCmd && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            e.stopPropagation();
            this.selectAll();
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

            // Shift => counterclockwise, that cancels a clockwise one
            this.pendingRotations += e.shiftKey ? -1 : 1;
            if (this.rotationTimer !== null) {
                clearTimeout(this.rotationTimer);
            }

            this.rotationTimer = window.setTimeout(() => {
                const direction = this.pendingRotations < 0 ? "counterClockwise" : "clockwise";
                this.pendingRotations = Math.abs(this.pendingRotations);
                this.rotateSelectables(direction);
                this.pendingRotations = 0;
                this.rotationTimer = null;
            }, 300); 
            return;
        }
    };

    public deleteSelected(): void {
        const selectedSelectables = this.getSelectedSelectables();
        this.communicationManager.freeze();
        selectedSelectables.forEach(selectable => {
            log.debug(`Delete selectable`);
            selectable.delete(this.communicationManager);
        });
        this.communicationManager.unfreeze();

        this.unselectAll();
    }

    public selectAll(): void {
        this.getSelectableList().forEach(selectable => selectable.select());
    }

    public selectLink(linkId: IdType, isAdded = false): void {
        if (!isAdded) { this.unselectAll(); }
        this.linkInteractionManager?.links.find(link => link.id === linkId)?.selectNodesAndSegments();
    }

    public editLinkName(linkId: IdType, clientX: number, clientY: number): void {
        this.linkInteractionManager?.names.edit(linkId, clientX, clientY);
    }

    /** The link whose parts are the only selected elements */
    public getOnlySelectedLinkId(): IdType | undefined {
        const ids = new Set(this.getSelectedSelectables().map(selectable =>
            selectable instanceof LinkSegment ? selectable.linkId : selectable instanceof LinkNode ? selectable.getLinkId() : undefined
        ));
        return ids.size === 1 ? [...ids][0] : undefined;
    }

    /** Selects the element that has this node, if it was not selected before. Returns false if there is none. */
    public selectForMenu(node: Node): boolean {
        const namedLinkId = this.linkInteractionManager?.names.getLinkIdOf(node);
        if (namedLinkId !== undefined) {
            this.selectLink(namedLinkId);
            return true;
        }
        const selectable = this.getSelectableList().find(candidate => candidate.getElement().contains(node));
        if (selectable && !selectable.isSelected()) {
            this.unselectAll();
            selectable.select();
        }
        return selectable !== undefined;
    }

    private setDragging(value: boolean) {
        this.isDragging = value;
        this.communicationManager.setIsDragging(value);

        this.snapAppliedTotalX = 0;
        this.snapAppliedTotalY = 0;

        this.linksAtDragStart = structuredClone(this.communicationManager.getLocalJson()?.links ?? []);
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
        log.debug(`[link log]: Mouse down event happened`);
        let selectable: Selectable;
        if (!(canvasElement instanceof Selectable)) {
            return;
        }
        else {
            selectable = canvasElement as Selectable;
        }
        
        // With Ctrl a drag moves a copy, except on the links, where it starts a branch
        const isDuplicating = e.button === 0 && (e.ctrlKey || e.metaKey);
        const linkId = selectable instanceof LinkSegment ? selectable.linkId : selectable instanceof LinkNode ? selectable.getLinkId() : undefined;
        if (isDuplicating && linkId !== undefined) {
            log.debug(`[link log]: Ctrl + Left Click ignored`);
            return;
        }
        if (e.button === 0) {
            log.debug(`button not 1`);
            let wasSelectableSelected = selectable.isSelected();
            if (!selectable.isSelected() && !isDuplicating) {
                if (e.shiftKey) {
                    // Toggle selection if Shift is pressed
                    log.debug(`Toggle`);

                    selectable.select();
                } else {
                    // Clear selection and select only this block
                    log.debug(() => `Select only selectable: ${selectable}`);

                    this.unselectAll();
                    selectable.select();
                }
            }

            log.debug(() => `Selectable selected: ${selectable.isSelected()}`);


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
                    log.debug(`Drag started`);

                    document.removeEventListener('mousemove', onMouseMoveThreshold);
        
                    // Start dragging selected blocks
                    if (!selectable.isSelected()) {
                        // If the block is not already selected, add it to the selection
                        if (isDuplicating && !e.shiftKey) { this.unselectAll(); }
                        selectable.select();
                    }
                    if (isDuplicating) {
                        this.replaceSelectionWithCopies();
                    }
                    this.startDrag();
                }
            };
        
            document.addEventListener('mousemove', onMouseMoveThreshold);
        
            // Handle mouseup to detect a simple click
            const onMouseUpThreshold = () => {
                document.removeEventListener('mousemove', onMouseMoveThreshold);
                document.removeEventListener('mouseup', onMouseUpThreshold);
        
                if (!this.isDragging && !isDuplicating) {
                    // If no drag occurred, treat it as a simple click
                    if (e.detail >= 2 && linkId !== undefined) {
                        // Double click. Not with its own event, as the elements of the link can be new ones after the first click.
                        if (e.shiftKey) {
                            this.selectLink(linkId, true);
                        } else {
                            this.editLinkName(linkId, e.clientX, e.clientY);
                        }
                    } else if (e.shiftKey) {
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
                log.debug(() => `Selectable selected 2: ${selectable.isSelected()}`);
            };
        
            document.addEventListener('mouseup', onMouseUpThreshold);
        }
    };

    private startDrag(): void {
        this.setDragging(true);
        document.addEventListener('mousemove', this.onMouseMoveDrag);
        document.addEventListener('mouseup', this.onMouseUpDrag);
    }

    /** Drags only this element, as if it was grabbed with this event */
    public startDragOf(selectable: Selectable, e: MouseEvent): void {
        this.unselectAll();
        selectable.select();
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.startDrag();
    }

    /**
     * Moves the selection one step. It is like a drag that ends a moment after the last key, so that holding a key, or
     * pressing it several times, is only one change of the document. Returns false if there is nothing to move.
     */
    private moveWithKeys(directionX: number, directionY: number): boolean {
        const { isMovingWithKeys } = this.communicationManager;
        if (this.isResizing || (this.isDragging && !isMovingWithKeys) || !this.getSelectedSelectables().some(isMovable)) {
            return false;
        }
        if (!isMovingWithKeys) {
            this.communicationManager.isMovingWithKeys = true;
            this.setDragging(true);
            document.addEventListener('keyup', this.onArrowKeyUp);
            document.addEventListener('mousedown', this.finishMoveWithKeys, true);
            window.addEventListener('blur', this.finishMoveWithKeys); // The key can be released in another window
        }
        this.stopKeyMoveTimer();
        const step = this.snappingToGrid ? this.GRID_SIZE : 1;
        this.moveAllSelectables(directionX * step, directionY * step);
        return true;
    }

    private onArrowKeyUp = (e: KeyboardEvent): void => {
        if (e.key in ARROW_DIRECTIONS) {
            this.stopKeyMoveTimer();
            this.keyMoveTimer = window.setTimeout(this.finishMoveWithKeys, KEY_MOVE_PAUSE);
        }
    };

    private stopKeyMoveTimer(): void {
        window.clearTimeout(this.keyMoveTimer);
        this.keyMoveTimer = undefined;
    }

    private finishMoveWithKeys = (): void => {
        if (this.communicationManager.isMovingWithKeys) {
            this.onMouseUpDrag();
        }
    };

    private stopListeningToKeys(): void {
        this.communicationManager.isMovingWithKeys = false;
        this.stopKeyMoveTimer();
        document.removeEventListener('keyup', this.onArrowKeyUp);
        document.removeEventListener('mousedown', this.finishMoveWithKeys, true);
        window.removeEventListener('blur', this.finishMoveWithKeys);
    }

    /** Leaves everything as it was before the drag */
    public cancelDrag(): void {
        this.stopListeningToKeys();
        document.removeEventListener('mousemove', this.onMouseMoveDrag);
        document.removeEventListener('mouseup', this.onMouseUpDrag);
        if (this.isDragging) {
            this.isDragging = false;
            this.communicationManager.setIsDragging(false);
            this.communicationManager.discardFreezed();
            this.linkInteractionManager?.highlightNodesNearPorts();
        }
    }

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
        log.debug(`Drag ended, mouse up`);

        document.removeEventListener('mousemove', this.onMouseMoveDrag);
        document.removeEventListener('mouseup', this.onMouseUpDrag);

        const selectedIds = this.getSelectedSelectables().map(s => s.getId());
        if (selectedIds.length === 1) {
            this.communicationManager.insertElementInLink(selectedIds[0]);
        }
        this.communicationManager.updatePortAttachment(selectedIds);
        this.linkInteractionManager?.previews.markSelectedAsEdited();
        this.onMouseUpCallbacks.forEach(callback => callback());
        this.stopListeningToKeys();
        this.setDragging(false);
        this.linkInteractionManager?.highlightNodesNearPorts();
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

        log.debug(`Mouse move selection box`);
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
        log.debug(`Drag move`);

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

    // Their blocks are moved one by one, and that changes the shape of the links between them. This replaces them by the ones
    // at the start of the drag, moved by the total distance.
    private moveCompleteLinks(totalX: number, totalY: number): void {
        const json = this.communicationManager.getLocalJson();
        if (json) {
            const links = json.links?.map(link => {
                const visual = this.linkInteractionManager?.links.find(l => l.id === link.id);
                const start = this.linksAtDragStart.find(l => l.id === link.id);
                return start && visual?.getParts().every(part => part.isSelected()) ? moveLink(start, totalX, totalY) : link;
            });
            this.communicationManager.setLocalJson({ ...json, links });
        }
    }

    private moveAllSelectables(scaledDeltaX: number, scaledDeltaY: number): void {
        let selectedSelectables = this.getSelectedSelectables();
        this.communicationManager.freezeLocalJsonCallback();
        this.communicationManager.freezeLinkUpdates();

        this.snapAppliedTotalX += scaledDeltaX;
        this.snapAppliedTotalY += scaledDeltaY;
        let [totalX, totalY] = [this.snapAppliedTotalX, this.snapAppliedTotalY];

        if (this.snappingToGrid) {
            // Only the first element goes to the grid, and the other ones move the same distance to keep the shape
            const reference = selectedSelectables.map(s => this.initialPositionOfEachMovable.get(s.getId())).find(position => position);
            const { isMovingWithKeys } = this.communicationManager;
            const snap = (start: number, delta: number) => isMovingWithKeys && delta === 0
                ? 0 // An arrow key only moves in its direction
                : Math.round((start + delta) / this.GRID_SIZE) * this.GRID_SIZE - start;
            totalX = snap(reference?.x ?? 0, this.snapAppliedTotalX);
            totalY = snap(reference?.y ?? 0, this.snapAppliedTotalY);
        }
        // From the start of the drag, as an end that is at a port would not leave it with small movements
        selectedSelectables.forEach(selectable => {
            const initialPosition = this.initialPositionOfEachMovable.get(selectable.getId());
            if (isMovable(selectable) && initialPosition) {
                selectable.moveTo(initialPosition.x + totalX, initialPosition.y + totalY, this.communicationManager, selectedSelectables);
            }
        });
        this.moveCompleteLinks(totalX, totalY);
        if (selectedSelectables.length === 1) {
            this.communicationManager.snapElementToLink(selectedSelectables[0].getId());
        }

        this.communicationManager.unfreezeLinkUpdates(false);
        this.communicationManager.unfreezeLocalJsonCallback();
    }

    public rotateOnce(rotationDirection: RotationDirection): void {
        this.pendingRotations = 1;
        this.rotateSelectables(rotationDirection);
    }

    public rotateSelectables(rotationDirection: RotationDirection): void {
        this.communicationManager.freeze();
        while (this.pendingRotations > 0) {
            const positions: { x: number, y: number }[] = [];

            log.debug(`Rotate selectables`);
            const selectedSelectables = this.getSelectedSelectables();

            this.communicationManager.freezeLinkUpdates();
            this.communicationManager.freezeLocalJsonCallback();
            const links = structuredClone(this.communicationManager.getLocalJson()?.links);

            selectedSelectables.forEach(selectable => {
                if (isMovable(selectable)) {
                    const position = selectable.getPositionForRotation(this.communicationManager);
                    if (position) {
                        positions.push(position);
                    }
                }
            });
            selectedSelectables.forEach(selectable => {
                if (isRotatable(selectable)) {
                    if (rotationDirection === "counterClockwise") {
                        selectable.rotateCounterClockwise(this.communicationManager, selectedSelectables);
                    } else {
                        selectable.rotateClockwise(this.communicationManager, selectedSelectables);
                    }
                }
            });

            if (positions.length > 0) {
                const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
                const centerPosition = { x: middle(positions.map(p => p.x)), y: middle(positions.map(p => p.y)) };

                log.debug(() => `Center position for rotation: ${centerPosition.x}, ${centerPosition.y}`);

                selectedSelectables.forEach(selectable => {
                    if (isMovable(selectable)) {
                        if (rotationDirection === "counterClockwise") {
                            selectable.moveCounterClockwiseAround(centerPosition.x, centerPosition.y, this.communicationManager, selectedSelectables);
                        } else {
                            selectable.moveClockwiseAround(centerPosition.x, centerPosition.y, this.communicationManager, selectedSelectables);
                        }
                    }
                });

                // The blocks have moved the ends of the links one by one, but they have to rotate with their original shape
                this.communicationManager.setLocalJson({ ...this.communicationManager.getLocalJson()!, links });
                this.rotationCallbacks.forEach(callback => {
                    callback(rotationDirection, centerPosition.x, centerPosition.y, selectedSelectables.map(s => s.getId()));
                });

                this.communicationManager.updateLinksSourceTargetPosition(selectedSelectables.map(s => s.getId()), true);
            }

            this.communicationManager.unfreezeLocalJsonCallback();
            this.communicationManager.unfreezeLinkUpdates();

            this.pendingRotations--;
        }
        this.linkInteractionManager?.previews.markSelectedAsEdited();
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
        log.debug(() => `Grid snapping set to: ${this.snappingToGrid}`);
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
        this.linkInteractionManager?.previews.markSelectedAsEdited();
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

        // Only the ids, as other texts can be the same, like the label of a block
        const getNew = (id: string): string => idMap.get(id) ?? id;
        const replace = (value: unknown, key: string): unknown => {
            if (typeof value === "string") {
                return ["id", "sourceId", "targetId", "segmentId"].includes(key) ? getNew(value) : value;
            }
            if (Array.isArray(value)) {
                return value.map(item => replace(item, ""));
            }
            if (typeof value === "object" && value !== null) {
                return Object.fromEntries(Object.entries(value).map(([name, item]) => [key === "targetNodes" ? getNew(name) : name, replace(item, name)]));
            }
            return value;
        };
        return replace(json, "") as JsonData;
    }

    /** The selected elements, or undefined if there are only parts of links */
    private copySelected(): ClipboardPayload | undefined {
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
        if (!merged.blocks?.length && !merged.links?.length && !merged.subsystems?.length) {
            return undefined;
        }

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


        return {
            kind: "pysyslink-copy",
            version: 1,
            center: center,
            idsToReplace: idsToReplace,
            data: merged
        };

    }

    public canCopySelected(): boolean {
        return this.copySelected() !== undefined;
    }

    /** Returns false if there was nothing to copy, and then the clipboard does not change */
    public async copySelectedToClipboard(): Promise<boolean> {
        const payload = this.copySelected();
        if (payload) {
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
        }
        return payload !== undefined;
    }

    public async cutSelectedToClipboard(): Promise<void> {
        if (await this.copySelectedToClipboard()) {
            this.deleteSelected();
        }
    }

    private idsToSelect: IdType[] | undefined = undefined;

    private readClipboard(text: string): ClipboardPayload | undefined {
        try {
            const payload = JSON.parse(text);
            return payload?.kind === "pysyslink-copy" ? payload : undefined;
        } catch {
            return undefined;
        }
    }

    public async pasteFromClipboard(clientX = this.currentMousePositionX, clientY = this.currentMousePositionY): Promise<void> {
        const payload = this.readClipboard(await navigator.clipboard.readText());
        if (!payload) {
            log.warn("The clipboard does not have elements of a diagram, nothing is pasted");
            return;
        }

        const canvasPosition = this.screenToCanvas(clientX, clientY);
        this.communicationManager.freeze();
        this.addCopies(payload, this.snapToGrid(canvasPosition.x - payload.center.x), this.snapToGrid(canvasPosition.y - payload.center.y));
        this.communicationManager.unfreeze();
    }

    /** Adds copies of the selected elements next to them, and selects them. The clipboard does not change. */
    public duplicateSelected(): void {
        const payload = this.copySelected();
        if (payload) {
            this.communicationManager.freeze();
            this.addCopies(payload, DUPLICATE_DISTANCE, DUPLICATE_DISTANCE);
            this.communicationManager.unfreeze();
        }
    }

    public canCreateSubsystemFromSelected(): boolean {
        return this.communicationManager.canCreateSubsystemFrom(this.getSelectedSelectables().map(selectable => selectable.getId()));
    }

    /** Moves the selected elements to a new subsystem in their place, and selects it */
    public createSubsystemFromSelected(): void {
        const linkIds = (this.linkInteractionManager?.links ?? [])
            .filter(link => link.segments.every(segment => segment.isSelected())).map(link => link.id);
        this.communicationManager.freeze();
        const id = this.communicationManager.createSubsystemFrom(
            this.getSelectedSelectables().map(selectable => selectable.getId()), linkIds, this.snapToGrid
        );
        if (id === undefined) {
            this.communicationManager.discardFreezed();
            return;
        }
        this.idsToSelect = [id];
        this.communicationManager.unfreeze();
    }

    // At the start of a drag, so they are the ones that move. If it is cancelled they are removed with everything since the freeze.
    private replaceSelectionWithCopies(): void {
        const payload = this.copySelected();
        if (payload) {
            this.communicationManager.freeze();
            this.addCopies(payload, 0, 0);
            this.drawNow();
        }
    }

    private addCopies(payload: ClipboardPayload, deltaX: number, deltaY: number): void {
        const dataReplacedIds = this.replaceIdsInJson(payload.data, payload.idsToReplace);

        this.idsToSelect = [];
        dataReplacedIds.blocks?.forEach(b => this.idsToSelect?.push(b.id));
        dataReplacedIds.links?.forEach(l => this.idsToSelect?.push(l.id));
        dataReplacedIds.subsystems?.forEach(s => this.idsToSelect?.push(s.id));

        // The ends of the links that were connected to blocks that were not copied are free
        const pastedIds = [...(dataReplacedIds.blocks ?? []), ...(dataReplacedIds.subsystems ?? [])].map(element => element.id);
        dataReplacedIds.links?.flatMap(link => [link.sourceId, ...Object.values(link.targetNodes).map(target => target.targetId)])
            .filter(id => !pastedIds.includes(id))
            .forEach(id => deleteBlockFromJson(dataReplacedIds, id));

        [...(dataReplacedIds.blocks ?? []), ...(dataReplacedIds.subsystems ?? [])].forEach(element => {
            element.x += deltaX;
            element.y += deltaY;
        });
        dataReplacedIds.links = dataReplacedIds.links?.map(link => moveLink(link, deltaX, deltaY));

        this.unselectAll();
        this.communicationManager.pasteJson(dataReplacedIds);
    }

    private snapToGrid = (value: number): number => {
        return this.snappingToGrid ? Math.round(value / this.GRID_SIZE) * this.GRID_SIZE : value;
    };

    /** Adds a block with its center in this point of the diagram, as if it was dropped there, and selects it */
    public addFromPalette(library: Library, blockType: BlockType, center: { x: number, y: number }): void {
        this.communicationManager.freeze();
        const id = this.communicationManager.createFromPalette(library, blockType, center.x, center.y, this.snapToGrid);
        if (id === undefined) {
            this.communicationManager.discardFreezed();
            return;
        }
        this.communicationManager.snapElementToLink(id);
        this.communicationManager.insertElementInLink(id);
        this.communicationManager.updatePortAttachment([id]);
        this.idsToSelect = [id];
        this.communicationManager.unfreeze();
    }

    public screenToCanvas(x: number, y: number): { x: number; y: number } {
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
        if (this.idsToSelect)
        {
            this.unselectAll();
            this.getSelectableList().forEach(selectable => 
            {
                if (this.idsToSelect?.includes(selectable.getId())) {
                    selectable.select();
                }
            });

            log.debug(() => `idsToSelect: ${this.idsToSelect}`);
            log.debug(() => `link id-s available: ${this.linkInteractionManager?.links.map(link => link.id)}`);
            
            this.linkInteractionManager?.links.forEach(link => {
                if (this.idsToSelect?.includes(link.id)) {
                    link.selectNodesAndSegments();
                }
            });

            this.idsToSelect = undefined;
        }
    }
}