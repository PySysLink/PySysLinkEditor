// blockPalette.ts

import { BlockType, Library, Palette, PaletteBlock, PaletteCategory } from "../../shared/BlockPalette";
import { CommunicationManager } from "./CommunicationManager";
import { createBlockPalettePreview } from "../visualElements/BlockVisual";

export class BlockPalette {
  public libraries: Library[] = [];
  private palette: Palette | null = null;
  private communicationManager: CommunicationManager;
  private sectionsContainer: HTMLElement | undefined = undefined;
  private showHiddenCheckbox: any = undefined;

  constructor(
    communicationManager: CommunicationManager,
    private readonly startDrag: (e: MouseEvent, library: Library, blockType: BlockType) => void
  ) {
    this.communicationManager = communicationManager;
  }

  public updateLibraries = (libraries: Library[], palette: Palette | null): void => {
    this.libraries = libraries;
    this.palette = palette;
    this.renderSections();
  };

  /**
   * Renders the block palette into the webview.
   */
  public renderPalette(paletteContainer: HTMLElement): void {
    const header = document.createElement('div');
    header.className = 'block-palette-header';

    const titleEl = document.createElement('h2');
    titleEl.textContent = 'Block Palette';

    const refreshBtn = document.createElement('vscode-button');
    refreshBtn.setAttribute('appearance', 'secondary');
    refreshBtn.setAttribute('icon', 'refresh');
    refreshBtn.setAttribute('icon-only', '');
    refreshBtn.setAttribute('aria-label', 'Refresh palette');
    refreshBtn.title = 'Refresh palette';
    refreshBtn.addEventListener('click', () => {
      this.communicationManager.requestUpdatePalette();
    });
    header.append(titleEl, refreshBtn);

    this.showHiddenCheckbox = this.createShowHiddenCheckbox();

    this.sectionsContainer = document.createElement('div');
    this.sectionsContainer.className = 'block-palette-sections';

    paletteContainer.replaceChildren(header, this.sectionsContainer, this.showHiddenCheckbox);
    this.renderSections();
  }

  private createShowHiddenCheckbox(): HTMLElement {
    const checkbox: any = document.createElement('vscode-checkbox');
    checkbox.className = 'block-palette-show-hidden';
    checkbox.setAttribute('label', 'Show hidden blocks');
    checkbox.title = 'Show also the blocks hidden by the palette file, like the low level versions of other blocks';
    checkbox.checked = this.communicationManager.getPaletteViewState().showHidden ?? false;
    checkbox.addEventListener('change', () => {
      this.communicationManager.setPaletteViewState({
        ...this.communicationManager.getPaletteViewState(),
        showHidden: checkbox.checked
      });
      this.renderSections();
    });
    return checkbox;
  }

  private renderSections(): void {
    if (!this.sectionsContainer) {
      return;
    }

    const categories = this.getCategories();
    this.showHiddenCheckbox.hidden = !categories.some(category => this.hasHiddenBlocks(category));

    if (this.libraries.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.textContent = 'No libraries available.';
      emptyEl.style.fontStyle = 'italic';
      this.sectionsContainer.replaceChildren(emptyEl);
      return;
    }

    this.sectionsContainer.replaceChildren(
      ...categories
        .map(category => this.createSection(category))
        .filter(section => section !== null)
    );
  }

  /**
   * The categories given by the toolkit, or one for each library if it does not give them.
   */
  private getCategories(): PaletteCategory[] {
    if (this.palette) {
      return this.palette.categories;
    }
    return this.libraries.map(library => ({
      name: library.name,
      uncategorized: false,
      blocks: library.blockTypes.map(block => ({ library: library.name, blockType: block.name, hidden: false })),
      subcategories: []
    }));
  }

  private hasHiddenBlocks(category: PaletteCategory): boolean {
    return category.blocks.some(block => block.hidden)
      || category.subcategories.some(subcategory => this.hasHiddenBlocks(subcategory));
  }

  private countVisibleBlocks(category: PaletteCategory): number {
    return category.blocks.filter(this.isVisible).length
      + category.subcategories.reduce((count, subcategory) => count + this.countVisibleBlocks(subcategory), 0);
  }

  private isVisible = (block: PaletteBlock): boolean => {
    return !block.hidden || this.showHiddenCheckbox.checked;
  };

  /**
   * Creates the collapsible section of a category, or of a subcategory if it has a parent.
   * Returns null if it has no blocks to show.
   */
  private createSection(category: PaletteCategory, parent?: PaletteCategory): HTMLElement | null {
    const blockCount = this.countVisibleBlocks(category);
    if (blockCount === 0) {
      return null;
    }

    const details = document.createElement('details');
    details.className = parent ? 'block-palette-subcategory' : 'block-palette-category';

    // Categories start open and subcategories closed, so all the available sections can be seen
    const key = JSON.stringify(parent ? [parent.name, category.name] : [category.name]);
    const isOpen = (): boolean =>
      this.communicationManager.getPaletteViewState().sections?.[key] ?? (!parent && !category.uncategorized);
    details.open = isOpen();
    details.addEventListener('toggle', () => {
      if (details.isConnected && details.open !== isOpen()) {
        const state = this.communicationManager.getPaletteViewState();
        this.communicationManager.setPaletteViewState({
          ...state,
          sections: { ...state.sections, [key]: details.open }
        });
      }
    });

    const summary = document.createElement('summary');
    summary.textContent = `${category.name} (${blockCount})`;
    details.appendChild(summary);

    const blocks = category.blocks.filter(this.isVisible);
    if (blocks.length > 0) {
      const content = document.createElement('div');
      content.className = 'block-palette-items';
      content.append(...blocks.map(block => this.createItem(block, this.startDragWithMouse)).filter(item => item !== null));
      details.appendChild(content);
    }

    details.append(
      ...category.subcategories
        .map(subcategory => this.createSection(subcategory, category))
        .filter(section => section !== null)
    );
    return details;
  }

  private findBlock(block: PaletteBlock): { library: Library, blockType: BlockType } | null {
    // The same library can be installed more than once
    for (const library of this.libraries.filter(l => l.name === block.library)) {
      const blockType = library.blockTypes.find(b => b.name === block.blockType);
      if (blockType) {
        return { library, blockType };
      }
    }
    return null;
  }

  /** The sections with the available blocks that match, without the empty ones */
  public getFilteredCategories(matches: (block: PaletteBlock) => boolean, categories = this.getCategories()): PaletteCategory[] {
    return categories.map(category => ({
      ...category,
      blocks: category.blocks.filter(block => this.isVisible(block) && matches(block) && this.findBlock(block) !== null),
      subcategories: this.getFilteredCategories(matches, category.subcategories)
    })).filter(category => category.blocks.length > 0 || category.subcategories.length > 0);
  }

  private startDragWithMouse = (item: HTMLElement, library: Library, blockType: BlockType): void => {
    item.addEventListener('mousedown', e => this.startDrag(e, library, blockType));
  };

  public createItem(
    block: PaletteBlock,
    addListeners: (item: HTMLElement, library: Library, blockType: BlockType) => void
  ): HTMLElement | null {
    const found = this.findBlock(block);
    if (!found) {
      return null;
    }
    const { library, blockType } = found;

    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'block-palette-item';
    blockBtn.classList.toggle('block-palette-item--hidden', block.hidden);
    blockBtn.setAttribute('aria-label', `Add ${blockType.name} block`);
    // As it has to be written on the palette file
    blockBtn.title = `${library.name}/${blockType.name}`;

    const previewStage = document.createElement('div');
    previewStage.className = 'block-palette-preview-stage';
    previewStage.appendChild(createBlockPalettePreview(blockType.previewRenderInformation));

    const blockLabel = document.createElement('span');
    blockLabel.className = 'block-palette-item-label';
    blockLabel.textContent = blockType.name;

    blockBtn.append(previewStage, blockLabel);

    addListeners(blockBtn, library, blockType);
    return blockBtn;
  }
}
