// The name of a link, and the place where it is, after the changes of the link
import { describe, expect, it } from 'vitest';
import { JsonData } from '../../shared/JsonTypes';
import {
    deleteLinkFromSegmentFromJson, moveBlockInJson, moveSourceNode, moveTargetNode, rotateLink, updatePortAttachment
} from '../../shared/JsonManager';
import { Link, LinkNamePosition } from '../../shared/Link';
import { getNamePoint, getNamePositions, getNearestNamePosition } from '../../shared/LinkNames';
import { findInsertion, splitLink } from '../../shared/LinkSuggestions';
import { ElementFactory, createSubsystemFromElements } from '../../shared/SubsystemCreation';
import { at, block, diagram, from, h, link, subsystem, to, v } from '../support/diagram';
import { linkProblems } from '../support/geometry';

const linkOf = (json: JsonData, id = 'L') => json.links!.find(candidate => candidate.id === id)!;
const drop = (json: JsonData) => updatePortAttachment(json, []);
const middle = (segmentId: string, side: LinkNamePosition['side'] = 'before'): LinkNamePosition => ({ place: 'middle', segmentId, side });

function named(json: JsonData, id: string, name: string, namePosition?: LinkNamePosition): JsonData {
    return { ...json, links: json.links!.map(item => item.id === id ? { ...item, name, namePosition } : item) };
}

/** A at 100,100 and B at 400,200, so the ports are 160,130 and 400,230 */
const twoBlocks = () => diagram([block('A', 100, 100), block('B', 400, 200)], [
    link('L', from('A'), h(130, v(280, h(230, to('B'))))),
]);
const branched = () => diagram([block('A', 100, 100), block('B', 500, 100), block('C', 500, 300)], [
    link('L', from('A'), h(130, h(130, to('B')), v(300, h(330, to('C'))))),
]);

describe('the places of a name', () => {
    it('are at both sides of the middle of each segment, and of the source and the targets', () => {
        const model = new Link(linkOf(twoBlocks()));
        expect(getNamePositions(model).map(position => {
            const { x, y, alignX, alignY } = getNamePoint(model, position)!;
            return `${position.place} ${position.side}: ${x},${y} (${alignX}, ${alignY})`;
        })).toEqual([
            'source before: 168,124 (0, 1)', 'source after: 168,136 (0, 0)',
            'middle before: 220,124 (0.5, 1)', 'middle after: 220,136 (0.5, 0)',
            'middle before: 274,180 (1, 0.5)', 'middle after: 286,180 (0, 0.5)',
            'middle before: 340,224 (0.5, 1)', 'middle after: 340,236 (0.5, 0)',
            'target before: 392,224 (1, 1)', 'target after: 392,236 (1, 0)',
        ]);
        expect(getNearestNamePosition(model, { x: 290, y: 175 })).toEqual(middle('L_01', 'after'));
        expect(getNearestNamePosition(model, { x: 165, y: 100 })).toEqual({ place: 'source', side: 'before' });
        // Farther from a port with a label
        const gaps = { source: 30, targets: { L_02: 20 } };
        expect(getNamePoint(model, { place: 'source', side: 'before' }, gaps)).toMatchObject({ x: 198 });
        expect(getNamePoint(model, { place: 'target', segmentId: 'L_02', side: 'before' }, gaps)).toMatchObject({ x: 372 });
    });

    it('are the same in a link that goes to the left', () => {
        const model = new Link(linkOf(diagram([], [link('L', at(300, 100), h(100, at(100, 100)))])));
        expect(getNamePoint(model, { place: 'source', side: 'before' })).toEqual({ x: 292, y: 94, alignX: 1, alignY: 1 });
        expect(getNamePoint(model, { place: 'target', segmentId: 'L_00', side: 'after' })).toEqual({ x: 108, y: 106, alignX: 0, alignY: 0 });
    });
});

describe('the name of a link', () => {
    it('does not change with the block that is moved', () => {
        const json = drop(moveBlockInJson(named(twoBlocks(), 'L', 'speed', middle('L_01', 'after')), 'A', 100, 50, []));
        expect(linkOf(json)).toMatchObject({ name: 'speed', namePosition: middle('L_01', 'after') });
    });

    it('goes to the segment that stays when several are joined', () => {
        for (const id of ['L_00', 'L_01', 'L_02']) {
            const json = drop(moveBlockInJson(named(twoBlocks(), 'L', 'speed', middle(id, 'after')), 'B', 400, 100, []));
            expect(linkOf(json).segmentNode.children).toEqual([]);
            expect(linkOf(json)).toMatchObject({ name: 'speed', namePosition: middle(linkOf(json).segmentNode.id, 'after') });
        }
        const target = named(twoBlocks(), 'L', 'speed', { place: 'target', segmentId: 'L_02', side: 'before' });
        const json = drop(moveBlockInJson(target, 'B', 400, 100, []));
        expect(linkOf(json).namePosition).toEqual({ place: 'target', segmentId: linkOf(json).segmentNode.id, side: 'before' });
    });

    it('stays in the link if its branch is deleted', () => {
        const { targetNodes } = linkOf(branched());
        const segmentId = Object.keys(targetNodes).find(id => targetNodes[id].targetId === 'C')!;
        for (const position of [middle(segmentId), { place: 'target' as const, segmentId, side: 'after' as const }]) {
            const json = deleteLinkFromSegmentFromJson(named(branched(), 'L', 'speed', position), 'L', segmentId);
            expect(linkOf(json)).toMatchObject({ name: 'speed', namePosition: { place: 'middle' } });
            const model = new Link(linkOf(json));
            expect(getNamePoint(model, model.namePosition!)).toBeDefined();
        }
    });

    it('rotates with the link', () => {
        const all = ['LSourceNode', 'L_00TargetNode', 'L_01TargetNode', 'L_02TargetNode'];
        const free = () => diagram([], [link('L', at(100, 100), h(100, v(200, h(150, at(300, 150)))))]);
        for (const [segmentId, sides] of [['L_00', ['after', 'after', 'before', 'before']], ['L_01', ['before', 'after', 'after', 'before']]] as const) {
            let json = named(free(), 'L', 'speed', middle(segmentId));
            const found = sides.map(() => {
                json = rotateLink(json, 'L', 'clockwise', 200, 125, all);
                return linkOf(json).namePosition!.side;
            });
            expect(found).toEqual(sides);
            for (let i = 0; i < 4; i++) { json = rotateLink(json, 'L', i < 2 ? 'counterClockwise' : 'clockwise', 200, 125, all); }
            expect(linkOf(json).namePosition).toEqual(middle(segmentId));
        }
    });

    it('is the one of the receiving link when two are joined, or the only one', () => {
        const halves = () => diagram([block('A', 100, 100), block('B', 600, 200)], [
            link('L1', from('A'), h(130, at(300, 130))), link('L2', at(350, 230), h(230, to('B'))),
        ]);
        const joins = [
            (json: JsonData) => drop(moveTargetNode(json, 'L1', 'L1_00', 350, 230, [], false, false)),
            (json: JsonData) => drop(moveSourceNode(json, 'L2', 300, 130, [], false, false)),
        ];
        for (const join of joins) {
            for (const [first, second, expected] of [['a', '', 'a'], ['', 'b', 'b'], ['a', 'b', 'a']]) {
                const json = join(named(named(halves(), 'L1', first), 'L2', second));
                expect(json.links!.map(({ name }) => name)).toEqual([expected]);
                expect(linkProblems(json)).toEqual([]);
                const model = new Link(json.links![0]);
                expect(getNamePoint(model, model.namePosition!)).toBeDefined();
            }
        }
    });

    it('stays before a block that is inserted', () => {
        const start = named(diagram([block('A', 0, 100), block('B', 500, 100), block('N', 200, 100)], [link('L', from('A'), h(130, to('B')))]),
            'L', 'speed', { place: 'target', segmentId: 'L_00', side: 'after' });
        const [before, after] = splitLink(start, 'N', findInsertion(start, 'N')!)!;
        expect(before).toMatchObject({ name: 'speed', namePosition: middle('L_00') });
        expect(after.name).toBeUndefined();
    });

    it('is also in a new subsystem, and names its port', () => {
        const factory: ElementFactory = {
            createSubsystem: () => subsystem('S', 0, 0, { inputs: 0, outputs: 0 }),
            createBlock: type => ({
                ...block(type, 0, 0, { inputs: type === 'output_port' ? 1 : 0, outputs: type === 'input_port' ? 1 : 0 }),
                blockType: type, blockLibrary: 'subsystems_library', properties: { PortIndex: { type: 'int', value: 0 }, Tag: { type: 'string', value: '' } },
            }),
        };
        for (const id of ['A', 'B']) {
            const { json } = createSubsystemFromElements(named(twoBlocks(), 'L', 'speed'), [id], [], factory)!;
            const inner = json.subsystems![0].jsonData;
            expect([...json.links!, ...inner.links!].map(({ name }) => name)).toEqual(['speed', 'speed']);
            expect(inner.blocks!.find(({ blockType }) => blockType.endsWith('port'))!.label).toBe('speed');
        }
    });

    it('is not in the links that never had one', () => {
        expect(Object.keys(new Link(linkOf(twoBlocks())).toJson())).not.toContain('name');
    });
});
