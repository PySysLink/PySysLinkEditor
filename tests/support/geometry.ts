// What a user sees of a link, and the rules that every link has to follow
import { JsonData } from '../../shared/JsonTypes';
import { Link, LinkJson, SegmentNode } from '../../shared/Link';
import { getPortPosition } from '../../shared/JsonManager';

export interface Point { x: number, y: number }
export interface Line { from: Point, to: Point }

export function allSegments(link: LinkJson): SegmentNode[] {
    const collect = (node: SegmentNode): SegmentNode[] => [node, ...node.children.flatMap(collect)];
    return collect(link.segmentNode);
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function drawnLines(link: LinkJson): Line[] {
    const model = new Link(clone(link));
    return allSegments(link).flatMap(node => {
        const limits = model.getLimitsOfSegment(node.id);
        return limits ? [{ from: limits.before, to: limits.after }] : [];
    });
}

const round = (value: number) => Math.round(value * 100) / 100 + 0;

/** The drawing as text, without depending on how it is divided in segments: two equal drawings give the same text. */
export function drawing(link: LinkJson): string[] {
    const intervals = new Map<string, [number, number][]>();
    const result: string[] = [];
    for (const { from, to } of drawnLines(link)) {
        const [x1, y1, x2, y2] = [from.x, from.y, to.x, to.y].map(round);
        if (x1 !== x2 && y1 !== y2) {
            result.push(`diagonal ${x1},${y1} ${x2},${y2}`);
        } else if (x1 !== x2 || y1 !== y2) {
            const key = y1 === y2 ? `y=${y1}` : `x=${x1}`;
            const [a, b] = y1 === y2 ? [x1, x2] : [y1, y2];
            intervals.set(key, [...(intervals.get(key) ?? []), [Math.min(a, b), Math.max(a, b)]]);
        }
    }
    for (const [key, list] of intervals) {
        list.sort((a, b) => a[0] - b[0]);
        const merged: [number, number][] = [];
        for (const [start, end] of list) {
            const last = merged[merged.length - 1];
            if (last && start <= last[1]) {
                last[1] = Math.max(last[1], end);
            } else {
                merged.push([start, end]);
            }
        }
        result.push(...merged.map(([start, end]) => `${key} from ${start} to ${end}`));
    }
    return result.sort();
}

export const drawings = (json: JsonData): Record<string, string[]> =>
    Object.fromEntries((json.links ?? []).map(link => [link.id, drawing(link)]));

/** Which ports are connected, as "A:0 > B:0", without depending on the ids of the links. The free ends are "free". */
export function connections(json: JsonData): string[] {
    const name = (id: string, port: number) => id === 'undefined' ? 'free' : `${id}:${port}`;
    return (json.links ?? []).flatMap(link =>
        Object.values(link.targetNodes).map(target =>
            `${name(link.sourceId, link.sourcePort)} > ${target ? name(target.targetId, target.port) : 'missing target'}`)
    ).sort();
}

const touches = (point: Point, line: Line): boolean => {
    const within = (value: number, a: number, b: number) => value >= Math.min(a, b) - 0.01 && value <= Math.max(a, b) + 0.01;
    return within(point.x, line.from.x, line.to.x) && within(point.y, line.from.y, line.to.y);
};
/** For horizontal and vertical lines */
const linesTouch = (a: Line, b: Line): boolean => {
    const overlap = (a1: number, a2: number, b1: number, b2: number) =>
        Math.max(Math.min(a1, a2), Math.min(b1, b2)) <= Math.min(Math.max(a1, a2), Math.max(b1, b2)) + 0.01;
    return overlap(a.from.x, a.to.x, b.from.x, b.to.x) && overlap(a.from.y, a.to.y, b.from.y, b.to.y);
};

/** The broken rules of the links of a diagram, or an empty list if everything is right. */
export function linkProblems(json: JsonData): string[] {
    const problems: string[] = [];
    const seenIds = new Set<string>();
    for (const link of json.links ?? []) {
        const report = (problem: string) => problems.push(`${link.id}: ${problem}`);
        const model = new Link(clone(link));
        const segments = allSegments(link);
        for (const { id } of [link, ...segments]) {
            if (seenIds.has(id)) {
                report(`the id ${id} is repeated`);
            }
            seenIds.add(id);
        }

        const leaves = segments.filter(node => node.children.length === 0).map(node => node.id);
        leaves.filter(id => !link.targetNodes[id]).forEach(id => report(`the last segment ${id} has no target`));
        Object.keys(link.targetNodes).filter(id => !leaves.includes(id)).forEach(id => report(`the target ${id} is not at the end of a segment`));

        for (const node of segments) {
            const limits = model.getLimitsOfSegment(node.id);
            if (!limits) {
                report(`the segment ${node.id} can not be drawn`);
                continue;
            }
            const { before, after } = limits;
            if (node.orientation === 'Horizontal' ? before.y !== after.y : before.x !== after.x) {
                report(`the ${node.orientation} segment ${node.id} is diagonal, from ${before.x},${before.y} to ${after.x},${after.y}`);
            }
        }

        const source = { x: link.sourceX, y: link.sourceY };
        const pending = drawnLines(link);
        const reached: Line[] = [{ from: source, to: source }];
        for (let i = 0; i < reached.length; i++) {
            for (let j = pending.length - 1; j >= 0; j--) {
                if (linesTouch(reached[i], pending[j])) {
                    reached.push(...pending.splice(j, 1));
                }
            }
        }
        if (pending.length > 0) {
            report('some segments are separated from the source');
        }

        const checkPort = (blockId: string, type: 'input' | 'output', port: number, end: Point) => {
            if (blockId === 'undefined') {
                return;
            }
            const position = getPortPosition(json, blockId, type, port);
            if (!position) {
                report(`it is connected to ${blockId}, that does not exist`);
            } else if (Math.hypot(position.x - end.x, position.y - end.y) > 0.01) {
                report(`its end ${end.x},${end.y} is not at the ${type} port ${blockId}:${port}, at ${position.x},${position.y}`);
            }
        };
        checkPort(link.sourceId, 'output', link.sourcePort, source);
        for (const [id, target] of Object.entries(link.targetNodes)) {
            if (target) {
                checkPort(target.targetId, 'input', target.port, target);
                if (!reached.some(line => touches(target, line))) {
                    report(`the target ${id} is separated from the link`);
                }
            }
        }
    }
    return problems;
}
