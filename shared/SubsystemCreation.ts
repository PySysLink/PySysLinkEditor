// Moves some elements of a system to a new subsystem. The links that cross its border are cut in two, with a port
// between them. The parts that are far from the border keep their shape.
import { ROUTING_LIBRARY, getTag } from "./GotoFrom";
import { findElement, getElementBounds, getPortPosition } from "./JsonManager";
import { BlockData, IdType, JsonData, SubsystemData } from "./JsonTypes";
import { Bounds, Link, LinkJson, SegmentNode, TargetNodeInfo } from "./Link";
import { ALL_DIRECTIONS, DIRECTIONS, Line, PathEnd, Point, findPath, isOpposite } from "./LinkRouting";
import { isNote } from "./Notes";
import { isPortBlock } from "./Submodels";
import { getNonce } from "./util";

type Element = BlockData | SubsystemData;

/** New elements as the ones of the palette. Their position is changed later. */
export interface ElementFactory {
    createSubsystem(): SubsystemData;
    createBlock(blockType: "input_port" | "output_port" | "goto" | "from"): BlockData;
}

const FREE_END = "undefined";
const PORT_SPACING = 20; // The one of getPortPosition
/** Free space around the content of the subsystem, before its ports. Each link can need a different place to turn. */
const PORT_DISTANCE = 60;
const PORT_DISTANCE_PER_LINK = 10;
/** Vertical space between the ports, that have their label below */
const BLOCK_GAP = 30;
const GRID_SIZE = 20;

const elementsOf = (json: JsonData): Element[] => [...(json.blocks ?? []), ...(json.subsystems ?? [])];
/** The notes are behind the rest, and they can be around other elements */
const obstaclesOf = (json: JsonData): Element[] => elementsOf(json).filter(element => !isNote(element));
const toGrid = (value: number): number => Math.round(value / GRID_SIZE) * GRID_SIZE;

function joinBounds(all: Bounds[]): Bounds {
    return {
        minX: Math.min(...all.map(bounds => bounds.minX)), minY: Math.min(...all.map(bounds => bounds.minY)),
        maxX: Math.max(...all.map(bounds => bounds.maxX)), maxY: Math.max(...all.map(bounds => bounds.maxY))
    };
}

const contains = ({ minX, minY, maxX, maxY }: Bounds, { x, y }: Point): boolean => x >= minX && x <= maxX && y >= minY && y <= maxY;
const areTouching = (a: Bounds, b: Bounds): boolean => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

function getSize(element: Element): { width: number, height: number } {
    const { minX, minY, maxX, maxY } = getElementBounds({ ...element, rotation: 0 });
    return { width: maxX - minX, height: maxY - minY };
}

// ---------- The tree of segments of a link ----------

interface Tree { segmentNode: SegmentNode, targetNodes: LinkJson["targetNodes"] }

/** Only the branches that end in these targets, and without consecutive segments in the same line. The original does not change. */
function keepBranches({ segmentNode, targetNodes }: LinkJson, segmentIds: IdType[]): Tree {
    const targets: LinkJson["targetNodes"] = {};
    const visit = (node: SegmentNode): SegmentNode | undefined => {
        if (node.children.length === 0) {
            if (!segmentIds.includes(node.id) || !targetNodes[node.id]) { return undefined; }
            const id = getNonce();
            targets[id] = { ...targetNodes[node.id] };
            return { ...node, id };
        }
        const children = node.children.map(visit).filter(child => child !== undefined);
        if (children.length === 1 && children[0].orientation === node.orientation) {
            return children[0];
        }
        return children.length > 0 ? { ...node, id: getNonce(), children } : undefined;
    };
    return { segmentNode: visit(segmentNode)!, targetNodes: targets };
}

/** Where a segment ends: in its target, or in the segment that goes to the side */
function getEnd(node: SegmentNode, targetNodes: LinkJson["targetNodes"]): Point {
    if (node.children.length === 0) {
        return targetNodes[node.id];
    }
    const side = (node.children.find(child => child.orientation !== node.orientation) ?? node.children[0]).xOrY;
    return node.orientation === "Horizontal" ? { x: side, y: node.xOrY } : { x: node.xOrY, y: side };
}

/** Undefined if the segment does not have length */
function getDirection(node: SegmentNode, start: Point, end: Point): Point | undefined {
    const length = node.orientation === "Horizontal" ? end.x - start.x : end.y - start.y;
    const [forwards, backwards] = node.orientation === "Horizontal" ? [ALL_DIRECTIONS[0], ALL_DIRECTIONS[2]] : [ALL_DIRECTIONS[1], ALL_DIRECTIONS[3]];
    return length === 0 ? undefined : length > 0 ? forwards : backwards;
}

const exceptOpposite = (direction: Point | undefined): Point[] =>
    direction ? ALL_DIRECTIONS.filter(candidate => !isOpposite(candidate, direction)) : ALL_DIRECTIONS;

/** The segments between the corners of a path: the first one, and the last one, that does not have children yet */
function createSegments(corners: Point[]): { first: SegmentNode, last: SegmentNode } {
    const segments = corners.slice(1).flatMap((to, i): SegmentNode[] => {
        const from = corners[i];
        if (from.x === to.x && from.y === to.y) { return []; }
        return [from.y === to.y
            ? { id: getNonce(), orientation: "Horizontal", xOrY: from.y, children: [] }
            : { id: getNonce(), orientation: "Vertical", xOrY: from.x, children: [] }];
    });
    if (segments.length === 0) {
        segments.push({ id: getNonce(), orientation: "Horizontal", xOrY: corners[0].y, children: [] });
    }
    segments.slice(1).forEach((segment, i) => { segments[i].children = [segment]; });
    return { first: segments[0], last: segments[segments.length - 1] };
}

function getLines(link: LinkJson): Line[] {
    const model = new Link(link);
    const visit = (node: SegmentNode): Line[] => {
        const limits = model.getLimitsOfSegment(node.id);
        return [...(limits ? [{ from: limits.before, to: limits.after }] : []), ...node.children.flatMap(visit)];
    };
    return visit(model.segmentNode);
}

/** One of the two systems, inside or outside of the subsystem, while its part of the links is drawn */
interface Side {
    json: JsonData;
    /** The points that are on this side of the border */
    contains: (point: Point) => boolean;
}

function route(side: Side, start: PathEnd, end: PathEnd, ownLines: Line[]): Point[] {
    const lines = (side.json.links ?? []).flatMap(getLines);
    return findPath(start, end, obstaclesOf(side.json).map(getElementBounds), [...lines, ...ownLines]);
}

function getSourceEnd(json: JsonData, { sourceId, sourcePort, sourceX, sourceY }: LinkJson): PathEnd {
    const element = findElement(json, sourceId);
    return { point: { x: sourceX, y: sourceY }, directions: element ? [DIRECTIONS[element.rotation ?? 0]] : ALL_DIRECTIONS };
}

function getTargetEnd(json: JsonData, { targetId, x, y }: TargetNodeInfo): PathEnd {
    const element = findElement(json, targetId);
    return { point: { x, y }, directions: element ? [DIRECTIONS[element.rotation ?? 0]] : ALL_DIRECTIONS };
}

// The segments are not repeated, so only the ones in the same line have to be joined
const createLink = (id: IdType, { sourceId, sourcePort, sourceX, sourceY, name }: Pick<LinkJson, "sourceId" | "sourcePort" | "sourceX" | "sourceY" | "name">, tree: Tree): LinkJson =>
    new Link({ id, name, sourceId, sourcePort, sourceX, sourceY, ...tree }).toJson(false);

/** The link to the targets that are on this side, from the first point where it is on this side */
interface EndPart extends Tree {
    /** Where the new part has to arrive, unless the link goes directly to a target */
    junction?: PathEnd;
    /** The first point of the part that is kept */
    first: Point;
}

function takeEnd(side: Side, link: LinkJson, segmentIds: IdType[]): EndPart {
    const { segmentNode, targetNodes } = keepBranches(link, segmentIds);
    let node = segmentNode;
    while (node.children.length === 1 && !side.contains(getEnd(node, targetNodes))) {
        node = node.children[0];
    }
    const first = getEnd(node, targetNodes);
    if (node.children.length === 0) {
        return { segmentNode: node, targetNodes, first };
    }
    const directions = node.children.map(child => getDirection(child, first, getEnd(child, targetNodes)));
    return {
        segmentNode: node, targetNodes, first,
        // At a junction, one of the branches has to continue in the same line
        junction: {
            point: first,
            directions: node.children.length === 1 ? exceptOpposite(directions[0]) : directions.filter(direction => direction !== undefined)
        }
    };
}

/** The first part of a link that was cut, from a port of the border to the rest of it */
function connectStart(side: Side, id: IdType, blockId: IdType, port: number, name: string | undefined, { segmentNode, targetNodes, junction }: EndPart): void {
    const position = getPortPosition(side.json, blockId, "output", port)!;
    const source = { sourceId: blockId, sourcePort: port, sourceX: position.x, sourceY: position.y };
    const target = targetNodes[segmentNode.id];
    const start = getSourceEnd(side.json, { id, ...source, segmentNode, targetNodes });
    const kept = target ? [] : getLines({ id, ...source, segmentNode, targetNodes }).slice(1);
    const { first, last } = createSegments(route(
        side, start, junction ?? getTargetEnd(side.json, target), kept
    ));
    if (target) {
        delete targetNodes[segmentNode.id];
        targetNodes[last.id] = target;
    } else {
        last.children = segmentNode.children;
    }
    side.json.links!.push(createLink(id, { ...source, name }, { segmentNode: first, targetNodes }));
}

/**
 * The first part of a link, with the targets of this side, and a branch to a port of the border in place of the targets
 * of the other one.
 */
function connectEnd(side: Side, id: IdType, link: LinkJson, keptIds: IdType[], otherId: IdType, blockId: IdType, port: number): void {
    const { segmentNode, targetNodes } = keepBranches(link, [...keptIds, otherId]);
    const position = getPortPosition(side.json, blockId, "input", port)!;
    const { targetId, port: targetPort } = link.targetNodes[otherId];
    const isOther = (node: SegmentNode) => targetNodes[node.id]?.targetId === targetId && targetNodes[node.id].port === targetPort;

    // The segments to the target of the other side, with their start
    const path: { node: SegmentNode, start: Point, end: Point }[] = [];
    const findOther = (node: SegmentNode, start: Point): boolean => {
        const end = getEnd(node, targetNodes);
        path.push({ node, start, end });
        if (node.children.length === 0 ? isOther(node) : node.children.some(child => findOther(child, end))) { return true; }
        path.pop();
        return false;
    };
    findOther(segmentNode, { x: link.sourceX, y: link.sourceY });
    delete targetNodes[path[path.length - 1].node.id];

    // Everything until the last junction is needed, and then until the link leaves this side
    const junctionIndex = path.map(({ node }) => node.children.length > 1).lastIndexOf(true);
    let lastIndex = junctionIndex;
    while (lastIndex + 1 < path.length - 1 && side.contains(path[lastIndex + 1].end)) { lastIndex++; }

    let root = segmentNode;
    let start = getSourceEnd(side.json, link);
    let attach = (segment: SegmentNode): void => { root = segment; };
    if (lastIndex >= 0) {
        const { node, start: before, end } = path[lastIndex];
        node.children = node.children.filter(child => child !== path[lastIndex + 1].node);
        attach = segment => { node.children.push(segment); };
        start = { point: end, directions: exceptOpposite(getDirection(node, before, end)) };
        if (lastIndex === junctionIndex) {
            // The other branch is in the same line or to the side, and this one has to be the other thing
            const isLineFree = node.children[0].orientation !== node.orientation;
            const isInLine = ({ x }: Point) => (x !== 0) === (node.orientation === "Horizontal");
            start.directions = start.directions.filter(direction => isInLine(direction) === isLineFree);
        }
    }
    const source = { sourceId: link.sourceId, sourcePort: link.sourcePort, sourceX: link.sourceX, sourceY: link.sourceY };
    const kept = lastIndex >= 0 ? getLines({ id, ...source, segmentNode, targetNodes }) : [];
    const target = { targetId: blockId, port, ...position };
    const { first, last } = createSegments(route(side, start, getTargetEnd(side.json, target), kept));
    attach(first);
    targetNodes[last.id] = target;
    side.json.links!.push(createLink(id, { ...source, name: link.name }, { segmentNode: root, targetNodes }));
}

// ---------- The ports ----------

/** A link that crosses the border */
interface Crossing {
    link: LinkJson;
    isInput: boolean;
    insideIds: IdType[];
    outsideIds: IdType[];
}

/** The targets of a link by the side where they are, and if its source is inside. The free ends are with the rest of the link. */
function classify(link: LinkJson, isInside: (id: IdType) => boolean, isSelected: boolean): Omit<Crossing, "link" | "isInput"> & { isSourceInside: boolean } {
    const targets = Object.entries(link.targetNodes);
    const connected = targets.filter(([, { targetId }]) => targetId !== FREE_END);
    const isSourceInside = link.sourceId !== FREE_END ? isInside(link.sourceId)
        : connected.length > 0 ? connected.every(([, { targetId }]) => isInside(targetId)) : isSelected;
    const isTargetInside = ({ targetId }: TargetNodeInfo) => targetId === FREE_END ? isSourceInside : isInside(targetId);
    return {
        isSourceInside,
        insideIds: targets.filter(([, target]) => isTargetInside(target)).map(([id]) => id),
        outsideIds: targets.filter(([, target]) => !isTargetInside(target)).map(([id]) => id)
    };
}

/** The name of the link, or the one of the block where it comes from */
function getSignalName(json: JsonData, { sourceId, sourcePort, name: linkName }: LinkJson, usedNames: Set<string>): string {
    const element = findElement(json, sourceId);
    let name = linkName || "signal";
    if (element && !linkName) {
        const information = "jsonData" in element ? element.subsystemRenderInformation : element.blockRenderInformation;
        name = getTag(element) ?? element.label;
        if (element.outputPorts > 1) {
            name += ` ${information?.output_port_labels?.[sourcePort] ?? sourcePort + 1}`;
        }
    }
    let unique = name;
    for (let i = 2; usedNames.has(unique); i++) { unique = `${name} ${i}`; }
    usedNames.add(unique);
    return unique;
}

/** Positions as close as possible to the wanted ones, that are sorted, with a minimum distance between them */
export function spread(wanted: number[], distance: number): number[] {
    const groups: { start: number, count: number }[] = [];
    for (const position of wanted) {
        let group = { start: position, count: 1 };
        for (let last = groups[groups.length - 1]; last && last.start + last.count * distance > group.start; last = groups[groups.length - 1]) {
            groups.pop();
            const count = last.count + group.count;
            // The mean of the start that each element wants
            group = { start: (last.start * last.count + (group.start - last.count * distance) * group.count) / count, count };
        }
        groups.push(group);
    }
    // Steps of a few pixels in the links are not nice
    return groups.flatMap(({ start, count }) => Array.from({ length: count }, (_, i) => (count > 1 ? Math.round(start / 10) * 10 : start) + i * distance));
}

/**
 * A goto and its from blocks have to be in the same system. If only some of them are moved, the signal goes through the
 * border, from a new `from` on one side to a new `goto` on the other one.
 */
function getSeparatedTags(json: JsonData, isInside: (id: IdType) => boolean): { tag: string, isInput: boolean }[] {
    const blocks = (json.blocks ?? []).filter(block => block.blockLibrary === ROUTING_LIBRARY);
    return blocks.filter(({ blockType }) => blockType === "goto").flatMap(goto => {
        const tag = getTag(goto)!;
        const isInput = !isInside(goto.id);
        const isSeparated = blocks.some(block => block.blockType === "from" && getTag(block) === tag && isInside(block.id) === isInput);
        return isSeparated ? [{ tag, isInput }] : [];
    });
}

function setPosition(element: Element, x: number, y: number): void {
    element.x = Math.round(x);
    element.y = Math.round(y);
}

// ---------- The subsystem ----------

/** The elements that would be moved. The ports are the ones of this system, so they stay in it. */
export function getMovableElements(json: JsonData, selectedIds: IdType[]): Element[] {
    return elementsOf(json).filter(element => selectedIds.includes(element.id) && !isPortBlock(element));
}

/** Returns the new system, and the id of the subsystem, or undefined if there is nothing to move */
export function createSubsystemFromElements(
    originalJson: JsonData, selectedIds: IdType[], selectedLinkIds: IdType[], factory: ElementFactory, snap = (value: number) => value
): { json: JsonData, subsystemId: IdType } | undefined {
    const json = structuredClone(originalJson);
    const moved = getMovableElements(json, selectedIds);
    if (moved.length === 0) { return undefined; }
    const insideIds = new Set(moved.map(element => element.id));
    const isInside = (id: IdType) => insideIds.has(id);
    const bounds = joinBounds(moved.map(getElementBounds));

    // As a feedback, that usually goes from the right to the left
    const movedBlocks = moved.filter(element => !isNote(element));
    const isBackwards = movedBlocks.length > 0 && movedBlocks.every(element => element.rotation === 180);
    const isOnLeft = (isInput: boolean) => isInput !== isBackwards;
    const subsystem = factory.createSubsystem();
    subsystem.rotation = isBackwards ? 180 : 0;
    const inner: Side = { json: { ...subsystem.jsonData, blocks: [], links: [], subsystems: [] }, contains: point => contains(bounds, point) };
    const outer: Side = { json: { ...json, blocks: [], links: [], subsystems: [] }, contains: () => true };
    json.blocks?.forEach(block => (isInside(block.id) ? inner : outer).json.blocks!.push(block));
    json.subsystems?.forEach(other => (isInside(other.id) ? inner : outer).json.subsystems!.push(other));

    // The links that do not cross the border do not change
    const crossings: Crossing[] = [];
    for (const link of json.links ?? []) {
        const { isSourceInside, ...targets } = classify(link, isInside, selectedLinkIds.includes(link.id));
        const others = isSourceInside ? targets.outsideIds : targets.insideIds;
        if (others.length > 0) {
            crossings.push({ link, isInput: !isSourceInside, ...targets });
        } else {
            (isSourceInside ? inner : outer).json.links!.push(link);
        }
    }

    // In the place of the blocks, and not much bigger, so that it does not go over the ones around it
    const tags = getSeparatedTags(json, isInside);
    const getCount = (isInput: boolean) => [...crossings, ...tags].filter(crossing => crossing.isInput === isInput).length;
    const information = subsystem.subsystemRenderInformation!;
    const minimumHeight = Math.max(60, (Math.max(getCount(true), getCount(false)) + 1) * PORT_SPACING);
    const [width, height] = [bounds.maxX - bounds.minX, bounds.maxY - bounds.minY];
    information.width = Math.min(information.default_width, Math.max(120, toGrid(width)));
    information.height = Math.min(information.max_height, Math.max(minimumHeight, Math.min(information.default_height, toGrid(height))));
    setPosition(
        subsystem, snap((bounds.minX + bounds.maxX - information.width) / 2), snap((bounds.minY + bounds.maxY - information.height) / 2)
    );
    subsystem.inputPorts = information.input_ports = getCount(true);
    subsystem.outputPorts = information.output_ports = getCount(false);
    const border = joinBounds([bounds, getElementBounds(subsystem)]);
    outer.contains = point => !contains(border, point);

    // Below everything, in both sides
    for (const { tag, isInput } of tags) {
        const createTag = (side: Side, blockType: "goto" | "from", getX: (width: number) => number, startY: number): BlockData => {
            const block = factory.createBlock(blockType);
            block.properties.Tag.value = tag;
            block.rotation = subsystem.rotation;
            if (block.blockRenderInformation) { block.blockRenderInformation.text = tag; }
            setPosition(block, getX(getSize(block).width), startY);
            const isFree = () => !obstaclesOf(side.json).some(element => areTouching(getElementBounds(element), getElementBounds(block)));
            while (!isFree()) { block.y += GRID_SIZE; }
            side.json.blocks!.push(block);
            return block;
        };
        const innerX = (blockWidth: number) => isOnLeft(isInput) ? bounds.minX : bounds.maxX - blockWidth;
        const outerX = (blockWidth: number) => isOnLeft(isInput) ? border.minX - PORT_DISTANCE - blockWidth : border.maxX + PORT_DISTANCE;
        const [innerY, outerY] = [bounds.maxY + 2 * BLOCK_GAP, border.maxY + BLOCK_GAP];
        const from = isInput ? createTag(outer, "from", outerX, outerY) : createTag(inner, "from", innerX, innerY);
        const goto = isInput ? createTag(inner, "goto", innerX, innerY) : createTag(outer, "goto", outerX, outerY);

        const source = getPortPosition(isInput ? outer.json : inner.json, from.id, "output", 0)!;
        const target = getPortPosition(isInput ? inner.json : outer.json, goto.id, "input", 0)!;
        const segmentId = getNonce();
        crossings.push({
            isInput, insideIds: isInput ? [segmentId] : [], outsideIds: isInput ? [] : [segmentId],
            // It is only to be cut, so its shape does not matter
            link: {
                id: getNonce(), sourceId: from.id, sourcePort: 0, sourceX: source.x, sourceY: source.y,
                targetNodes: { [segmentId]: { targetId: goto.id, port: 0, ...target } },
                segmentNode: { id: segmentId, orientation: "Horizontal", xOrY: source.y, children: [] }
            }
        });
    }

    outer.json.subsystems!.push(subsystem);
    const content = joinBounds([
        ...elementsOf(inner.json).map(getElementBounds),
        ...inner.json.links!.flatMap(getLines).map(({ from, to }) => joinBounds([from, to].map(({ x, y }) => ({ minX: x, maxX: x, minY: y, maxY: y }))))
    ]);
    const names = { all: { ...json, blocks: [...inner.json.blocks!, ...outer.json.blocks!] }, used: { input: new Set<string>(), output: new Set<string>() } };

    for (const isInput of [true, false]) {
        const innerParts = crossings.filter(crossing => crossing.isInput === isInput).map(crossing => {
            const { link, insideIds: targetIds } = crossing;
            const part = isInput ? takeEnd(inner, link, targetIds) : undefined;
            return { ...crossing, part, wantedY: part ? part.first.y : link.sourceY };
        }).sort((a, b) => a.wantedY - b.wantedY);
        // From the top to the bottom, that is the opposite if the subsystem is rotated
        const getIndex = (position: number) => isBackwards ? innerParts.length - 1 - position : position;
        if (innerParts.length === 0) { continue; }

        const ports = innerParts.map(({ link }, position) => {
            const port = factory.createBlock(isInput ? "input_port" : "output_port");
            port.properties.PortIndex.value = getIndex(position);
            port.rotation = subsystem.rotation;
            port.label = getSignalName(names.all, link, names.used[isInput ? "input" : "output"]);
            return port;
        });
        const { width: portWidth, height: portHeight } = getSize(ports[0]);
        const distance = PORT_DISTANCE + PORT_DISTANCE_PER_LINK * ports.length;
        const x = isOnLeft(isInput) ? content.minX - distance - portWidth : content.maxX + distance;
        const positions = spread(innerParts.map(({ wantedY }) => wantedY), portHeight + BLOCK_GAP);
        ports.forEach((port, index) => setPosition(port, x, positions[index] - portHeight / 2));
        inner.json.blocks!.push(...ports);
        information[isInput ? "input_port_labels" : "output_port_labels"] = ports.map((_, index) => ports[getIndex(index)].label);

        innerParts.forEach(({ link, part, insideIds: inside, outsideIds: outside }, position) => {
            const [port, index] = [ports[position], getIndex(position)];
            if (part) {
                connectStart(inner, getNonce(), port.id, 0, link.name, part);
                connectEnd(outer, link.id, link, outside, inside[0], subsystem.id, index);
            } else {
                connectEnd(inner, getNonce(), link, inside, outside[0], port.id, 0);
                connectStart(outer, link.id, subsystem.id, index, link.name, takeEnd(outer, link, outside));
            }
        });
    }

    subsystem.jsonData = inner.json;
    return { json: outer.json, subsystemId: subsystem.id };
}
