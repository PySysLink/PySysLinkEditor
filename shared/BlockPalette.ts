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