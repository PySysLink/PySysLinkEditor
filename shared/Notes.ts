// A note is a block without ports that only has a text. The toolkit discards it when the model is compiled.
import { BlockData, SubsystemData } from "./JsonTypes";

export const NOTE_TEXT_PROPERTY = "Text";

export function isNote(element: BlockData | SubsystemData): element is BlockData {
    return "blockLibrary" in element && element.blockLibrary === "annotations_library" && element.blockType === "note";
}
