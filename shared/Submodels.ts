// Submodels are systems saved in their own file, that are used as a block. The toolkit describes the file in its README.
import { BlockData, BlockProperty, IdType, JsonData, SubsystemData } from "./JsonTypes";
import { BlockConfigurationValue } from "./BlockPalette";

export const SUBMODEL_EXTENSION = ".spslk";
export const SUBMODEL_PATH_PROPERTY = "SubmodelPath";

/** Where a submodel is used: a model, and the subsystems and submodels to get to its block, that is the last one. */
export interface SubmodelContext {
    pslkPath: string;
    /** Empty to use only the variables and the configuration of the model */
    blockIds: IdType[];
}

export function isSubmodelFile(path: string): boolean {
    return path.toLowerCase().endsWith(SUBMODEL_EXTENSION);
}

export function isSubmodelBlock(block: BlockData): boolean {
    return block.blockLibrary === "subsystems_library" && block.blockType === "submodel";
}

/** A port of the subsystem or the submodel where the block is */
export function isPortBlock(element: BlockData | SubsystemData): boolean {
    return "blockLibrary" in element && element.blockLibrary === "subsystems_library" && ["input_port", "output_port"].includes(element.blockType);
}

function getKind(type: string): string {
    return /\[\]$|^(vector|matrix)\b/.test(type) ? "collection" : type === "bool" ? "bool" : "scalar";
}

/** The properties of the block of a submodel for the current parameters of its mask. The values are kept if they can still be used. */
export function updateSubmodelProperties(
    properties: Record<string, BlockProperty>, parameters: Record<string, BlockConfigurationValue>
): Record<string, BlockProperty> {
    const updated: Record<string, BlockProperty> = {};
    if (properties[SUBMODEL_PATH_PROPERTY]) {
        updated[SUBMODEL_PATH_PROPERTY] = properties[SUBMODEL_PATH_PROPERTY];
    }
    for (const [name, { type, defaultValue, metadata }] of Object.entries(parameters)) {
        const previous = properties[name];
        updated[name] = {
            type,
            value: previous && getKind(previous.type) === getKind(type) ? previous.value : defaultValue,
            ...(metadata && Object.keys(metadata).length > 0 ? { metadata } : {}),
            ...(type === "code" && previous?.language ? { language: previous.language } : {}),
        };
    }
    return updated;
}

/** To know if a block has other properties, or they are edited in other way. Their values are not compared. */
export function havePropertiesSameDefinition(a: BlockData, b: BlockData): boolean {
    const getDefinitions = (block: BlockData) => JSON.stringify(
        Object.entries(block.properties ?? {}).map(([name, { type, metadata }]) => [name, type, metadata])
    );
    return getDefinitions(a) === getDefinitions(b);
}

/** The content of a diagram without the versions, that change every time that the document is read */
export function serializeContent(json: Partial<JsonData>): string {
    return JSON.stringify(json, (key, value) => key === "version" && typeof value === "number" ? undefined : value);
}

/** The first index that is not used by the ports of the system */
export function getFreePortIndex(json: JsonData | undefined, blockType: string): number {
    const used = new Set(
        json?.blocks?.filter(block => block.blockType === blockType).map(block => Number(block.properties?.PortIndex?.value))
    );
    let index = 0;
    while (used.has(index)) { index++; }
    return index;
}
