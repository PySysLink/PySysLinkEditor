import { expect } from '@playwright/test';
import { test } from '../support/Editor';
import { block, diagram, from, h, link, to, v } from '../support/diagram';
import { connections, drawings, linkProblems } from '../support/geometry';
import { everything, twoBlocks } from './scenes';

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

const shifted = (list: { x: number, y: number, direction: string }[], dx: number, dy: number) => list.map(item => ({ ...item, x: item.x + dx, y: item.y + dy }));
const moved = (lines: Record<string, string[]>, dx: number, dy: number) => Object.fromEntries(Object.entries(lines).map(([id, list]) => [id, list.map(line => {
    const [, axis, position, start, end] = line.match(/([xy])=(\S+) from (\S+) to (\S+)/)!;
    const [across, along] = axis === 'x' ? [dx, dy] : [dy, dx];
    return `${axis}=${Number(position) + across} from ${Number(start) + along} to ${Number(end) + along}`;
}).sort()]));

test.describe('selecting', () => {
    test('a box selects everything inside', async ({ editor }) => {
        await editor.open(everything());
        await editor.selectAll({ expectAll: false });
        const selection = await editor.selection();
        expect(selection.blocks).toEqual(['A', 'B', 'C', 'D', 'R']);
        expect(selection.segments).toBe(selection.allSegments);
        expect(selection.nodes).toBe(selection.allNodes);
    });

    test('a click selects only that element, and Shift adds and removes', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.click({ x: 420, y: 215 }, ['Shift']);
        expect((await editor.selection()).blocks).toEqual(['A', 'B']);
        await editor.click({ x: 120, y: 115 }, ['Shift']);
        expect((await editor.selection()).blocks).toEqual(['B']);
        await editor.click({ x: 200, y: 300 });
        expect((await editor.selection()).blocks).toEqual([]);
    });

    test('the selection stays when the extension sends the diagram back', async ({ editor }) => {
        await editor.open(everything(), { replyDelay: 150 });
        await editor.selectAll();
        await editor.drag({ x: 120, y: 115 }, { x: 150, y: 145 });
        const selection = await editor.selection();
        expect(selection.blocks).toHaveLength(5);
        expect(selection.segments).toBe(selection.allSegments);
        expect(selection.nodes).toBe(selection.allNodes);
    });
});

test.describe('moving everything together', () => {
    for (const [dx, dy] of [[50, 0], [0, 70], [130, 90], [-60, 40]]) {
        test(`by ${dx},${dy}: the links keep their shape, their arrows and the selection`, async ({ editor }) => {
            await editor.open(everything());
            const [lines, arrows] = [drawings(await editor.json()), await editor.arrows()];
            await editor.selectAll();
            await editor.drag({ x: 120, y: 115 }, { x: 120 + dx, y: 115 + dy }, {
                beforeDrop: async () => {
                    await editor.page.waitForTimeout(50);
                    expect.soft(shifted(arrows, dx, dy), 'arrows during the drag').toEqual(await editor.arrows());
                },
            });
            await editor.screenshot(`move-all-${dx}-${dy}`);
            const json = await editor.json();
            expect(linkProblems(json)).toEqual([]);
            expect(drawings(json)).toEqual(moved(lines, dx, dy));
            expect(await editor.arrows()).toEqual(shifted(arrows, dx, dy));
            const selection = await editor.selection();
            expect([selection.blocks.length, selection.segments, selection.nodes]).toEqual([5, selection.allSegments, selection.allNodes]);
        });
    }

    test('ten times in different directions, and back to the start', async ({ editor }) => {
        await editor.open(everything());
        const start = await editor.json();
        await editor.selectAll();
        let position = { x: 120, y: 115 };
        for (const [dx, dy] of [[40, 0], [0, 40], [-40, 0], [0, -40], [50, 30], [-50, -30], [20, -20], [-20, 20], [30, 50], [-30, -50]]) {
            const next = { x: position.x + dx, y: position.y + dy };
            await editor.drag(position, next, { steps: 5 });
            position = next;
        }
        expect(drawings(await editor.json())).toEqual(drawings(start));
        expect(connections(await editor.json())).toEqual(connections(start));
        expect((await editor.selection()).blocks).toHaveLength(5);
    });

    test('with ports that are not on the grid', async ({ editor }) => {
        // The height of 50 puts the ports at multiples of 5
        await editor.open(diagram([block('A', 100, 100, { height: 50 }), block('B', 400, 205, { height: 50 })], [
            link('L', from('A'), h(125, v(280, h(230, to('B'))))),
        ]));
        const lines = drawings(await editor.json());
        await editor.selectAll();
        await editor.drag({ x: 120, y: 112 }, { x: 170, y: 152 });
        await editor.screenshot('move-all-off-grid');
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(drawings(await editor.json())).toEqual(moved(lines, 50, 40));
    });

    test('only the blocks, without their links', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.click({ x: 420, y: 215 }, ['Shift']);
        await editor.drag({ x: 120, y: 115 }, { x: 170, y: 155 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('one block and its link, but not the other block', async ({ editor }) => {
        await editor.open(twoBlocks());
        // The horizontal and vertical segments next to A, with their corner
        await editor.click({ x: 120, y: 115 });
        for (const point of [{ x: 220, y: 130 }, { x: 280, y: 180 }, { x: 280, y: 130 }]) { await editor.click(point, ['Shift']); }
        expect(await editor.selection()).toMatchObject({ blocks: ['A'], segments: 2, nodes: 1 });
        await editor.drag({ x: 120, y: 115 }, { x: 160, y: 175 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });
});

test.describe('one block', () => {
    test('its links follow it, also from 0,0', async ({ editor }) => {
        await editor.open(diagram([block('A', 0, 0), block('B', 300, 100)], [link('L', from('A'), h(30, v(180, h(130, to('B')))))]));
        await editor.drag({ x: 20, y: 15 }, { x: 60, y: 85 });
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
    });

    test('the page shows the same as the data', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 420, y: 215 }, { x: 460, y: 115 });
        const json = await editor.json();
        expect(json.blocks).toEqual((await editor.saved()).blocks);
        const { x, y } = await editor.toScreen(json.blocks![1]);
        const area = (await editor.page.locator('.block', { has: editor.page.locator('.block-label') }).nth(1).boundingBox())!;
        expect(Math.hypot(area.x - x, area.y - y)).toBeLessThan(1);
    });

    test('moves the distance of the mouse with any zoom', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 1500, 900)], []));
        await editor.drag({ x: 130, y: 115 }, { x: 330, y: 315 });
        expect((await editor.json()).blocks![0]).toMatchObject({ x: 300, y: 300 });
    });

    test('double click opens it once', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.doubleClick({ x: 130, y: 115 });
        expect(await editor.messages('doubleClickOnBlock')).toEqual([{ type: 'doubleClickOnBlock', blockId: 'A' }]);
        expect(drawings(await editor.json())).toEqual(drawings(twoBlocks()));
    });

    test('double click on the label edits it', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.page.locator('.block-label').first().dblclick();
        await editor.page.keyboard.type('Gain 2');
        await editor.press('Enter');
        expect((await editor.saved()).blocks![0].label).toBe('Gain 2');
        expect(await editor.messages('doubleClickOnBlock')).toEqual([]);
    });

    test('Delete while the label is edited does not delete the block', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 130, y: 115 });
        await editor.page.locator('.block-label').first().dblclick();
        await editor.press('Delete');
        expect((await editor.json()).blocks).toHaveLength(2);
    });
});

test.describe('copy and paste', () => {
    test('pastes blocks and links, connected between them', async ({ editor, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await editor.open(twoBlocks());
        await editor.selectAll();
        await editor.press('Control+c');
        const { x, y } = await editor.toScreen({ x: 330, y: 270 });
        await editor.page.mouse.move(x, y);
        await editor.press('Control+v');
        await editor.page.waitForTimeout(200);
        await editor.settle();
        const json = await editor.json();
        await editor.screenshot('paste');
        expect(json.blocks).toHaveLength(4);
        expect(json.links).toHaveLength(2);
        expect(linkProblems(json)).toEqual([]);
        const pasted = json.links!.find(item => item.id !== 'L')!;
        expect(['A', 'B', 'undefined']).not.toContain(pasted.sourceId);
        expect((await editor.selection()).blocks).toHaveLength(2);
    });
});

test('a link pasted without its blocks has free ends', async ({ editor, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await editor.open(twoBlocks());
    // A box around the link, that does not touch the blocks, would not have its ends
    await editor.selectAll();
    await editor.click({ x: 120, y: 115 }, ['Shift']);
    await editor.click({ x: 420, y: 215 }, ['Shift']);
    expect((await editor.selection()).blocks).toEqual([]);
    await editor.press('Control+c');
    const { x, y } = await editor.toScreen({ x: 330, y: 270 });
    await editor.page.mouse.move(x, y);
    await editor.press('Control+v');
    await editor.page.waitForTimeout(200);
    await editor.settle();
    expect(linkProblems(await editor.json())).toEqual([]);
    expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'free > free']);
});

test('a block of the palette is added where it is dropped', async ({ editor }) => {
    await editor.open(twoBlocks(), {
        libraries: [{ name: 'test', pluginType: 'python', blockTypes: [{ name: 'Gain', inputPortNumber: 1, outputPortNumber: 1, inputPortTypes: [], outputPortTypes: [], configurationValues: [], previewRenderInformation: block('Gain', 0, 0).blockRenderInformation }] }],
    });
    const item = (await editor.page.locator('.block-palette-item').boundingBox())!;
    const place = await editor.toScreen({ x: 250, y: 300 });
    await editor.page.mouse.move(item.x + 10, item.y + 10);
    await editor.page.mouse.down();
    await editor.page.mouse.move(place.x, place.y, { steps: 8 });
    await editor.page.mouse.up();
    await editor.settle();
    const added = (await editor.json()).blocks!.find(candidate => candidate.blockType === 'Gain')!;
    expect(Math.hypot(added.x - 250, added.y - 300)).toBeLessThan(1);
});
