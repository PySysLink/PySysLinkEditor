import { describe, expect, it } from 'vitest';
import { JsonData, Rotation } from '../../shared/JsonTypes';
import {
    createNewChildLinkFromNode, createNewChildLinkFromSegment, deleteBlockFromJson, deleteLinkFromSegmentFromJson, moveBlockInJson, moveLinkDelta,
    moveLinkNode, moveLinkSegment, moveSourceNode, moveSubsystemInJson, moveTargetNode, resizeBlock, rotateBlock, rotateLink, updatePortAttachment
} from '../../shared/JsonManager';
import { Link, normalizeJunctions } from '../../shared/Link';
import { at, block, diagram, from, h, link, subsystem, to, v } from '../support/diagram';
import { allSegments, connections, drawing, drawings, linkProblems } from '../support/geometry';

const linkOf = (json: JsonData, id = 'L') => json.links!.find(candidate => candidate.id === id)!;
const drop = (json: JsonData, selected: string[] = []) => updatePortAttachment(json, selected);

/** A at 100,100 and B at 400,200, so the ports are 160,130 and 400,230 */
const twoBlocks = () => diagram([block('A', 100, 100), block('B', 400, 200)], [
    link('L', from('A'), h(130, v(280, h(230, to('B'))))),
]);

/** A goes to B, above, and to C, below, from the same vertical position. The branches always start between two segments of the same line. */
const branched = () => diagram([block('A', 100, 200), block('B', 500, 100), block('C', 500, 300)], [
    link('L', from('A'), h(230, h(230, v(300, h(130, to('B')))), v(300, h(330, to('C'))))),
]);

/** The branch to C starts at x=250, before the one that goes to B */
const branchInSegment = () => diagram([block('A', 100, 200), block('B', 500, 100), block('C', 500, 300)], [
    link('L', from('A'), h(230, h(230, v(400, h(130, to('B')))), v(250, h(330, to('C'))))),
]);

describe('moving blocks', () => {
    it('moves the end of the link with the block', () => {
        const json = moveBlockInJson(twoBlocks(), 'A', 100, 50, []);
        expect(linkProblems(json)).toEqual([]);
        expect(drawing(linkOf(json))).toEqual(['x=280 from 80 to 230', 'y=230 from 280 to 400', 'y=80 from 160 to 280']);
    });

    it.each([[0, 100], [100, 0], [0, 0]])('also for a block that was at %i,%i', (x, y) => {
        const start = diagram([block('A', x, y), block('B', 400, 200)], [link('L', from('A'), h(y + 30, v(280, h(230, to('B')))))]);
        expect(linkProblems(moveBlockInJson(start, 'A', 50, 60, []))).toEqual([]);
    });

    it('also for a subsystem at 0,0', () => {
        const start = diagram([block('B', 400, 200)], [link('L', from('S'), h(30, v(280, h(230, to('B')))))], [subsystem('S', 0, 0)]);
        expect(linkProblems(moveSubsystemInJson(start, 'S', 50, 60, []))).toEqual([]);
    });

    it('a straight link gets the segments that it needs', () => {
        const start = () => diagram([block('A', 100, 100), block('B', 400, 100)], [link('L', from('A'), h(130, to('B')))]);
        for (const [id, x] of [['A', 100], ['B', 400]] as const) {
            const json = drop(moveBlockInJson(start(), id, x, 180, []));
            expect(linkProblems(json), `moving ${id}`).toEqual([]);
            expect(connections(json)).toEqual(['A:0 > B:0']);
        }
    });

    it('the segments that are not needed disappear when the blocks are aligned again', () => {
        const json = drop(moveBlockInJson(twoBlocks(), 'B', 400, 100, []));
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0']);
        expect(drawing(linkOf(json))).toEqual(['y=130 from 160 to 400']);
    });

    it('keeps all the branches', () => {
        for (const start of [branched, branchInSegment]) {
            for (const id of ['A', 'B', 'C']) {
                const { x, y } = start().blocks!.find(candidate => candidate.id === id)!;
                const json = drop(moveBlockInJson(start(), id, x + 40, y + 70, []));
                expect(linkProblems(json), `moving ${id}`).toEqual([]);
                expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > C:0']);
            }
        }
    });

    it('a block aligned with its source while it is dragged does not lose the connection', () => {
        // Like the mouse does: many movements without removing segments, and the drop
        let json = twoBlocks();
        for (let y = 190; y >= 100; y -= 10) {
            json = moveBlockInJson(json, 'B', 400, y, ['B'], false);
        }
        json = drop(json, ['B']);
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0']);
    });
});

describe('moving segments', () => {
    it('moves a middle one, with its neighbours', () => {
        const json = drop(moveLinkSegment(twoBlocks(), 'L', 'L_01', 340, 0, []));
        expect(linkProblems(json)).toEqual([]);
        expect(drawing(linkOf(json))).toEqual(['x=340 from 130 to 230', 'y=130 from 160 to 340', 'y=230 from 340 to 400']);
    });

    it('the first and the last ones stay connected to their ports', () => {
        for (const [id, y] of [['L_00', 60], ['L_02', 300]] as const) {
            const json = drop(moveLinkSegment(twoBlocks(), 'L', id, 0, y, []));
            expect(linkProblems(json), `moving ${id}`).toEqual([]);
            expect(connections(json)).toEqual(['A:0 > B:0']);
        }
    });

    it('the only segment of a link stays connected at both sides', () => {
        const start = diagram([block('A', 100, 100), block('B', 400, 100)], [link('L', from('A'), h(130, to('B')))]);
        const json = drop(moveLinkSegment(start, 'L', 'L_00', 0, 200, []));
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0']);
    });

    it('any segment of a link with branches', () => {
        for (const start of [branched, branchInSegment]) {
            for (const { id, xOrY } of allSegments(linkOf(start()))) {
                const json = drop(moveLinkSegment(start(), 'L', id, xOrY + 30, xOrY + 30, []));
                expect(linkProblems(json), `moving ${id}`).toEqual([]);
                expect(connections(json), `moving ${id}`).toEqual(['A:0 > B:0', 'A:0 > C:0']);
            }
        }
    });

    it('moving a corner moves both sides', () => {
        const json = drop(moveLinkNode(twoBlocks(), 'L', 'L_01', 'L_02', 330, 260, []));
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0']);
        expect(drawing(linkOf(json))).toContain('x=330 from 130 to 260');
    });
});

describe('connecting and disconnecting', () => {
    const loose = () => diagram([block('A', 100, 100), block('B', 400, 200)], [
        link('L', at(200, 50), h(50, v(280, h(100, at(350, 100))))),
    ]);

    it('a target near an input port is connected to it', () => {
        const json = drop(moveTargetNode(loose(), 'L', 'L_02', 394, 226, [], false, false));
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['free > B:0']);
    });

    it('a source near an output port is connected to it', () => {
        const json = drop(moveSourceNode(loose(), 'L', 165, 126, [], false, false));
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > free']);
    });

    it('an end moved away from its port is disconnected', () => {
        const withoutTarget = drop(moveTargetNode(twoBlocks(), 'L', 'L_02', 360, 300, [], false, false));
        expect(connections(withoutTarget)).toEqual(['A:0 > free']);
        expect(linkProblems(withoutTarget)).toEqual([]);
        const withoutSource = drop(moveSourceNode(twoBlocks(), 'L', 200, 60, [], false, false));
        expect(connections(withoutSource)).toEqual(['free > B:0']);
        expect(linkProblems(withoutSource)).toEqual([]);
    });

    it('a target is not connected to an output port, nor a source to an input port', () => {
        expect(connections(drop(moveTargetNode(loose(), 'L', 'L_02', 160, 130, [], false, false)))).toEqual(['free > free']);
        expect(connections(drop(moveSourceNode(loose(), 'L', 400, 230, [], false, false)))).toEqual(['free > free']);
    });

    it('a block next to another one, with an output port at its input port, keeps its link', () => {
        const start = diagram([block('A', 100, 100), block('C', 440, 300), block('B', 500, 100)], [link('L', from('A'), h(130, to('B')))]);
        const json = updatePortAttachment(moveBlockInJson(start, 'C', 440, 100, ['C'], false), ['C']);
        expect(connections(json)).toEqual(['A:0 > B:0']);
    });

    it('is connected also when the last segment is removed, because the port is aligned with the previous one', () => {
        const start = diagram([block('B', 400, 200)], [link('L', at(200, 230), h(230, v(390, at(390, 300))))]);
        const json = drop(moveTargetNode(start, 'L', 'L_01', 396, 232, [], false, false));
        expect(connections(json)).toEqual(['free > B:0']);
        expect(linkProblems(json)).toEqual([]);
    });

    it('a link of only one segment is connected at a port of another height', () => {
        // The mouse does this when it drags a new link from an output port
        const start = diagram([block('A', 100, 100), block('B', 400, 200)], [link('L', from('A'), h(130, at(160, 130)))]);
        const json = drop(moveTargetNode(start, 'L', 'L_00', 398, 228, [], false, false));
        expect(connections(json)).toEqual(['A:0 > B:0']);
        expect(linkProblems(json)).toEqual([]);
    });

    it('also without a block in the other end', () => {
        const start = diagram([], [link('L', at(100, 130), h(130, at(160, 130)))]);
        const json = drop(moveTargetNode(start, 'L', 'L_00', 300, 220, [], false, false));
        expect(linkProblems(json)).toEqual([]);
    });

    it('a link of only one segment can end in any free point', () => {
        const start = diagram([block('A', 100, 100)], [link('L', from('A'), h(130, at(160, 130)))]);
        const json = drop(moveTargetNode(start, 'L', 'L_00', 300, 220, [], false, false));
        expect(connections(json)).toEqual(['A:0 > free']);
        expect(linkProblems(json)).toEqual([]);
    });
});

describe('joining links', () => {
    /** L1 has a free target at 300,130, and L2 a free source at 350,230 */
    const halves = () => diagram([block('A', 100, 100), block('B', 600, 200)], [
        link('L1', from('A'), h(130, at(300, 130))),
        link('L2', at(350, 230), h(230, to('B'))),
    ]);

    it('a free target moved to a free source joins both links', () => {
        const json = drop(moveTargetNode(halves(), 'L1', 'L1_00', 350, 230, [], false, false));
        expect(connections(json)).toEqual(['A:0 > B:0']);
        expect(json.links).toHaveLength(1);
        expect(linkProblems(json)).toEqual([]);
    });

    it('a free source moved to a free target joins both links', () => {
        const json = drop(moveSourceNode(halves(), 'L2', 300, 130, [], false, false));
        expect(connections(json)).toEqual(['A:0 > B:0']);
        expect(json.links).toHaveLength(1);
        expect(linkProblems(json)).toEqual([]);
    });

    it('joining keeps all the branches of the second link', () => {
        const start = diagram([block('A', 100, 100), block('B', 600, 100), block('C', 600, 300)], [
            link('L1', from('A'), h(130, at(300, 130))),
            link('L2', at(350, 230), h(230, h(230, v(500, h(130, to('B')))), v(500, h(330, to('C'))))),
        ]);
        const json = drop(moveSourceNode(start, 'L2', 300, 130, [], false, false));
        expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > C:0']);
        expect(linkProblems(json)).toEqual([]);
    });

    describe('a free source moved to a segment of another link makes a branch', () => {
        const receiving = () => diagram([block('A', 100, 100), block('B', 600, 300), block('C', 600, 500)], [
            link('L', from('A'), h(130, v(300, h(330, to('B'))))),
            link('N', at(400, 530), h(530, to('C'))),
        ]);
        it.each([
            ['the first one, horizontal', 230, 130],
            ['a vertical one', 300, 200],
            ['the last one', 450, 330],
        ])('%s', (_, x, y) => {
            const json = drop(moveSourceNode(receiving(), 'N', x, y, [], false, false));
            expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > C:0']);
            expect(linkProblems(json)).toEqual([]);
            // The line of the first link is still there
            expect(drawing(linkOf(json))).toEqual(expect.arrayContaining(['x=300 from 130 to 330', expect.stringMatching(/^y=130 from 160 to/)]));
        });
    });
});

describe('branches', () => {
    it.each(['L_00', 'L_01', 'L_02'])('starts one in the segment %s', segmentId => {
        const [x, y] = { L_00: [200, 130], L_01: [280, 180], L_02: [340, 230] }[segmentId]!;
        const [json, ids] = createNewChildLinkFromSegment(twoBlocks(), 'L', segmentId, x, y);
        expect(ids).toHaveLength(2);
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > free']);
    });

    it('starts one in a corner', () => {
        const [json] = createNewChildLinkFromNode(twoBlocks(), 'L', 'L_00', 'L_01');
        expect(linkProblems(json)).toEqual([]);
        expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > free']);
    });

    it('deletes only the branch of the segment', () => {
        for (const start of [branched, branchInSegment]) {
            for (const [target, other] of [['B', 'C'], ['C', 'B']]) {
                const [segmentId] = Object.entries(linkOf(start()).targetNodes).find(([, info]) => info.targetId === target)!;
                const json = deleteLinkFromSegmentFromJson(start(), 'L', segmentId);
                expect(connections(json)).toEqual([`A:0 > ${other}:0`]);
                expect(linkProblems(json)).toEqual([]);
            }
        }
    });

    it('without branches it deletes the link', () => {
        expect(deleteLinkFromSegmentFromJson(twoBlocks(), 'L', 'L_01').links).toEqual([]);
    });
});

describe('deleting blocks', () => {
    it('keeps the links, with a free end', () => {
        const json = deleteBlockFromJson(branched(), 'B');
        expect(connections(json)).toEqual(['A:0 > C:0', 'A:0 > free']);
        expect(linkProblems(json)).toEqual([]);
        expect(connections(deleteBlockFromJson(twoBlocks(), 'A'))).toEqual(['free > B:0']);
    });
});

describe('resizing and rotating one block', () => {
    it('the links follow the ports', () => {
        const resized = resizeBlock(twoBlocks(), 'A', 100, 120);
        expect(linkProblems(resized)).toEqual([]);
        expect(connections(resized)).toEqual(['A:0 > B:0']);
        for (const id of ['A', 'B']) {
            for (const rotation of [90, 180, 270] as Rotation[]) {
                const json = drop(rotateBlock(twoBlocks(), id, rotation));
                expect(linkProblems(json), `${id} at ${rotation}`).toEqual([]);
                expect(connections(json)).toEqual(['A:0 > B:0']);
            }
        }
    });
});

describe('rotating links', () => {
    const everything = ['LSourceNode', 'L_00TargetNode', 'L_01TargetNode', 'L_02TargetNode'];
    const free = () => diagram([], [link('L', at(100, 100), h(100, v(200, h(150, at(300, 150)))))]);

    it('clockwise is the same direction as for the blocks', () => {
        const json = rotateLink(free(), 'L', 'clockwise', 0, 0, everything);
        // A block that rotates 90 degrees has its left side up
        expect(linkOf(json)).toMatchObject({ sourceX: -100, sourceY: 100 });
        expect(drawing(linkOf(json))).toEqual(['x=-100 from 100 to 200', 'x=-150 from 200 to 300', 'y=200 from -150 to -100']);
    });

    it.each(['clockwise', 'counterClockwise'])('four times %s leaves the link as it was', direction => {
        let json = free();
        for (let i = 0; i < 4; i++) {
            json = rotateLink(json, 'L', direction, 215, 130, everything);
            expect(linkProblems(json)).toEqual([]);
        }
        expect(drawings(json)).toEqual(drawings(free()));
    });

    it('one direction undoes the other', () => {
        const json = rotateLink(rotateLink(free(), 'L', 'clockwise', 50, 70, everything), 'L', 'counterClockwise', 50, 70, everything);
        expect(drawings(json)).toEqual(drawings(free()));
    });
});

describe('entering an input port', () => {
    // The input port is always at 400,230. The link arrives from each one of the four sides.
    const inputDirection = { 0: 'right', 90: 'down', 180: 'left', 270: 'up' } as Record<Rotation, string>;
    const origin: Record<Rotation, [number, number]> = { 0: [400, 200], 90: [370, 230], 180: [340, 200], 270: [370, 170] };

    const arrive = (rotation: Rotation, sideways: boolean) => {
        const [x, y] = origin[rotation];
        const horizontal = (rotation % 180 === 0) !== sideways;
        // Two segments that end near the port, in the free side of the block
        const [endX, endY] = [394, 226];
        const root = horizontal ? v(200, h(endY, at(endX, endY))) : h(100, v(endX, at(endX, endY)));
        const start = horizontal ? at(200, 100) : at(200, 100);
        return drop(diagram([block('B', x, y, { rotation })], [link('L', start, root)]));
    };

    it.each([0, 90, 180, 270] as Rotation[])('sideways, with the block at %i degrees, it adds a straight segment', rotation => {
        const json = arrive(rotation, true);
        expect(connections(json)).toEqual(['free > B:0']);
        expect(linkProblems(json)).toEqual([]);
        const model = new Link(linkOf(json));
        const [segmentId] = Object.keys(model.targetNodes);
        const { before, after } = model.getLimitsOfSegment(segmentId)!;
        const direction = before.x < after.x ? 'right' : before.x > after.x ? 'left' : before.y < after.y ? 'down' : 'up';
        expect(direction).toBe(inputDirection[rotation]);
    });

    it('straight, it does not add anything', () => {
        expect(allSegments(linkOf(arrive(0, false)))).toHaveLength(2);
        expect(allSegments(linkOf(arrive(90, false)))).toHaveLength(2);
    });

    it('also for a branch, without changing the other one', () => {
        const start = diagram([block('A', 100, 100), block('B', 600, 100), block('C', 400, 300)], [
            link('L', from('A'), h(130, h(130, to('B')), v(394, at(394, 326)))),
        ]);
        const json = drop(start);
        expect(connections(json)).toEqual(['A:0 > B:0', 'A:0 > C:0']);
        expect(linkProblems(json)).toEqual([]);
        expect(drawing(linkOf(json))).toEqual(['x=380 from 130 to 330', 'y=130 from 160 to 600', 'y=330 from 380 to 400']);
    });

    it('also for a link with only one vertical segment', () => {
        const start = diagram([block('B', 400, 200)], [link('L', at(396, 50), v(396, at(396, 226)))]);
        const json = drop(start);
        expect(connections(json)).toEqual(['free > B:0']);
        expect(linkProblems(json)).toEqual([]);
        expect(linkOf(json)).toMatchObject({ sourceX: 396, sourceY: 50 });
    });

    it('also when it was already connected, after moving something', () => {
        const json = drop(diagram([block('B', 400, 200), block('A', 100, 0)], [link('L', from('A'), h(30, v(400, to('B'))))]));
        expect(drawings(json).L).toEqual(['x=380 from 30 to 230', 'y=230 from 380 to 400', 'y=30 from 160 to 380']);
        expect(drawings(drop(json))).toEqual(drawings(json));
    });
});

// The known failures are in the report. When one is fixed its test fails, and `.fails` has to be removed.
it.fails('K1: the changes return a new diagram, without modifying the one that they receive', () => {
    const changes: ((json: JsonData) => unknown)[] = [
        json => moveBlockInJson(json, 'A', 100, 50, []),
        json => moveLinkSegment(json, 'L', 'L_02', 0, 300, []),
        json => moveTargetNode(json, 'L', 'L_02', 300, 300, []),
        json => deleteBlockFromJson(json, 'A'),
        json => rotateLink(json, 'L', 'clockwise', 0, 0, ['LSourceNode', 'L_02TargetNode']),
    ];
    const modified = changes.map(change => {
        const json = twoBlocks();
        change(json);
        return JSON.stringify(json) !== JSON.stringify(twoBlocks());
    });
    expect(modified).toEqual(changes.map(() => false));
});

describe('moving a complete link', () => {
    it('keeps its shape', () => {
        const start = diagram([], [link('L', at(100, 100), h(100, v(200, h(150, at(300, 150)))))]);
        const json = moveLinkDelta(start, 'L', 30, -20);
        expect(linkProblems(json)).toEqual([]);
        expect(drawing(linkOf(json))).toEqual(['x=230 from 80 to 130', 'y=130 from 230 to 330', 'y=80 from 130 to 230']);
    });
});

it('in a junction with two perpendicular branches, moving one does not detach the other', () => {
    // The editor makes a segment for the junction, but some diagrams written by hand have both branches in the same one
    const start = diagram([], [
        link('L', at(100, 200), h(200, v(300, h(100, at(500, 100))), v(300, h(300, at(500, 300))))),
    ]);
    const normalized = { ...start, links: start.links!.map(normalizeJunctions) };
    expect(drawings(normalized)).toEqual(drawings(start));
    expect(normalizeJunctions(linkOf(start))).toEqual(linkOf(normalized));
    expect(normalizeJunctions(linkOf(normalized))).toEqual(linkOf(normalized));
    const json = moveLinkSegment(normalized, 'L', 'L_01', 400, 0, []);
    expect(linkProblems(json)).toEqual([]);
    expect(connections(json)).toEqual(['free > free', 'free > free']);
});

it('a block dropped exactly on another one can take its link', () => {
    const start = diagram([block('A', 100, 100), block('B', 400, 300), block('C', 400, 100)], [link('L', from('A'), h(130, to('C')))]);
    const json = updatePortAttachment(moveBlockInJson(start, 'B', 400, 100, ['B'], false), ['B']);
    expect(linkProblems(json)).toEqual([]);
    expect(connections(json)).toHaveLength(1);
});
