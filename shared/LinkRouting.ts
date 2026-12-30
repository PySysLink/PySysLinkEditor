// Finds a path for a link between two points, around the blocks and without going over other links
import { Rotation } from "./JsonTypes";
import { Bounds } from "./Link";

export interface Point { x: number, y: number }
export interface Line { from: Point, to: Point }

export const RIGHT: Point = { x: 1, y: 0 };
export const ALL_DIRECTIONS: Point[] = [RIGHT, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
/** Direction from the input to the output of a block */
export const DIRECTIONS: Record<Rotation, Point> = { 0: ALL_DIRECTIONS[0], 90: ALL_DIRECTIONS[1], 180: ALL_DIRECTIONS[2], 270: ALL_DIRECTIONS[3] };

export const isOpposite = (a: Point, b: Point): boolean => a.x === -b.x && a.y === -b.y;

/** One end of a path, and the directions that the path can have there */
export interface PathEnd { point: Point, directions: Point[] }

const BLOCK_MARGIN = 8;
const LABEL_HEIGHT = 20;
/** Distances to a block, or to an end, where the path can turn */
const BLOCK_DISTANCE = 15;
const TURN_DISTANCES = [20, 30, 40, 50];
/** The blocks that are farther than this from both ends are not taken into account */
const SEARCH_DISTANCE = 150;
/** Closer parallel lines are seen as one */
const LINE_DISTANCE = 6;

// Costs, compared to the one of a pixel of length
const TURN_COST = 40;
const CROSSING_COST = 15;
const OVERLAP_COST = 10;
// It is not forbidden, as there is not always other way
const BLOCK_COST = 30;

const getOverlap = (a1: number, a2: number, b1: number, b2: number): number =>
    Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2));

function getLineCost(from: Point, to: Point, blocks: Bounds[], lines: Line[]): number {
    const isHorizontal = from.y === to.y;
    const [along, across] = isHorizontal ? ["x", "y"] as const : ["y", "x"] as const;
    let cost = Math.abs(to[along] - from[along]);
    for (const { minX, minY, maxX, maxY } of blocks) {
        const [start, end, before, after] = isHorizontal ? [minX, maxX, minY, maxY] : [minY, maxY, minX, maxX];
        if (from[across] > before && from[across] < after) {
            cost += Math.max(0, getOverlap(from[along], to[along], start, end)) * BLOCK_COST;
        }
    }
    for (const line of lines) {
        const isParallel = line.from[across] === line.to[across];
        if (isParallel && Math.abs(line.from[across] - from[across]) < LINE_DISTANCE) {
            cost += Math.max(0, getOverlap(from[along], to[along], line.from[along], line.to[along])) * OVERLAP_COST;
        } else if (!isParallel && getOverlap(line.from[across], line.to[across], from[across], from[across]) >= 0
            && getOverlap(from[along], to[along], line.from[along], line.from[along]) > 0) {
            cost += CROSSING_COST;
        }
    }
    return cost;
}

/** The corners of the path, with its two ends */
export function findPath(start: PathEnd, end: PathEnd, allBlocks: Bounds[], lines: Line[]): Point[] {
    const isNear = ({ minX, minY, maxX, maxY }: Bounds) =>
        getOverlap(minX, maxX, start.point.x, end.point.x) > -SEARCH_DISTANCE && getOverlap(minY, maxY, start.point.y, end.point.y) > -SEARCH_DISTANCE;
    const near = allBlocks.filter(isNear);
    const blocks = near.map(({ minX, minY, maxX, maxY }) => ({
        minX: minX - BLOCK_MARGIN, minY: minY - BLOCK_MARGIN, maxX: maxX + BLOCK_MARGIN, maxY: maxY + LABEL_HEIGHT
    }));

    // The path can only turn in some positions, that make a grid
    const getPositions = (axis: "x" | "y", sides: number[]): number[] => [...new Set([
        start.point[axis], end.point[axis], Math.round((start.point[axis] + end.point[axis]) / 2),
        ...start.directions.flatMap(direction => TURN_DISTANCES.map(distance => start.point[axis] + direction[axis] * distance)),
        ...end.directions.flatMap(direction => TURN_DISTANCES.map(distance => end.point[axis] - direction[axis] * distance)),
        ...sides
    ])].sort((a, b) => a - b);
    const xs = getPositions("x", near.flatMap(({ minX, maxX }) => [minX - BLOCK_DISTANCE, maxX + BLOCK_DISTANCE]));
    const ys = getPositions("y", near.flatMap(({ minY, maxY }) => [minY - BLOCK_DISTANCE, maxY + LABEL_HEIGHT + BLOCK_DISTANCE]));

    // A* algorithm. The direction is part of the state, as the turns have a cost.
    interface State { xIndex: number, yIndex: number, direction?: Point, cost: number, minimumTotal: number, previous?: State }
    const getMinimumRest = (x: number, y: number): number => {
        const [distanceX, distanceY] = [Math.abs(x - end.point.x), Math.abs(y - end.point.y)];
        return distanceX + distanceY + (distanceX > 0 && distanceY > 0 ? TURN_COST : 0);
    };
    const pending: State[] = [{ xIndex: xs.indexOf(start.point.x), yIndex: ys.indexOf(start.point.y), cost: 0, minimumTotal: 0 }];
    const visited = new Set<string>();
    while (pending.length > 0) {
        const state = pending.pop()!; // The most promising one
        const { xIndex, yIndex, direction } = state;
        const key = `${xIndex} ${yIndex} ${direction?.x} ${direction?.y}`;
        if (visited.has(key)) { continue; }
        visited.add(key);
        const point = { x: xs[xIndex], y: ys[yIndex] };
        if (direction && point.x === end.point.x && point.y === end.point.y && end.directions.includes(direction)) {
            return getCorners(state, ({ xIndex, yIndex }) => ({ x: xs[xIndex], y: ys[yIndex] }));
        }
        for (const next of direction ? ALL_DIRECTIONS.filter(candidate => !isOpposite(candidate, direction)) : start.directions) {
            const [nextX, nextY] = [xIndex + next.x, yIndex + next.y];
            if (nextX < 0 || nextX >= xs.length || nextY < 0 || nextY >= ys.length) { continue; }
            const cost = state.cost + (direction && next !== direction ? TURN_COST : 0)
                + getLineCost(point, { x: xs[nextX], y: ys[nextY] }, blocks, lines);
            const minimumTotal = cost + getMinimumRest(xs[nextX], ys[nextY]);
            let [low, high] = [0, pending.length];
            while (low < high) {
                const middle = (low + high) >> 1;
                if (pending[middle].minimumTotal > minimumTotal) { low = middle + 1; } else { high = middle; }
            }
            pending.splice(low, 0, { xIndex: nextX, yIndex: nextY, direction: next, cost, minimumTotal, previous: state });
        }
    }
    // For example, if both ends are in the same point
    return [start.point, { x: end.point.x, y: start.point.y }, end.point];
}

function getCorners<S extends { direction?: Point, previous?: S }>(last: S, getPoint: (state: S) => Point): Point[] {
    const corners = [getPoint(last)];
    for (let state = last; state.previous; state = state.previous) {
        if (state.previous.direction !== state.direction) {
            corners.unshift(getPoint(state.previous));
        }
    }
    return corners;
}
