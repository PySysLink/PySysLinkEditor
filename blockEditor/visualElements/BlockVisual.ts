import { BLOCK_SHAPES, BlockData, BlockRenderInformation, BlockShape, IdType, JsonData, Rotation } from "../../shared/JsonTypes";
import { getNonce } from "../../shared/util";
import { CommunicationManager } from "../editorCore/CommunicationManager";
import { Copiable } from "../interfaces/Copiable";
import { Movable } from "../interfaces/Movable";
import { Resizeable, ResizeMode } from "../interfaces/Resizeable";
import { Rotatable } from "../interfaces/Rotatable";
import { Selectable } from "../interfaces/Selectable";
import { renderBlockText } from "./BlockTextRenderer";

const TAG_INSET = 1;
const TAG_RADIUS = 8;

/** Length of the point of a tag, that has the same angle for any width */
function getTagPointLength(width: number, height: number): number {
    return Math.min(height / 2, width * 0.4);
}

function getTagPath(width: number, height: number): string {
    const [left, top, right, bottom] = [TAG_INSET, TAG_INSET, width - TAG_INSET, height - TAG_INSET];
    const neck = right - getTagPointLength(width, height);
    const radius = Math.min(TAG_RADIUS, height / 4);
    return `M ${left + radius} ${top} L ${neck} ${top} L ${right} ${height / 2} L ${neck} ${bottom} L ${left + radius} ${bottom} ` +
        `Q ${left} ${bottom} ${left} ${bottom - radius} L ${left} ${top + radius} Q ${left} ${top} ${left + radius} ${top} Z`;
}

/** The shapes that can not be drawn with the border of the element. The others do not have an outline. */
function getOutline(shape: BlockShape, width: number, height: number): { viewBox: string, path: string } | undefined {
    if (shape === "triangle") {
        return { viewBox: "0 0 120 60", path: "M 6 2 L 116 27 Q 122 30 116 33 L 6 58 Q 2 59 2 55 L 2 5 Q 2 1 6 2 Z" };
    }
    if (shape === "tag") {
        return { viewBox: `0 0 ${width} ${height}`, path: getTagPath(width, height) };
    }
    return undefined;
}

function renderOutline(blockVisual: HTMLElement, shape: BlockShape, width: number, height: number): void {
    let svg = blockVisual.querySelector<SVGSVGElement>(".block-outline");
    const outline = getOutline(shape, width, height);
    if (!outline) {
        svg?.remove();
        return;
    }
    if (!svg) {
        const svgNamespace = "http://www.w3.org/2000/svg";
        svg = document.createElementNS(svgNamespace, "svg");
        svg.classList.add("block-outline");
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("aria-hidden", "true");
        svg.appendChild(document.createElementNS(svgNamespace, "path"));
        blockVisual.appendChild(svg);
    }
    svg.setAttribute("viewBox", outline.viewBox);
    svg.firstElementChild!.setAttribute("d", outline.path);
}

function renderBlockAppearance(
    blockVisual: HTMLElement,
    contentElement: HTMLElement,
    renderInfo: BlockRenderInformation
): void {
    // The shape of a submodel can change
    BLOCK_SHAPES.forEach(shape => blockVisual.classList.toggle(`block--${shape}`, shape === renderInfo.shape));
    renderOutline(
        blockVisual, renderInfo.shape, renderInfo.width || renderInfo.default_width, renderInfo.height || renderInfo.default_height
    );
    blockVisual.style.width = "100%";
    blockVisual.style.height = "100%";
    contentElement.innerHTML = "";

    if (renderInfo.icon) {
        const img = document.createElement("img");
        img.src = renderInfo.icon;
        img.classList.add("block-icon");
        contentElement.appendChild(img);
    }
    if (renderInfo.show_image_and_text && renderInfo.icon && renderInfo.text) {
        const text = document.createElement("div");
        text.classList.add("block-text");
        renderBlockText(text, renderInfo.text);
        contentElement.appendChild(text);
    } else if (!renderInfo.icon && renderInfo.text) {
        const text = document.createElement("div");
        text.classList.add("block-text");
        renderBlockText(text, renderInfo.text);
        contentElement.appendChild(text);
    }
}

export function createBlockPalettePreview(renderInfo: BlockRenderInformation): HTMLElement {
    const width = renderInfo.width ?? renderInfo.default_width;
    const height = renderInfo.height ?? renderInfo.default_height;
    const preview = document.createElement("div");
    preview.classList.add("block", "block-palette-preview-block");
    preview.style.width = `${width}px`;
    preview.style.height = `${height}px`;

    const blockVisual = document.createElement("div");
    blockVisual.classList.add("block-visual");
    const contentElement = document.createElement("div");
    contentElement.classList.add("block-content");
    preview.append(blockVisual, contentElement);

    renderBlockAppearance(blockVisual, contentElement, renderInfo);

    const scale = Math.min(1, 60 / width, 40 / height);
    preview.style.setProperty("--block-palette-preview-scale", String(scale));
    return preview;
}

export class BlockVisual extends Copiable implements Movable, Rotatable, Resizeable {
    id: string;
    _isSelected: boolean = false;

    private currentRenderInfo?: BlockRenderInformation | null;
    
    private startResize: (resizableId: IdType, e: MouseEvent, mode: ResizeMode) => void;

    public getElement(): HTMLElement | SVGElement {
        return this.blockElement;
    }

    public getId(): IdType {
        return this.id;    
    }

    private blockElement: HTMLElement;
    private blockVisual: HTMLElement;
    private labelElement: HTMLInputElement;
    private contentElement: HTMLElement;
    private originalLabel = "";
    private isEditingLabel = false;


    inputPortNumber: number;
    outputPortNumber: number;
    inputPorts: HTMLElement[] = [];
    outputPorts: HTMLElement[] = [];


    onMouseDownOnPortCallbacks: ((e: any, portType: "input" | "output", portIndex: number) => void)[] = [];
    
    onDoubleClickCallbacks: ((e: MouseEvent, block: BlockVisual) => void)[] = [];

    private onDelete: (block: BlockVisual) => void;

    constructor(blockData: BlockData, communicationManager: CommunicationManager, onDelete: (block: BlockVisual) => void,
                startResize: (resizableId: IdType, e: MouseEvent, mode: ResizeMode) => void) {
        super();
        this.id = blockData.id;
        this.inputPortNumber = blockData.inputPorts;
        this.outputPortNumber = blockData.outputPorts;
        this.onDelete = onDelete;
        this.startResize = startResize;


        // Create block shape element
        this.blockElement = document.createElement('div');
        this.blockElement.classList.add('block');
        this.blockElement.style.position = 'absolute';

        this.blockVisual = document.createElement('div');
        this.blockVisual.classList.add('block-visual');
        this.blockElement.appendChild(this.blockVisual);


        // Content container inside the block
        this.contentElement = document.createElement('div');
        this.contentElement.classList.add('block-content');
        this.blockElement.appendChild(this.contentElement);
        
        this.applyRenderInfo(blockData.blockRenderInformation);
        this.updateTextOrientation(blockData.rotation);

        this.blockElement.appendChild(this.createResizeHandle('r'));
        this.blockElement.appendChild(this.createResizeHandle('l'));
        this.blockElement.appendChild(this.createResizeHandle('b'));
        this.blockElement.appendChild(this.createResizeHandle('t'));
        this.blockElement.appendChild(this.createResizeHandle('tr'));
        this.blockElement.appendChild(this.createResizeHandle('tl'));
        this.blockElement.appendChild(this.createResizeHandle('br'));
        this.blockElement.appendChild(this.createResizeHandle('bl'));
        const normalizedRotation = ((blockData.rotation % 360) + 360) % 360;
        this.blockElement.classList.toggle('resize-cursor-rotated', normalizedRotation === 90 || normalizedRotation === 270);
        
        // Create external label
        this.labelElement = document.createElement('input');
        this.labelElement.type = 'text';
        this.labelElement.classList.add('block-label');
        this.labelElement.value = blockData.label;
        this.labelElement.readOnly = true;
        this.labelElement.style.padding = '1px 4px';
        this.labelElement.style.background = 'transparent';

        // Assemble
        this.blockElement.appendChild(this.labelElement);

        this.labelElement.addEventListener('mousedown', (e: MouseEvent) => {
            e.stopPropagation();
        });
        this.labelElement.addEventListener('click', (e: MouseEvent) => {
            e.stopPropagation();
        });
        this.labelElement.addEventListener('dblclick', (e: MouseEvent) => {
            if (e.button !== 0) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
            this.beginLabelEdit();
        });
        this.labelElement.addEventListener('keydown', (e: KeyboardEvent) => {
            if (!this.isEditingLabel) {
                return;
            }
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                this.labelElement.blur();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.labelElement.value = this.originalLabel;
                this.labelElement.blur();
            }
        });
        this.labelElement.addEventListener('blur', () => {
            this.finishLabelEdit(communicationManager);
        });

        this.blockElement.addEventListener('dblclick', (e: MouseEvent) => {
            if (e.button !== 0) {
                return;
            }

            this.onDoubleClickCallbacks.forEach(cb => cb(e, this));
        });

        for (let j = 0; j < this.inputPortNumber; j++) {
            const inputPort = this.createPortElement("input", j, communicationManager);
            this.blockElement.appendChild(inputPort);
            this.inputPorts.push(inputPort);
        }
    
        // Add output ports
        for (let i = 0; i < this.outputPortNumber; i++) {
            const outputPort = this.createPortElement("output", i, communicationManager);
            this.blockElement.appendChild(outputPort);
            this.outputPorts.push(outputPort);
        }
    }

    copy(selectedSelectables: Selectable[], communicationManager: CommunicationManager): [JsonData, IdType[]] {
        const blockData = communicationManager.getLocalJson()?.blocks?.find((block: BlockData) => block.id === this.id);
        if (!blockData) {
            throw new Error(`Block with id ${this.id} not found in local JSON.`);
        }
        if (blockData) {
            return [
            {
                version: 1,
                simulation_configuration: "",
                initialization_python_script_path: "",
                toolkit_configuration_path: "",
                blocks: [blockData],
                links: [],
                subsystems: []
            },
            [blockData.id]];
        }
        else {
            throw new Error(`Block with id ${this.id} not found in local JSON.`);
        }
    }

    getRotation(communicationManager: CommunicationManager): Rotation {
        const blockData = communicationManager.getLocalJson()?.blocks?.find((block: BlockData) => block.id === this.id);
        return blockData?.rotation ?? 0; // Default rotation is 0 if not found
    }

    applyRotation(rotation: Rotation, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        communicationManager.rotateBlock(this.id, rotation);
    }
    rotateClockwise(communicationManager: CommunicationManager, selectables: Selectable[]): void {
        const currentRotation = this.getRotation(communicationManager);
        let newRotation: Rotation = 0;
        if (currentRotation === 270) {
            newRotation = 0;
        } else if (currentRotation === 0) {
            newRotation = 90;
        } else if (currentRotation === 90) {
            newRotation = 180;
        } else if (currentRotation === 180) {
            newRotation = 270;
        }
        this.applyRotation(newRotation, communicationManager, selectables);
    }
    rotateCounterClockwise(communicationManager: CommunicationManager, selectables: Selectable[]): void {
        const currentRotation = this.getRotation(communicationManager);
        let newRotation: Rotation = 0;
        if (currentRotation === 0) {
            newRotation = 270;
        } else if (currentRotation === 90) {
            newRotation = 0;
        } else if (currentRotation === 180) {
            newRotation = 90;
        } else if (currentRotation === 270) {
            newRotation = 180;
        }
        this.applyRotation(newRotation, communicationManager, selectables);
    }

    getPositionForRotation(communicationManager: CommunicationManager): { x: number, y: number } | undefined {
        const blockData = communicationManager.getLocalJson()?.blocks?.find((block: BlockData) => block.id === this.id);
        if (blockData) {
            return { x: blockData.x + this.blockElement.offsetWidth / 2, y: blockData.y + this.blockElement.offsetHeight / 2 };
        }
        return undefined;
    }

    moveClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let centralPosition = this.getPosition(communicationManager);
        if (centralPosition) {
            centralPosition.x += this.blockElement.offsetWidth / 2;
            centralPosition.y += this.blockElement.offsetHeight / 2;
            const deltaX = centerX - centralPosition.x;
            const deltaY = centerY - centralPosition.y;

            let targetPosition = {
                x: centerX + deltaY - this.blockElement.offsetWidth / 2,
                y: centerY - deltaX - this.blockElement.offsetHeight / 2
            };

            this.moveTo(targetPosition.x, targetPosition.y, communicationManager, []);
        }
    }

    moveCounterClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let centralPosition = this.getPosition(communicationManager);
        if (centralPosition) {
            centralPosition.x += this.blockElement.offsetWidth / 2;
            centralPosition.y += this.blockElement.offsetHeight / 2;
            const deltaX = centerX - centralPosition.x;
            const deltaY = centerY - centralPosition.y;

            let targetPosition = {
                x: centerX - deltaY - this.blockElement.offsetWidth / 2,
                y: centerY + deltaX - this.blockElement.offsetHeight / 2
            };

            this.moveTo(targetPosition.x, targetPosition.y, communicationManager, []);
        }
    }
    
    private createResizeHandle(mode: ResizeMode): HTMLElement {
        const handle = document.createElement('div');
        handle.classList.add('block-resize-handle', `block-resize-handle--${mode}`);
        handle.addEventListener('mousedown', (e: MouseEvent) => {
            this.startResize(this.getId(), e, mode);
        });
        return handle;
    }

    public getResizeConstraints(): { minWidth: number; minHeight: number; maxWidth: number; maxHeight: number } {
        const minWidth = this.currentRenderInfo?.min_width ?? (parseFloat(this.blockElement.style.minWidth || '0') || 0);
        const minHeight = this.currentRenderInfo?.min_height ?? (parseFloat(this.blockElement.style.minHeight || '0') || 0);
        const maxWidth = this.currentRenderInfo?.max_width ?? (parseFloat(this.blockElement.style.maxWidth || '100000') || 100000);
        const maxHeight = this.currentRenderInfo?.max_height ?? (parseFloat(this.blockElement.style.maxHeight || '100000') || 100000);

        return { minWidth, minHeight, maxWidth, maxHeight };
    }

    public getWidthAndHeight(): {width: number, height: number} {
        return {width: this.blockElement.offsetWidth, height: this.blockElement.offsetHeight};
    }

    public setWidthAndHeight(width: number, height: number, communicationManager: CommunicationManager) {
        this.blockElement.style.width = `${width}px`;
        this.blockElement.style.height = `${height}px`;
        this.blockVisual.style.width = '100%';
        this.blockVisual.style.height = '100%';
        this.contentElement.style.width = '100%';
        this.contentElement.style.height = '100%';
        this.updatePorts(communicationManager);
        communicationManager.resizeBlock(this.id, width, height, [this.id]);

    }

    private updatePorts(communicationManager: CommunicationManager): void {
        this.inputPorts.forEach((portEl, index) => {
            const position = communicationManager.getPortPosition(this.id, 'input', index, true);
            const thisPosition = this.getPosition(communicationManager);
            if (position && thisPosition) {
                this.positionPort(portEl, "input", position, thisPosition);
            }
        });

        this.outputPorts.forEach((portEl, index) => {
            const position = communicationManager.getPortPosition(this.id, 'output', index, true);
            const thisPosition = this.getPosition(communicationManager);
            if (position && thisPosition) {
                this.positionPort(portEl, "output", position, thisPosition);
            }
        });
    }

    private createPortElement(
        portType: "input" | "output",
        portIndex: number,
        communicationManager: CommunicationManager
    ): HTMLElement {
        const port = document.createElement("div");
        port.classList.add(`${portType}-port`);

        const label = document.createElement("span");
        label.classList.add("port-label");
        const portLabels = portType === "input"
            ? this.currentRenderInfo?.input_port_labels
            : this.currentRenderInfo?.output_port_labels;
        label.textContent = portLabels?.[portIndex] ?? `${portType === "input" ? "In" : "Out"} ${portIndex + 1}`;
        port.appendChild(label);

        const position = communicationManager.getPortPosition(this.id, portType, portIndex, true);
        const thisPosition = this.getPosition(communicationManager);
        if (position && thisPosition) {
            this.positionPort(port, portType, position, thisPosition);
        }

        port.addEventListener("mousedown", (e: MouseEvent) => {
            this.onMouseDownInPort(e, portType, portIndex);
        });

        return port;
    }

    private positionPort(
        port: HTMLElement,
        portType: "input" | "output",
        position: { x: number; y: number },
        elementPosition: { x: number; y: number }
    ): void {
        const socketSize = 8;
        const outsideOffset = socketSize / 2;
        port.style.left = `${position.x - elementPosition.x - (portType === "input" ? socketSize : 0)}px`;
        port.style.top = `${position.y - elementPosition.y - outsideOffset}px`;
    }

    private setPortLabel(port: HTMLElement, label: string): void {
        const labelElement = port.querySelector(".port-label");
        if (labelElement) {
            labelElement.textContent = label;
        }
    }

    private updatePortConnections(json: JsonData): void {
        this.inputPorts.forEach((port, index) => {
            const connected = json.links?.some(link =>
                Object.values(link.targetNodes).some(target =>
                    target.targetId === this.id && target.port === index
                )
            ) ?? false;
            port.classList.toggle("port-connected", connected);
        });

        this.outputPorts.forEach((port, index) => {
            const connected = json.links?.some(link =>
                link.sourceId === this.id && link.sourcePort === index
            ) ?? false;
            port.classList.toggle("port-connected", connected);
        });
    }

    private updateTextOrientation(rotation: number): void {
        const width = this.blockElement.offsetWidth || Number.parseFloat(this.blockElement.style.width) || 120;
        const height = this.blockElement.offsetHeight || Number.parseFloat(this.blockElement.style.height) || 60;
        const availableWidth = (rotation % 180 === 0 ? width : height) - 8;
        const shape = this.currentRenderInfo?.shape;
        let textWidth = availableWidth;
        let textOffset = 0;
        let textRotation = -rotation;
        if (shape === "triangle") {
            textWidth = Math.min(availableWidth, width * 0.4);
            textOffset = -width / 6;
        } else if (shape === "tag") {
            const pointLength = getTagPointLength(width, height);
            textWidth = width - 8 - pointLength / 2;
            textOffset = -pointLength / 4;
            // The text of a vertical tag is also vertical, as it is long and narrow
            const normalizedRotation = ((rotation % 360) + 360) % 360;
            textRotation = normalizedRotation === 90 || normalizedRotation === 180 ? 180 : 0;
        }

        this.contentElement.querySelectorAll<HTMLElement>(".block-text").forEach(text => {
            text.style.transform = `rotate(${textRotation}deg)`;
            text.style.transformOrigin = "center center";
            text.style.maxWidth = `${Math.max(0, textWidth)}px`;
            text.style.position = textOffset ? "relative" : "";
            text.style.left = textOffset ? `${textOffset}px` : "";
        });
    }

    private updateLabelOrientation(rotation: number): void {
        const normalizedRotation = ((rotation % 360) + 360) % 360;
        const width = this.blockElement.offsetWidth || Number.parseFloat(this.blockElement.style.width) || 120;
        const height = this.blockElement.offsetHeight || Number.parseFloat(this.blockElement.style.height) || 60;
        const isVertical = normalizedRotation === 90 || normalizedRotation === 270;
        const labelWidth = isVertical ? height : width;
        const labelHeight = this.labelElement.offsetHeight || 16;
        const margin = 10;
        const sideOffset = margin + labelWidth / 2 + labelHeight / 2;

        this.labelElement.style.width = `${labelWidth}px`;
        this.labelElement.style.maxWidth = `${labelWidth}px`;
        this.labelElement.style.left = `${(width - labelWidth) / 2}px`;
        this.labelElement.style.textAlign = isVertical ? "right" : "center";
        this.labelElement.style.top = normalizedRotation === 180
            ? "-20px"
            : normalizedRotation === 270
                ? `-${sideOffset}px`
                : "auto";
        this.labelElement.style.bottom = normalizedRotation === 0
            ? "-20px"
            : normalizedRotation === 90
                ? `-${sideOffset}px`
                : "auto";
        this.labelElement.style.transform = `rotate(${-rotation}deg)`;
        this.labelElement.style.transformOrigin = "center center";
    }

    private updatePortLabelOrientation(rotation: number): void {
        const normalizedRotation = ((rotation % 360) + 360) % 360;
        const counterRotation = normalizedRotation === 180 ? "-180deg" : "";

        [...this.inputPorts, ...this.outputPorts].forEach(port => {
            const label = port.querySelector<HTMLElement>(".port-label");
            if (label) {
                label.style.transform = counterRotation ? `rotate(${counterRotation})` : "";
                label.style.transformOrigin = "center center";
            }
        });
    }

    public beginLabelEdit(): void {
        if (this.isEditingLabel) {
            return;
        }
        this.isEditingLabel = true;
        this.originalLabel = this.labelElement.value;
        this.labelElement.readOnly = false;
        document.addEventListener('mousedown', this.onOutsideLabelMouseDown);
        this.labelElement.focus();
        this.labelElement.select();
    }

    private onOutsideLabelMouseDown = (e: MouseEvent): void => {
        if (e.target instanceof Node && !this.labelElement.contains(e.target)) {
            this.labelElement.blur();
        }
    };

    private finishLabelEdit(communicationManager: CommunicationManager): void {
        if (!this.isEditingLabel) {
            return;
        }
        this.isEditingLabel = false;
        document.removeEventListener('mousedown', this.onOutsideLabelMouseDown);
        this.labelElement.readOnly = true;
        if (this.labelElement.value !== this.originalLabel) {
            communicationManager.updateBlockLabel(this.id, this.labelElement.value);
        }
    }

    private applyRenderInfo(renderInfo?: BlockRenderInformation | null) {
        this.currentRenderInfo = renderInfo;
        if (!renderInfo) {return;}

        // Size constraints
        if (renderInfo.width) {
            this.blockElement.style.width = `${renderInfo.width}px`;
        } else {
            this.blockElement.style.width = `${renderInfo.default_width}px`;
        }
        if (renderInfo.width) {
            this.blockElement.style.height = `${renderInfo.height}px`;
        } else {
            this.blockElement.style.height = `${renderInfo.default_height}px`;
        }
        this.blockElement.style.minWidth = `${renderInfo.min_width}px`;
        this.blockElement.style.minHeight = `${renderInfo.min_height}px`;
        this.blockElement.style.maxWidth = `${renderInfo.max_width}px`;
        this.blockElement.style.maxHeight = `${renderInfo.max_height}px`;
        renderBlockAppearance(this.blockVisual, this.contentElement, renderInfo);

        for (let i = 0; i < this.inputPorts.length; i++) {
            if (renderInfo.input_port_labels.length <= i) { break; }
            this.setPortLabel(this.inputPorts[i], renderInfo.input_port_labels[i] ?? `In ${i + 1}`);
        }

        for (let i = 0; i < this.outputPorts.length; i++) {
            if (renderInfo.output_port_labels.length <= i) { break; }
            this.setPortLabel(this.outputPorts[i], renderInfo.output_port_labels[i] ?? `Out ${i + 1}`);
        }
    }

    public select(): void {
        super.select();
        this.blockVisual.classList.add('selected');
    }

    public unselect(): void {
        super.unselect();
        this.blockVisual.classList.remove('selected');
    }

    moveTo(x: number, y: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        communicationManager.moveBlock(this.id, x, y, selectables.map(s => s.getId()));
    }

    moveDelta(deltaX: number, deltaY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let position = this.getPosition(communicationManager);
        if (position) {
            const newX = position.x + deltaX;
            const newY = position.y + deltaY;
            this.moveTo(newX, newY, communicationManager, selectables);
        }
    }

    getPosition(communicationManager: CommunicationManager): { x: number, y: number } | undefined {
        const blockData = communicationManager.getLocalJson()?.blocks?.find((block: BlockData) => block.id === this.id);
        if (blockData) {
            return { x: blockData.x, y: blockData.y };
        }
        return undefined;
    }

    private onMouseDownInPort(e: any, portType: "input" | "output", portIndex: number): void {
        this.onMouseDownOnPortCallbacks.forEach(callback => {
            callback(e, portType, portIndex);
        });
    }

    public registerOnMouseDownOnPortCallback(callback: (e: any, portType: "input" | "output", portIndex: number) => void): void {
        this.onMouseDownOnPortCallbacks.push(callback);
    }

    public registerOnDoubleClickCallback(callback: (e: MouseEvent, block: BlockVisual) => void): void {
        this.onDoubleClickCallbacks.push(callback);
    }


    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {
        const blockData = json.blocks?.find((block: BlockData) => block.id === this.id);
        if (blockData) {
            if (!this.isEditingLabel) {
                this.labelElement.value = blockData.label;
            }
            this.blockElement.style.left = `calc(var(--canvas-origin-x, 50%) + ${blockData.x}px)`;
            this.blockElement.style.top = `calc(var(--canvas-origin-y, 50%) + ${blockData.y}px)`;
            this.blockElement.style.transform = `rotate(${blockData.rotation}deg)`;
            this.blockElement.style.transformOrigin = "center center";
            const normalizedRotation = ((blockData.rotation % 360) + 360) % 360;
            this.blockElement.classList.toggle('resize-cursor-rotated', normalizedRotation === 90 || normalizedRotation === 270);


            // --- Update ports if the amount has changed ---
            this.applyRenderInfo(blockData.blockRenderInformation);
            this.updateTextOrientation(blockData.rotation);
            this.updateLabelOrientation(blockData.rotation);

            // Remove old input ports if count changed
            if (blockData.inputPorts !== this.inputPortNumber) {
                // Remove old input port elements from DOM
                this.inputPorts.forEach(portEl => this.blockElement.removeChild(portEl));
                this.inputPorts = [];
                this.inputPortNumber = blockData.inputPorts;

                // Add new input ports
                for (let j = 0; j < this.inputPortNumber; j++) {
                    const inputPort = this.createPortElement("input", j, communicationManager);
                    this.blockElement.appendChild(inputPort);
                    this.inputPorts.push(inputPort);
                }
            }

            this.updatePorts(communicationManager);

            // Remove old output ports if count changed
            if (blockData.outputPorts !== this.outputPortNumber) {
                // Remove old output port elements from DOM
                this.outputPorts.forEach(portEl => this.blockElement.removeChild(portEl));
                this.outputPorts = [];
                this.outputPortNumber = blockData.outputPorts;

                // Add new output ports
                for (let i = 0; i < this.outputPortNumber; i++) {
                    const outputPort = this.createPortElement("output", i, communicationManager);
                    this.blockElement.appendChild(outputPort);
                    this.outputPorts.push(outputPort);
                }
            }

            this.updatePorts(communicationManager);
            this.updatePortConnections(json);
            this.updatePortLabelOrientation(blockData.rotation);
        }
    }

    public delete(communicationManager: CommunicationManager): void {
        communicationManager.deleteBlock(this.id);
        this.onDelete(this);
    }
}