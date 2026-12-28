// Random sequences of changes on random diagrams. Whatever they are, the links have to be valid and keep their connections.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { JsonData, Rotation } from '../../shared/JsonTypes';
import {
    correctPortEntries, createNewChildLinkFromSegment, getLimitsOfSegment, moveBlockInJson, moveLinkSegment, moveSourceNode, moveTargetNode, resizeBlock, rotateBlock, updatePortAttachment
} from '../../shared/JsonManager';
import { Link } from '../../shared/Link';
import { block, diagram, from, h, link, to, v } from '../support/diagram';
import { allSegments, connections, drawings, linkProblems } from '../support/geometry';

type Change =
    | { type: 'block', index: number, dx: number, dy: number, steps: number }
    | { type: 'segment', index: number, x: number, y: number }
    | { type: 'rotate', index: number, rotation: Rotation }
    | { type: 'resize', index: number, width: number, height: number }
    | { type: 'branch', index: number }
    | { type: 'target', index: number, x: number, y: number }
    | { type: 'source', index: number, x: number, y: number };

const grid = (min: number, max: number) => fc.integer({ min: min / 10, max: max / 10 }).map(value => value * 10);
const index = fc.nat(50);
const moves: fc.Arbitrary<Change>[] = [
    fc.record({ type: fc.constant('block' as const), index, dx: grid(-200, 200), dy: grid(-200, 200), steps: fc.integer({ min: 1, max: 4 }) }),
    fc.record({ type: fc.constant('segment' as const), index, x: grid(0, 800), y: grid(0, 800) }),
];
const shapes: fc.Arbitrary<Change>[] = [
    fc.record({ type: fc.constant('rotate' as const), index, rotation: fc.constantFrom<Rotation>(0, 90, 180, 270) }),
    fc.record({ type: fc.constant('resize' as const), index, width: grid(40, 120), height: grid(40, 120) }),
];
const branches: fc.Arbitrary<Change>[] = [fc.record({ type: fc.constant('branch' as const), index })];

const place = { x: grid(0, 1200), y: grid(0, 1000) };
const ends: fc.Arbitrary<Change>[] = [
    fc.record({ type: fc.constant('target' as const), index, ...place }),
    fc.record({ type: fc.constant('source' as const), index, ...place }),
];

/** A > B, and A > C + D with two branches. Far from each other, so no end is dropped on another port. */
const start = () => diagram([
    block('A', 100, 300, { outputs: 2 }), block('B', 1000, 110), block('C', 1000, 510), block('D', 1000, 910),
], [
    link('L', from('A', 0), h(320, v(500, h(140, to('B'))))),
    link('M', from('A', 1), h(340, h(340, v(700, h(540, to('C')))), v(400, h(940, to('D'))))),
]);

/** One change as the mouse does it: a drag, that does not remove segments, and the drop. */
function apply(json: JsonData, change: Change): JsonData {
    if (change.type === 'block') {
        const { id, x, y } = json.blocks![change.index % json.blocks!.length];
        for (let i = 1; i <= change.steps; i++) {
            const step = (delta: number) => Math.round(delta * i / change.steps / 10) * 10;
            json = moveBlockInJson(json, id, x + step(change.dx), y + step(change.dy), [id], false);
        }
        return updatePortAttachment(json, [id]);
    }
    if (change.type === 'rotate' || change.type === 'resize') {
        const { id } = json.blocks![change.index % json.blocks!.length];
        return change.type === 'rotate' ? rotateBlock(json, id, change.rotation) : resizeBlock(json, id, change.width, change.height);
    }
    if (change.type === 'source') {
        const { id } = json.links![change.index % json.links!.length];
        return updatePortAttachment(moveSourceNode(json, id, change.x, change.y, [`${id}SourceNode`], false, false), [`${id}SourceNode`]);
    }
    if (change.type === 'target') {
        const targets = json.links!.flatMap(item => Object.keys(item.targetNodes).map(segmentId => ({ linkId: item.id, segmentId })));
        const { linkId, segmentId } = targets[change.index % targets.length];
        return updatePortAttachment(moveTargetNode(json, linkId, segmentId, change.x, change.y, [], false, false), [`${segmentId}TargetNode`]);
    }
    const segments = json.links!.flatMap(item => allSegments(item).map(segment => ({ linkId: item.id, segment })));
    const { linkId, segment } = segments[change.index % segments.length];
    if (change.type === 'segment') {
        return updatePortAttachment(moveLinkSegment(json, linkId, segment.id, change.x, change.y, [segment.id], false), [segment.id]);
    }
    const limits = getLimitsOfSegment(json, linkId, segment.id)!;
    const middle = (a: number, b: number) => Math.round((a + b) / 20) * 10;
    return createNewChildLinkFromSegment(json, linkId, segment.id, middle(limits.before.x, limits.after.x), middle(limits.before.y, limits.after.y))[0];
}

function check(changes: Change[]): void {
    let json = start();
    for (const change of changes) {
        const before = connections(json);
        json = JSON.parse(JSON.stringify(apply(json, change)));
        expect(linkProblems(json), `after ${JSON.stringify(change)}`).toEqual([]);
        // The ends that are moved, or that were already free, can be connected to other ports or links
        if (change.type !== 'branch' && change.type !== 'target' && change.type !== 'source' && !before.some(text => text.includes('free'))) {
            expect(connections(json), `after ${JSON.stringify(change)}`).toEqual(before);
        }
    }
}

// The promise of fc.assert has to be returned, or its failures are not seen
// TEST_RUNS and TEST_SEED allow a longer search from time to time
const options = { numRuns: Number(process.env.TEST_RUNS ?? 1000), seed: Number(process.env.TEST_SEED ?? 1) };

describe('any sequence of changes leaves valid links with the same connections', () => {
    it('moving blocks', () => {
        return fc.assert(fc.property(fc.array(moves[0], { minLength: 1, maxLength: 6 }), check), options);
    });
    it('moving segments', () => {
        return fc.assert(fc.property(fc.array(moves[1], { minLength: 1, maxLength: 6 }), check), options);
    });
    it('rotating and resizing blocks', () => {
        return fc.assert(fc.property(fc.array(fc.oneof(...shapes), { minLength: 1, maxLength: 6 }), check), options);
    });
    it('everything, also with new branches', () => {
        return fc.assert(fc.property(fc.array(fc.oneof(...moves, ...shapes, ...branches), { minLength: 1, maxLength: 8 }), check), options);
    });
    it('also disconnecting and connecting the ends', () => {
        return fc.assert(fc.property(fc.array(fc.oneof(...moves, ...shapes, ...branches, ...ends), { minLength: 1, maxLength: 8 }), check), options);
    });
});

it('cleaning a link again does not change it', () => {
    return fc.assert(fc.property(fc.array(fc.oneof(...moves), { minLength: 1, maxLength: 5 }), changes => {
        const json = changes.reduce(apply, start());
        const cleaned = { ...json, links: json.links!.map(item => new Link(JSON.parse(JSON.stringify(item))).toJson()) };
        expect(drawings(cleaned)).toEqual(drawings(json));
    }), options);
});

it('correcting how the links enter their ports leaves valid links, that need no more corrections', () => {
    return fc.assert(fc.property(fc.array(fc.oneof(...moves, ...shapes, ...branches, ...ends), { minLength: 1, maxLength: 8 }), changes => {
        const json = changes.reduce(apply, start());
        const corrected: JsonData = { ...json, links: json.links!.map(item => correctPortEntries(json, item) ?? item) };
        expect(linkProblems(corrected)).toEqual([]);
        expect(connections(corrected)).toEqual(connections(json));
        expect(corrected.links!.map(item => correctPortEntries(corrected, item))).toEqual(corrected.links!.map(() => undefined));
    }), options);
});
