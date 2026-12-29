import { BlockType, Library, PaletteBlock, PaletteCategory } from "../../shared/BlockPalette";
import { BlockPalette } from "./BlockPalette";
import { POPUP_CLASS, placePopup } from "./Popup";
import { SelectableManager } from "./SelectableManager";

// With more sections than these ones after filtering, they stay closed
const MAX_OPEN_SECTIONS = 2;
const BEST_MATCH_CLASS = "block-palette-item--best";

/**
 * The block with the largest part of its name matched by the text. As all of them have the whole text, it is the one with the
 * shortest name. If there are several, the first one whose name has the text nearest to its start.
 */
function findBestMatch(blocks: PaletteBlock[], words: string[]): PaletteBlock | undefined {
    const getStart = ({ blockType }: PaletteBlock): number => Math.min(...words.map(word => blockType.toLowerCase().indexOf(word)));
    return [...blocks].sort((a, b) => a.blockType.length - b.blockType.length || getStart(a) - getStart(b))[0];
}

/** Small window to search a block of the palette and insert it, opened with a double click on an empty place. */
export class BlockSearch {
    private root: HTMLElement | undefined;
    private readonly input = document.createElement("input");
    private readonly list = document.createElement("div");

    private position = { x: 0, y: 0 };
    /** The block that is inserted with Enter, when there is a text */
    private bestMatch: PaletteBlock | undefined;
    private insertBestMatch: (() => void) | undefined;
    private readonly sectionsOpenedByUser = new Set<string>();

    constructor(
        private readonly blockPalette: BlockPalette,
        private readonly selectableManager: SelectableManager,
        canvas: HTMLElement
    ) {
        this.input.type = "text";
        this.input.placeholder = "Search blocks";
        this.input.setAttribute("aria-label", "Search blocks");
        this.input.addEventListener("input", this.updateList);
        this.list.className = "block-search-list";

        canvas.addEventListener("dblclick", e => {
            if (e.button === 0 && e.target === canvas) {
                this.open(e.clientX, e.clientY);
            }
        });
    }

    /** The block will be inserted at this point of the screen, also if the view is moved while the window is open */
    public open(clientX: number, clientY: number): void {
        this.close();
        this.position = this.selectableManager.screenToCanvas(clientX, clientY);
        this.sectionsOpenedByUser.clear();
        this.input.value = "";
        this.updateList();

        this.root = document.createElement("div");
        this.root.className = `block-search ${POPUP_CLASS}`;
        this.root.tabIndex = -1;
        this.root.setAttribute("role", "dialog");
        this.root.setAttribute("aria-label", "Add a block");
        this.root.append(this.input, this.list);
        this.root.addEventListener("keydown", this.onKeyDown);
        this.root.addEventListener("mousedown", this.keepFocus);
        document.body.appendChild(this.root);
        placePopup(this.root, clientX, clientY);
        this.input.focus();

        document.addEventListener("mousedown", this.onMouseDownInDocument, true);
        window.addEventListener("blur", this.close);
    }

    public close = (): void => {
        document.removeEventListener("mousedown", this.onMouseDownInDocument, true);
        window.removeEventListener("blur", this.close);
        this.root?.remove();
        this.root = undefined;
    };

    private onMouseDownInDocument = (e: MouseEvent): void => {
        if (!this.root?.contains(e.target as Node)) {
            this.close();
        }
    };

    // The text can still be written after opening a section. The list needs the event for its scroll bar.
    private keepFocus = (e: MouseEvent): void => {
        if (e.target !== this.input && e.target !== this.list) {
            e.preventDefault();
        }
    };

    private onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === "Escape") {
            e.preventDefault();
            this.close();
        } else if (e.key === "Enter" && e.target === this.input && !e.isComposing) {
            e.preventDefault();
            this.insertBestMatch?.();
        }
    };

    private insert(library: Library, blockType: BlockType): void {
        this.close();
        this.selectableManager.addFromPalette(library, blockType, this.position);
    }

    private updateList = (): void => {
        const words = this.input.value.toLowerCase().split(/\s+/).filter(word => word !== "");
        const categories = this.blockPalette.getFilteredCategories(block => words.every(word => block.blockType.toLowerCase().includes(word)));

        const isFiltering = words.length > 0;
        this.insertBestMatch = undefined;
        this.bestMatch = isFiltering
            ? findBestMatch(categories.flatMap(({ blocks, subcategories }) => [...blocks, ...subcategories.flatMap(section => section.blocks)]), words)
            : undefined;
        this.moveBestMatchToTop(categories);
        categories.forEach(category => this.moveBestMatchToTop(category.subcategories));

        const sectionCount = [...categories, ...categories.flatMap(category => category.subcategories)].filter(section => section.blocks.length > 0).length;
        const openCategories = isFiltering && categories.length <= MAX_OPEN_SECTIONS;
        const openSubcategories = isFiltering && sectionCount <= MAX_OPEN_SECTIONS;
        this.list.replaceChildren(...categories.map(category => this.createSection(category, openCategories, openSubcategories)));
        if (categories.length === 0) {
            const message = document.createElement("p");
            message.className = "block-search-empty";
            message.textContent = "No blocks found";
            this.list.appendChild(message);
        }
        this.list.scrollTop = 0;
        this.list.querySelector(`.${BEST_MATCH_CLASS}`)?.scrollIntoView({ block: "nearest" });
    };

    private hasBestMatch = (section: PaletteCategory): boolean =>
        this.bestMatch !== undefined && (section.blocks.includes(this.bestMatch) || section.subcategories.some(this.hasBestMatch));

    /** The other sections keep their order */
    private moveBestMatchToTop(sections: PaletteCategory[]): void {
        sections.sort((a, b) => Number(this.hasBestMatch(b)) - Number(this.hasBestMatch(a)));
    }

    /** The sections are closed, except the ones opened by the user, the ones of the best match, and the last ones that are left by the filter. */
    private createSection(category: PaletteCategory, isOpen: boolean, openSubcategories: boolean, parent?: PaletteCategory): HTMLElement {
        const details = document.createElement("details");
        details.className = parent ? "block-palette-subcategory" : "block-palette-category";
        const key = JSON.stringify([parent?.name, category.name]);
        details.open = isOpen || this.hasBestMatch(category) || this.sectionsOpenedByUser.has(key);

        const summary = document.createElement("summary");
        const count = category.blocks.length + category.subcategories.reduce((sum, subcategory) => sum + subcategory.blocks.length, 0);
        summary.textContent = `${category.name} (${count})`;
        summary.addEventListener("click", () => {
            // It has not changed yet
            if (details.open) {
                this.sectionsOpenedByUser.delete(key);
            } else {
                this.sectionsOpenedByUser.add(key);
            }
        });
        details.appendChild(summary);

        if (category.blocks.length > 0) {
            const items = document.createElement("div");
            items.className = "block-palette-items";
            items.append(...category.blocks.map(block => this.createItem(block)).filter(item => item !== null));
            details.appendChild(items);
        }
        details.append(...category.subcategories.map(subcategory => this.createSection(subcategory, openSubcategories, openSubcategories, category)));
        return details;
    }

    private createItem(block: PaletteBlock): HTMLElement | null {
        return this.blockPalette.createItem(block, (item, library, blockType) => {
            const insert = (): void => this.insert(library, blockType);
            item.addEventListener("click", insert);
            if (block === this.bestMatch) {
                item.classList.add(BEST_MATCH_CLASS);
                this.insertBestMatch = insert;
            }
        });
    }
}
