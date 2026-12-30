// The places next to a link where its name can be
import { Link, LinkNamePosition, SegmentNode } from "./Link";

// Distances to the line, and to the ports
const LINE_GAP = 6; // The arrows are wider than the line
const END_GAP = 8;
// In the shorter segments there is no place for a text
const MIN_LENGTH = 20;

/** Point of a text, that is its top left corner with (0, 0) and the bottom right one with (1, 1) */
export interface TextPoint { x: number, y: number, alignX: number, alignY: number }

/** Extra distance to the ports with a label */
export interface EndGaps { source: number, targets: Record<string, number> }

export function getNamePoint(link: Link, position: LinkNamePosition, gaps: EndGaps = { source: 0, targets: {} }): TextPoint | undefined {
    const segmentId = position.place === "source" ? link.segmentNode.id : position.segmentId ?? "";
    const segment = link.findSegmentNodeById(segmentId);
    const limits = link.getLimitsOfSegment(segmentId);
    if (!segment || !limits) { return undefined; }

    const isHorizontal = segment.orientation === "Horizontal";
    const [start, end] = isHorizontal ? [limits.before.x, limits.after.x] : [limits.before.y, limits.after.y];
    const direction = end < start ? -1 : 1;
    let [along, alignAlong] = [(start + end) / 2, 0.5];
    if (position.place === "source") {
        [along, alignAlong] = [start + direction * (END_GAP + gaps.source), direction > 0 ? 0 : 1];
    } else if (position.place === "target") {
        [along, alignAlong] = [end - direction * (END_GAP + (gaps.targets[segmentId] ?? 0)), direction > 0 ? 1 : 0];
    }
    const [across, alignAcross] = position.side === "before" ? [segment.xOrY - LINE_GAP, 1] : [segment.xOrY + LINE_GAP, 0];
    return isHorizontal
        ? { x: along, y: across, alignX: alignAlong, alignY: alignAcross }
        : { x: across, y: along, alignX: alignAcross, alignY: alignAlong };
}

export function getNamePositions(link: Link): LinkNamePosition[] {
    const places: Omit<LinkNamePosition, "side">[] = [{ place: "source" }];
    const visit = (node: SegmentNode): void => {
        const limits = link.getLimitsOfSegment(node.id);
        if (limits && Math.hypot(limits.after.x - limits.before.x, limits.after.y - limits.before.y) >= MIN_LENGTH) {
            places.push({ place: "middle", segmentId: node.id });
        }
        if (link.targetNodes[node.id]) {
            places.push({ place: "target", segmentId: node.id });
        }
        node.children.forEach(visit);
    };
    visit(link.segmentNode);
    return places.flatMap(place => [{ ...place, side: "before" as const }, { ...place, side: "after" as const }]);
}

export function getNearestNamePosition(link: Link, { x, y }: { x: number, y: number }, gaps?: EndGaps): LinkNamePosition {
    let nearest = { position: link.getDefaultNamePosition(), distance: Infinity };
    for (const position of getNamePositions(link)) {
        const point = getNamePoint(link, position, gaps);
        const distance = point ? Math.hypot(point.x - x, point.y - y) : Infinity;
        if (distance < nearest.distance) { nearest = { position, distance }; }
    }
    return nearest.position;
}
