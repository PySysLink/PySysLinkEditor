// Links that the editor offers to create: a block in the middle of a link, or between two ports that face each other
import { getElementBounds, getPortPosition } from "./JsonManager";
import { BlockData, IdType, JsonData, Rotation, SubsystemData } from "./JsonTypes";
import { Bounds, Link, LinkJson, SegmentNode } from "./Link";
import { getNonce } from "./util";

const INSERTION_DISTANCE = 10;
/** The links at both sides of an inserted block have to be visible */
const MIN_LINK_LENGTH = 10;
/** Between the ports, so there is place for the arrow */
const MIN_FACING_DISTANCE = 50;

interface Point { x: number, y: number }

export interface Insertion {
    linkId: IdType;
    segmentId: IdType;
    /** From the current position of the block to the one in the link */
    deltaX: number;
    deltaY: number;
}

export interface FacingPorts {
    source: Point & { blockId: IdType, port: number };
    target: Point & { blockId: IdType, port: number };
    rotation: Rotation;
}

const elements = (json: JsonData): (BlockData | SubsystemData)[] => [...(json.blocks ?? []), ...(json.subsystems ?? [])];

function getConnectedPorts(json: JsonData): Set<string> {
    return new Set((json.links ?? []).flatMap(link => [
        `output ${link.sourceId} ${link.sourcePort}`,
        ...Object.values(link.targetNodes).map(target => `input ${target.targetId} ${target.port}`)
    ]));
}

/** Direction from the input to the output of a block */
const DIRECTIONS: Record<Rotation, Point> = { 0: { x: 1, y: 0 }, 90: { x: 0, y: 1 }, 180: { x: -1, y: 0 }, 270: { x: 0, y: -1 } };

/** Distance from one point to other one in a direction, and to the side of it */
function getDistances(from: Point, to: Point, direction: Point): { ahead: number, aside: number } {
    const [x, y] = [to.x - from.x, to.y - from.y];
    return { ahead: x * direction.x + y * direction.y, aside: Math.abs(x * direction.y) + Math.abs(y * direction.x) };
}

/** The segment where a block with only one input and one output, both free, would be inserted if it was dropped now */
export function findInsertion(json: JsonData, elementId: IdType): Insertion | undefined {
    const element = elements(json).find(candidate => candidate.id === elementId);
    if (element?.inputPorts !== 1 || element.outputPorts !== 1) { return undefined; }
    const connected = getConnectedPorts(json);
    const input = getPortPosition(json, elementId, "input", 0);
    const output = getPortPosition(json, elementId, "output", 0);
    if (!input || !output || connected.has(`input ${elementId} 0`) || connected.has(`output ${elementId} 0`)) { return undefined; }
    const direction = DIRECTIONS[element.rotation ?? 0];

    let nearest: Insertion | undefined;
    let nearestDistance = INSERTION_DISTANCE;
    for (const linkJson of json.links ?? []) {
        const link = new Link(linkJson);
        const visit = (segment: SegmentNode): void => {
            const limits = link.getLimitsOfSegment(segment.id);
            if (limits) {
                const start = getDistances(limits.before, input, direction);
                const end = getDistances(output, limits.after, direction);
                const isStraight = getDistances(limits.before, limits.after, direction).aside === 0;
                if (isStraight && start.ahead >= MIN_LINK_LENGTH && end.ahead >= MIN_LINK_LENGTH && start.aside <= nearestDistance) {
                    nearestDistance = start.aside;
                    nearest = {
                        linkId: link.id,
                        segmentId: segment.id,
                        deltaX: direction.x === 0 ? limits.before.x - input.x : 0,
                        deltaY: direction.y === 0 ? limits.before.y - input.y : 0
                    };
                }
            }
            segment.children.forEach(visit);
        };
        visit(link.segmentNode);
    }
    return nearest;
}

/** The two links that replace one when a block is inserted in one of its segments. The block has to be already in its place. */
export function splitLink(json: JsonData, elementId: IdType, { linkId, segmentId }: Insertion): [LinkJson, LinkJson] | undefined {
    const original = json.links?.find(link => link.id === linkId);
    const input = getPortPosition(json, elementId, "input", 0);
    const output = getPortPosition(json, elementId, "output", 0);
    if (!original || !input || !output) { return undefined; }

    const before = new Link(structuredClone(original));
    const segment = before.findSegmentNodeById(segmentId);
    if (!segment) { return undefined; }
    // The second link takes everything after the segment
    const rest: SegmentNode = { ...segment, id: getNonce() };
    const restTargets: LinkJson["targetNodes"] = {};
    const takeTargets = (node: SegmentNode, previousId: IdType): void => {
        if (before.targetNodes[previousId]) {
            restTargets[node.id] = before.targetNodes[previousId];
            delete before.targetNodes[previousId];
        }
        node.children.forEach(child => takeTargets(child, child.id));
    };
    takeTargets(rest, segmentId);
    segment.children = [];
    before.targetNodes[segmentId] = { targetId: elementId, port: 0, x: input.x, y: input.y };

    return [
        before.toJson(),
        { id: getNonce(), sourceId: elementId, sourcePort: 0, sourceX: output.x, sourceY: output.y, targetNodes: restTargets, segmentNode: rest }
    ];
}

/** Free output ports with a free input port in front of them, in the same line and without anything between them */
export function findFacingPorts(json: JsonData): FacingPorts[] {
    const connected = getConnectedPorts(json);
    const getFreePorts = (type: "input" | "output") => elements(json).flatMap(element =>
        Array.from({ length: type === "input" ? element.inputPorts : element.outputPorts }, (_, port) => port)
            .filter(port => !connected.has(`${type} ${element.id} ${port}`))
            .map(port => ({ blockId: element.id, port, rotation: element.rotation ?? 0, ...getPortPosition(json, element.id, type, port)! })));
    const inputs = getFreePorts("input");
    const allBounds = elements(json).map(element => ({ id: element.id, bounds: getElementBounds(element) }));

    return getFreePorts("output").flatMap(({ rotation, ...source }) => {
        const direction = DIRECTIONS[rotation];
        const [nearest] = inputs
            .filter(input => input.rotation === rotation && getDistances(source, input, direction).aside < 1)
            .map(({ rotation: _, ...target }) => ({ target, distance: getDistances(source, target, direction).ahead }))
            .filter(({ distance }) => distance >= MIN_FACING_DISTANCE)
            .sort((a, b) => a.distance - b.distance);
        const isFree = nearest && !allBounds.some(({ id, bounds }) => id !== source.blockId && id !== nearest.target.blockId && isCrossed(bounds, source, nearest.target));
        return isFree ? [{ source, target: nearest.target, rotation }] : [];
    });
}

/** If a horizontal or vertical line crosses a block */
function isCrossed(bounds: Bounds, from: Point, to: Point): boolean {
    return Math.max(from.x, to.x) > bounds.minX && Math.min(from.x, to.x) < bounds.maxX
        && Math.max(from.y, to.y) > bounds.minY && Math.min(from.y, to.y) < bounds.maxY;
}

export function createLinkBetween({ source, target, rotation }: FacingPorts): LinkJson {
    const id = getNonce();
    const orientation = rotation % 180 === 0 ? "Horizontal" : "Vertical";
    return {
        id: getNonce(),
        sourceId: source.blockId, sourcePort: source.port, sourceX: source.x, sourceY: source.y,
        targetNodes: { [id]: { targetId: target.blockId, port: target.port, x: target.x, y: target.y } },
        segmentNode: { id, orientation, xOrY: orientation === "Horizontal" ? source.y : source.x, children: [] }
    };
}
