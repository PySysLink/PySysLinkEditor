// The links that the editor corrects or offers to create, showing them before
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { JsonData, Rotation } from '../../shared/JsonTypes';
import { correctPortEntries, getElementBounds, moveBlockInJson, moveTargetNode, updatePortAttachment } from '../../shared/JsonManager';
import { Link, normalizeJunctions } from '../../shared/Link';
import { createLinkBetween, findFacingPorts, findInsertion, splitLink } from '../../shared/LinkSuggestions';
import { at, block, diagram, from, h, link, note, subsystem, to, v } from '../support/diagram';
import { connections, drawings, linkProblems } from '../support/geometry';

const correct = (json: JsonData): JsonData => ({ ...json, links: json.links!.map(item => correctPortEntries(json, item) ?? item) });

/** The lines of all the links that go through the inside of a block */
function crossings(json: JsonData, blockId: string): string[] {
    const { minX, maxX, minY, maxY } = getElementBounds(json.blocks!.find(item => item.id === blockId)!);
    return Object.values(drawings(json)).flat().filter(line => {
        const [, axis, position, start, end] = line.match(/^([xy])=(\S+) from (\S+) to (\S+)$/)!;
        const [at, a, b] = [Number(position), Math.min(Number(start), Number(end)), Math.max(Number(start), Number(end))];
        return axis === 'x' ? at > minX && at < maxX && b > minY && a < maxY : at > minY && at < maxY && b > minX && a < maxX;
    });
}

describe('a link that comes from the back of its block', () => {
    const cases: [string, JsonData][] = [
        ['after a corner', diagram([block('A', 300, 100), block('B', 150, 220)], [link('L', from('A'), h(130, v(400, h(250, to('B')))))])],
        ['from below', diagram([block('A', 300, 400), block('B', 150, 220)], [link('L', from('A'), h(430, v(400, h(250, to('B')))))])],
        ['straight from its source', diagram([block('A', 300, 100), block('B', 100, 100)], [link('L', from('A'), h(130, to('B')))])],
        ['straight from a source that faces it', diagram([block('A', 300, 100, { rotation: 180 }), block('B', 100, 100)], [link('L', from('A'), h(130, to('B')))])],
        ['straight from a free source', diagram([block('B', 100, 100)], [link('L', at(300, 130), h(130, to('B')))])],
        ['in the same line as a branch', diagram([block('A', 400, 100, { rotation: 180 }), block('B', 100, 100), block('C', 200, 300)], [link('L', from('A'), h(130, h(130, to('B')), v(180, h(330, to('C')))))])],
        ['in a branch', diagram([block('A', 100, 400), block('B', 100, 100), block('C', 600, 100)], [link('L', from('A'), h(430, v(400, v(400, h(130, h(130, to('C')))), h(130, to('B')))))])],
        ['exactly at the port', diagram([block('A', 300, 100), block('B', 150, 220)], [link('L', from('A'), h(130, v(400, h(330, v(150, h(250, to('B')))))))])],
    ];

    it.each(cases)('%s, goes around it', (_, json) => {
        const corrected = correct(json);
        expect(linkProblems(corrected)).toEqual([]);
        expect(connections(corrected)).toEqual(connections(json));
        expect(crossings(corrected, 'B')).toEqual([]);
        expect(drawings(corrected)).not.toEqual(drawings(json));
        expect(corrected.links!.map(item => correctPortEntries(corrected, item))).toEqual([undefined]);
    });

    it('goes by the shortest side', () => {
        expect(drawings(correct(cases[0][1])).L).toContain('y=190 from 130 to 400');
        expect(drawings(correct(cases[1][1])).L).toContain('y=310 from 130 to 400');
    });

    it.each([0, 90, 180, 270] as Rotation[])('also with the block at %i degrees', rotation => {
        const [x, y] = { 0: [-200, 0], 90: [0, -200], 180: [200, 0], 270: [0, 200] }[rotation];
        const start = { x: 230 - x, y: 230 - y };
        const json = diagram([block('B', 200, 200, { rotation })], [link('L', at(start.x, start.y), x ? h(230, to('B')) : v(230, to('B')))]);
        const corrected = correct(json);
        expect(crossings(json, 'B')).toHaveLength(1);
        expect(crossings(corrected, 'B')).toEqual([]);
        expect(linkProblems(corrected)).toEqual([]);
    });

    it('is not changed by moving other elements', () => {
        const json = cases[0][1];
        expect(drawings(updatePortAttachment(json, []))).toEqual(drawings(json));
    });
});

it('a link that arrives sideways is not corrected while its block is selected', () => {
    const json = diagram([block('A', 100, 100), block('B', 400, 200, { rotation: 90 })], [link('L', from('A'), h(130, v(280, h(200, to('B')))))]);
    expect(drawings(updatePortAttachment(json, ['B']))).toEqual(drawings(json));
    expect(drawings(updatePortAttachment(json, ['A']))).toEqual(drawings(json));
    expect(drawings(updatePortAttachment(json, [])).L).toContain('x=430 from 180 to 200');
});

it('a branch that ends some pixels away from its line can not be corrected', () => {
    const json = diagram([block('A', 100, 105), block('B', 400, 110), block('C', 600, 300)], [link('L', from('A'), h(135, v(400, v(400, to('B')), h(135, v(500, h(330, to('C')))))))]);
    expect(linkProblems(json)).toEqual([]);
    expect(correctPortEntries(json, json.links![0])).toBeUndefined();
});

it('an end is disconnected in the same drop that joins its link to another one', () => {
    const json = diagram([block('A', 100, 100), block('B', 600, 100), block('C', 600, 300)], [
        link('L', from('A'), h(130, to('B'))), link('M', at(300, 135), v(300, h(330, to('C')))),
    ]);
    const [segmentId] = Object.keys(json.links![1].targetNodes);
    const moved = moveTargetNode(json, 'M', segmentId, 500, 400, [`${segmentId}TargetNode`], false, false);
    const dropped = updatePortAttachment(moved, [`${segmentId}TargetNode`]);
    expect(linkProblems(dropped)).toEqual([]);
    expect(connections(dropped)).toEqual(['A:0 > B:0', 'A:0 > free']);
});

describe('an input port with a link', () => {
    const occupied = () => diagram([block('A', 100, 100), block('B', 400, 100), block('C', 100, 300)], [
        link('L', from('A'), h(130, to('B'))), link('M', from('C'), h(330, v(300, h(134, at(396, 134))))),
    ]);

    it('does not take another one', () => {
        expect(connections(updatePortAttachment(occupied(), ['M_02TargetNode']))).toEqual(['A:0 > B:0', 'C:0 > free']);
    });

    it('takes it when it is free', () => {
        const json = occupied();
        expect(connections(updatePortAttachment({ ...json, links: json.links!.slice(1) }, []))).toEqual(['C:0 > B:0']);
    });

    it('keeps the two links of a diagram that already had them', () => {
        const json = diagram([block('A', 100, 100), block('B', 400, 100), block('C', 100, 300)], [
            link('L', from('A'), h(130, to('B'))), link('M', from('C'), h(330, v(300, h(130, to('B'))))),
        ]);
        expect(connections(updatePortAttachment(json, ['A']))).toEqual(connections(json));
    });
});

describe('a block over a link', () => {
    const over = (x: number, y: number, rotation: Rotation = 0) => diagram(
        [block('A', 0, 100), block('B', 500, 100), block('C', 500, 300), block('N', x, y, { rotation })],
        [link('L', from('A'), h(130, h(130, to('B')), v(300, h(330, to('C')))))],
    );
    const insert = (json: JsonData, id = 'N') => {
        const insertion = findInsertion(json, id)!;
        const { x, y } = json.blocks!.find(item => item.id === id)!;
        const moved = moveBlockInJson(json, id, x + insertion.deltaX, y + insertion.deltaY, [id]);
        const parts = splitLink(moved, id, insertion)!;
        return { ...moved, links: [...parts, ...moved.links!.filter(item => item.id !== insertion.linkId)] };
    };

    it.each([
        ['the first segment', over(150, 106), ['A:0 > N:0', 'N:0 > B:0', 'N:0 > C:0'], [150, 100]],
        ['the last one', over(400, 95), ['A:0 > C:0', 'A:0 > N:0', 'N:0 > B:0'], [400, 100]],
        ['a vertical one', over(263, 200, 90), ['A:0 > B:0', 'A:0 > N:0', 'N:0 > C:0'], [270, 200]],
    ] as [string, JsonData, string[], number[]][])('of %s, is inserted', (_, json, expected, [x, y]) => {
        const result = insert(json);
        expect(linkProblems(result)).toEqual([]);
        expect(connections(result).sort()).toEqual(expected);
        expect(result.blocks!.find(item => item.id === 'N')).toMatchObject({ x, y });
        expect(connections(updatePortAttachment(result, ['N'])).sort()).toEqual(expected);
    });

    it.each([
        ['far from it', over(150, 120)],
        ['in the opposite direction', over(150, 100, 180)],
        ['across it', over(150, 100, 90)],
        ['over a junction', over(270, 100)],
        ['without place for the links', over(65, 100)],
    ])('%s, is not inserted', (_, json) => {
        expect(findInsertion(json, 'N')).toBeUndefined();
    });

    it('is not inserted with more ports, or if it already has a link', () => {
        const json = over(150, 100);
        expect(findInsertion({ ...json, blocks: json.blocks!.map(item => ({ ...item, inputPorts: 2 })) }, 'N')).toBeUndefined();
        expect(findInsertion(diagram([block('A', 0, 100), block('B', 300, 100), block('N', 150, 100)], [
            link('L', from('A'), h(130, to('B'))), link('M', from('N'), h(130, at(260, 130))),
        ]), 'N')).toBeUndefined();
    });

    it('can be a subsystem', () => {
        const json = diagram([block('A', 0, 100), block('B', 300, 100)], [link('L', from('A'), h(130, to('B')))], [subsystem('S', 150, 104)]);
        expect(findInsertion(json, 'S')).toMatchObject({ linkId: 'L', deltaX: 0, deltaY: -4 });
    });
});

describe('ports that face each other', () => {
    const facing = (json: JsonData) => findFacingPorts(json).map(({ source, target }) => `${source.blockId}:${source.port} > ${target.blockId}:${target.port}`);

    it.each([0, 90, 180, 270] as Rotation[])('at %i degrees can be linked', rotation => {
        const [x, y] = { 0: [200, 0], 90: [0, 200], 180: [-200, 0], 270: [0, -200] }[rotation];
        const json = diagram([block('A', 300, 300, { rotation }), block('B', 300 + x, 300 + y, { rotation })], []);
        expect(facing(json)).toEqual(['A:0 > B:0']);
        const linked = { ...json, links: findFacingPorts(json).map(createLinkBetween) };
        expect(connections(linked)).toEqual(['A:0 > B:0']);
        expect(linkProblems(linked)).toEqual([]);
        expect(drawings(updatePortAttachment(linked, []))).toEqual(drawings(linked));
        expect(facing(linked)).toEqual([]);
    });

    it('only with the nearest one, and with nothing between them', () => {
        expect(facing(diagram([block('A', 0, 0), block('B', 200, 0), block('C', 400, 0)], []))).toEqual(['A:0 > B:0', 'B:0 > C:0']);
        expect(facing(diagram([block('A', 0, 0), block('X', 200, 10, { inputs: 0, outputs: 0 }), block('C', 400, 0)], []))).toEqual([]);
        // The notes are behind the links
        expect(facing(diagram([block('A', 0, 0), note('N', 100, 0, 'x'), block('C', 400, 0)], []))).toEqual(['A:0 > C:0']);
    });

    it('not if they are too close, not aligned or rotated', () => {
        expect(facing(diagram([block('A', 0, 0), block('B', 90, 0)], []))).toEqual([]);
        expect(facing(diagram([block('A', 0, 0), block('B', 200, 10)], []))).toEqual([]);
        expect(facing(diagram([block('A', 0, 0), block('B', 200, 0, { rotation: 180 })], []))).toEqual([]);
    });
});

// Written by hand, with several perpendicular branches in the same segment
const EXAMPLES = path.join(__dirname, '../../../PySysLinkBaseBundle/tests/high_level');
const examples = fs.existsSync(EXAMPLES) ? fs.readdirSync(EXAMPLES).map(name => path.join(EXAMPLES, name, 'model.pslk')).filter(file => fs.existsSync(file)) : [];
it.runIf(examples.length > 0)('the junctions of the example diagrams are converted without changing the drawing', () => {
    for (const file of examples) {
        const json = JSON.parse(fs.readFileSync(file, 'utf8')) as JsonData;
        const normalized = { ...json, links: json.links!.map(normalizeJunctions) };
        expect(connections(normalized), file).toEqual(connections(json));
        expect(linkProblems(normalized), file).toEqual([]);
        for (const item of normalized.links!) {
            const check = (node: Link['segmentNode']): void => {
                expect(node.children.filter(child => child.orientation === node.orientation).length, file).toBeLessThanOrEqual(1);
                expect(node.children.filter(child => child.orientation !== node.orientation).length, file).toBeLessThanOrEqual(1);
                node.children.forEach(check);
            };
            check(item.segmentNode);
        }
    }
});
