import { BlockPropertyMetadata, BlockRenderInformation, PortType } from "./JsonTypes";

export interface BlockConfigurationValue {
  name: string;
  defaultValue: any;
  type: string;
  metadata?: BlockPropertyMetadata;
}

export interface BlockType {
  name: string;
  configurationValues?: { [name: string]: BlockConfigurationValue };
  inputPortNumber: number;
  outputPortNumber: number;
  inputPortTypes: PortType[];
  outputPortTypes: PortType[];
  previewRenderInformation: BlockRenderInformation;
}

export interface Library {
  name: string;
  pluginType: string;
  blockTypes: BlockType[];
}

export interface PaletteBlock {
  library: string;
  blockType: string;
  /** Only shown when the user asks for the hidden blocks */
  hidden: boolean;
}

export interface PaletteCategory {
  name: string;
  uncategorized: boolean;
  blocks: PaletteBlock[];
  subcategories: PaletteCategory[];
}

/** Organization of the blocks of the libraries, as given by the toolkit */
export interface Palette {
  categories: PaletteCategory[];
}

/** What the user has chosen on the palette, kept while the editor is open */
export interface PaletteViewState {
  showHidden?: boolean;
  /** Sections the user has opened (true) or closed (false) */
  sections?: { [key: string]: boolean };
}
