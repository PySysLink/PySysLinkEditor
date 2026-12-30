import type { VscodeContextMenu } from "@vscode-elements/elements/dist/vscode-context-menu/vscode-context-menu.js";
import { isNote } from "../../shared/Notes";
import { isSubmodelBlock } from "../../shared/Submodels";
import { BlockVisual } from "../visualElements/BlockVisual";
import { SubsystemVisual } from "../visualElements/SubsystemVisual";
import { BlockSearch } from "./BlockSearch";
import { CommunicationManager } from "./CommunicationManager";
import { POPUP_CLASS, placePopup } from "./Popup";
import { SelectableManager } from "./SelectableManager";

interface MenuItem {
    label: string;
    /** The other way to do the same */
    shortcut?: string;
    action: () => void;
}

const CTRL = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+";

/** The menu of the right click on the diagram, in place of the one of VS Code. */
export class ContextMenu {
    private readonly menu = document.createElement("vscode-context-menu") as VscodeContextMenu;
    private items: MenuItem[] = [];

    constructor(
        private readonly communicationManager: CommunicationManager,
        private readonly selectableManager: SelectableManager,
        private readonly blockSearch: BlockSearch,
        private readonly resetZoom: () => void,
        canvasContainer: HTMLElement
    ) {
        this.menu.classList.add("context-menu", POPUP_CLASS);
        this.menu.addEventListener("vsc-context-menu-select", e => {
            this.items[Number((e as CustomEvent<{ value: string }>).detail.value)]?.action();
        });
        document.body.appendChild(this.menu);

        canvasContainer.addEventListener("contextmenu", this.open);
        document.addEventListener("mousedown", e => {
            if (!this.menu.contains(e.target as Node)) { this.close(); }
        }, true);
        window.addEventListener("blur", this.close);
    }

    private close = (): void => {
        this.menu.show = false;
    };

    private open = async (e: MouseEvent): Promise<void> => {
        if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && !e.target.readOnly) {
            return; // The text of a label or a note is being edited, and the menu of VS Code is the one for it
        }
        e.preventDefault();
        if (this.communicationManager.isDragging) { return; }

        const isOnElement = this.selectableManager.selectForMenu(e.target as Node);
        const groups = (isOnElement ? this.getSelectionItems(e.clientX, e.clientY) : this.getCanvasItems(e.clientX, e.clientY)).filter(group => group.length > 0);
        this.items = groups.flat();
        this.menu.data = groups.flatMap((group, index) => [
            ...(index > 0 ? [{ label: "", separator: true }] : []),
            ...group.map(item => ({ label: item.label, keybinding: item.shortcut, value: String(this.items.indexOf(item)) }))
        ]);
        this.menu.show = true;
        await this.menu.updateComplete;
        placePopup(this.menu, e.clientX, e.clientY);
    };

    private getSelectionItems(clientX: number, clientY: number): MenuItem[][] {
        const manager = this.selectableManager;
        const selected = manager.getSelectedSelectables();
        const single = selected.length === 1 ? selected[0] : undefined;
        const block = this.communicationManager.getLocalJson()?.blocks?.find(({ id }) => id === single?.getId());
        const linkId = manager.getOnlySelectedLinkId();
        const link = this.communicationManager.getLocalJson()?.links?.find(({ id }) => id === linkId);
        // With only some parts of a link there is nothing to copy or rotate
        const hasElements = manager.canCopySelected();
        const note = block && isNote(block) && single instanceof BlockVisual ? single : undefined;
        return [
            [
                ...(hasElements ? [
                    { label: "Cut", shortcut: `${CTRL}X`, action: () => void manager.cutSelectedToClipboard() },
                    { label: "Copy", shortcut: `${CTRL}C`, action: () => void manager.copySelectedToClipboard() },
                    { label: "Duplicate", shortcut: `${CTRL}D`, action: () => manager.duplicateSelected() },
                ] : []),
                { label: "Delete", shortcut: "Del", action: () => manager.deleteSelected() },
            ],
            hasElements ? [
                { label: "Rotate clockwise", shortcut: `${CTRL}R`, action: () => manager.rotateOnce("clockwise") },
                { label: "Rotate counterclockwise", shortcut: `${CTRL}Shift+R`, action: () => manager.rotateOnce("counterClockwise") },
            ] : [],
            manager.canCreateSubsystemFromSelected() ? [
                { label: "Create subsystem from selection", shortcut: `${CTRL}G`, action: () => manager.createSubsystemFromSelected() },
            ] : [],
            link ? [
                { label: link.name ? "Rename link" : "Name link", shortcut: "Double click", action: () => manager.editLinkName(link.id, clientX, clientY) },
                { label: "Select whole link", shortcut: "Shift+Double click", action: () => manager.selectLink(link.id) },
            ] : [],
            note ? [
                { label: "Edit text", shortcut: "Double click", action: () => note.beginNoteEdit(this.communicationManager) },
            ] : [
                ...(single instanceof BlockVisual || single instanceof SubsystemVisual ? [
                    { label: "Rename", shortcut: "Double click on label", action: () => single.beginLabelEdit() },
                ] : []),
                ...(single instanceof BlockVisual ? [
                    { label: "Open", shortcut: "Double click", action: () => this.communicationManager.notifyDoubleClickOnBlock(single.id) },
                ] : []),
                ...(single && block && isSubmodelBlock(block) ? [
                    { label: "Open submodel", action: () => this.communicationManager.openSubmodel(block.id) },
                ] : []),
                ...(single instanceof SubsystemVisual ? [
                    { label: "Open", shortcut: "Double click", action: () => this.communicationManager.notifyDoubleClickOnSubsystem(single.id) },
                ] : []),
            ],
        ];
    }

    private getCanvasItems(clientX: number, clientY: number): MenuItem[][] {
        return [
            [
                { label: "Paste", shortcut: `${CTRL}V`, action: () => void this.selectableManager.pasteFromClipboard(clientX, clientY) },
                { label: "Add block...", shortcut: "Double click", action: () => this.blockSearch.open(clientX, clientY) },
            ],
            [
                { label: "Select all", shortcut: `${CTRL}A`, action: () => this.selectableManager.selectAll() },
                { label: "Reset zoom", action: this.resetZoom },
            ],
        ];
    }
}
