// The goto and from blocks with the same tag are connected without a link. The toolkit describes them in its README.
import { BlockData, JsonData, SubsystemData } from "./JsonTypes";

export const ROUTING_LIBRARY = "routing_library";

/** Undefined if it is not a goto or a from */
export function getTag(element: BlockData | SubsystemData): string | undefined {
    return "blockLibrary" in element && element.blockLibrary === ROUTING_LIBRARY ? String(element.properties?.Tag?.value) : undefined;
}

/** The tag of a new goto is one that is not used, and the one of a new from is the last goto that does not have any from. */
export function getNewTag(json: JsonData | undefined, blockType: string): string | undefined {
    const getTags = (type: string) => (json?.blocks ?? [])
        .filter(block => block.blockLibrary === ROUTING_LIBRARY && block.blockType === type)
        .map(getTag);
    const [gotos, froms] = [getTags("goto"), getTags("from")];
    if (blockType === "from") {
        return gotos.filter(tag => !froms.includes(tag)).pop() ?? gotos[gotos.length - 1];
    }
    let index = 1;
    while (gotos.includes(`S${index}`)) { index++; }
    return `S${index}`;
}
