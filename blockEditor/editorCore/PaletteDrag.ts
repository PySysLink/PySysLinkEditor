import { BlockType, Library } from "../../shared/BlockPalette";
import { BlockInteractionManager } from "../managers/BlockInteractionManager";
import { SubsystemInteractionManager } from "../managers/SubsystemInteractionManager";
import { createBlockPalettePreview } from "../visualElements/BlockVisual";
import { CommunicationManager } from "./CommunicationManager";
import { SelectableManager } from "./SelectableManager";

const DRAG_THRESHOLD = 5;

/**
 * Drags a block from the palette. Over the canvas it is already a block of the diagram, dragged like any other one, but it is
 * not sent to the extension until it is dropped. It is removed with Escape, or outside of the canvas.
 */
export class PaletteDrag {
    private current: { library: Library, blockType: BlockType, startX: number, startY: number, ghost?: HTMLElement, isOnCanvas: boolean } | undefined;

    constructor(
        private readonly communicationManager: CommunicationManager,
        private readonly selectableManager: SelectableManager,
        private readonly blockManager: BlockInteractionManager,
        private readonly subsystemManager: SubsystemInteractionManager,
        private readonly canvas: HTMLElement,
        private readonly canvasContainer: HTMLElement
    ) {}

    public start = (e: MouseEvent, library: Library, blockType: BlockType): void => {
        if (e.button !== 0) { return; }
        e.preventDefault();
        this.stop();
        this.current = { library, blockType, startX: e.clientX, startY: e.clientY, isOnCanvas: false };
        document.addEventListener("mousemove", this.onMouseMove);
        document.addEventListener("mouseup", this.stop);
        document.addEventListener("keydown", this.onKeyDown);
    };

    private onMouseMove = (e: MouseEvent): void => {
        if (!this.current) { return; }
        if ((e.buttons & 1) === 0) {
            // The button was released where we could not see it, e.g. outside the webview
            if (this.current.isOnCanvas) { this.selectableManager.cancelDrag(); }
            this.stop();
            return;
        }
        if (!this.current.ghost) {
            if (Math.hypot(e.clientX - this.current.startX, e.clientY - this.current.startY) < DRAG_THRESHOLD) { return; }
            this.current.ghost = document.createElement("div");
            this.current.ghost.className = "block-palette-ghost";
            this.current.ghost.appendChild(createBlockPalettePreview(this.current.blockType.previewRenderInformation));
            document.body.appendChild(this.current.ghost);
        }
        this.current.ghost.style.left = `${e.clientX}px`;
        this.current.ghost.style.top = `${e.clientY}px`;

        const area = this.canvasContainer.getBoundingClientRect();
        const isOnCanvas = e.clientX > area.left && e.clientX < area.right && e.clientY > area.top && e.clientY < area.bottom;
        if (isOnCanvas && !this.current.isOnCanvas) {
            this.current.isOnCanvas = this.addBlock(e, this.current.library, this.current.blockType);
        } else if (!isOnCanvas && this.current.isOnCanvas) {
            this.selectableManager.cancelDrag();
            this.current.isOnCanvas = false;
        }
        this.current.ghost.hidden = this.current.isOnCanvas;
    };

    private addBlock(e: MouseEvent, library: Library, blockType: BlockType): boolean {
        this.communicationManager.freeze();
        const { x, y } = this.selectableManager.screenToCanvas(e.clientX, e.clientY);
        const id = this.communicationManager.createFromPalette(library, blockType, x, y);
        const json = this.communicationManager.getLocalJson();
        if (id && json) {
            // The page is not drawn completely during a drag
            this.blockManager.updateFromJson(json);
            this.subsystemManager.updateFromJson(json);
            const element = [...this.blockManager.blocks, ...this.subsystemManager.subsystems].find(candidate => candidate.id === id);
            if (element) {
                element.addElementToCanvas(this.canvas);
                this.selectableManager.startDragOf(element, e);
                return true;
            }
        }
        this.communicationManager.discardFreezed();
        return false;
    }

    private onKeyDown = (e: KeyboardEvent): void => {
        // On the canvas the block is removed as any other drag is cancelled
        if (e.key === "Escape") { this.stop(); }
    };

    private stop = (): void => {
        this.current?.ghost?.remove();
        this.current = undefined;
        document.removeEventListener("mousemove", this.onMouseMove);
        document.removeEventListener("mouseup", this.stop);
        document.removeEventListener("keydown", this.onKeyDown);
    };
}
