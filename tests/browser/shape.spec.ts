import { expect } from '@playwright/test';
import { test } from '../support/Editor';
import { at, block, diagram, from, h, link, to, v } from '../support/diagram';
import { connections, drawings, linkProblems } from '../support/geometry';
import { everything, twoBlocks } from './scenes';

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

const places = (json: any) => json.blocks.map(({ id, x, y, rotation }: any) => [id, Math.round(x * 100) / 100, Math.round(y * 100) / 100, rotation]);

test.describe('rotating', () => {
    test('one block, and its links follow the ports', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        for (const rotation of [90, 180, 270, 0]) {
            await editor.rotate();
            expect((await editor.json()).blocks![0]).toMatchObject({ rotation, x: 100, y: 100 });
            expect(linkProblems(await editor.json())).toEqual([]);
            expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        }
    });

    test('a loose link rotates in the same direction as the blocks', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 400, 100)], [link('L', at(200, 180), h(180, at(360, 180)))]));
        await editor.selectAll();
        await editor.rotate();
        await editor.screenshot('rotate-loose-link');
        const json = await editor.json();
        const [a, b] = json.blocks!;
        // Clockwise: what was on the left goes up, and what was below goes to the left
        expect(a.y).toBeLessThan(b.y);
        expect(json.links![0].sourceX).toBeLessThan(a.x);
        expect(json.links![0].sourceY).toBeLessThan(Object.values(json.links![0].targetNodes)[0].y);
    });

    for (const key of ['Control+r', 'Control+Shift+r']) {
        test(`everything once with ${key}: the links rotate with the blocks`, async ({ editor }) => {
            await editor.open(everything());
            const start = await editor.json();
            const turn = key.includes('Shift') ? { right: 'up', up: 'left', left: 'down', down: 'right' } : { right: 'down', down: 'left', left: 'up', up: 'right' };
            const directions = (await editor.arrows()).map(arrow => turn[arrow.direction as keyof typeof turn]).sort();
            await editor.selectAll();
            await editor.rotate(1, key);
            await editor.screenshot(`rotate-once-${key.includes('Shift') ? 'counter' : 'clockwise'}`);
            const json = await editor.json();
            expect(linkProblems(json)).toEqual([]);
            expect(connections(json)).toEqual(connections(start));
            expect((await editor.arrows()).map(arrow => arrow.direction).sort()).toEqual(directions);
            const length = (lines: string[]) => lines.map(line => line.match(/from (\S+) to (\S+)/)!).reduce((sum, [, a, b]) => sum + Math.abs(Number(b) - Number(a)), 0);
            for (const [id, lines] of Object.entries(drawings(json))) {
                expect(lines, `number of lines of ${id}`).toHaveLength(drawings(start)[id].length);
                expect(length(lines), `length of ${id}`).toBeCloseTo(length(drawings(start)[id]), 1);
            }
        });

        test(`everything 4 and 8 times with ${key} is the same as at the start`, async ({ editor }) => {
            await editor.open(everything());
            const start = await editor.json();
            await editor.selectAll();
            for (const times of [4, 8]) {
                await editor.rotate(4, key);
                await editor.screenshot(`rotate-${times}-${key.includes('Shift') ? 'counter' : 'clockwise'}`);
                const json = await editor.json();
                expect.soft(places(json), `blocks after ${times}`).toEqual(places(start));
                expect.soft(drawings(json), `links after ${times}`).toEqual(drawings(start));
                expect.soft(connections(json), `connections after ${times}`).toEqual(connections(start));
            }
        });
    }

    test('pressing the keys fast rotates the same number of times', async ({ editor }) => {
        await editor.open(everything());
        const start = await editor.json();
        await editor.selectAll();
        for (let i = 0; i < 4; i++) { await editor.page.keyboard.press('Control+r'); }
        await editor.page.waitForTimeout(500);
        await editor.settle();
        expect(places(await editor.json())).toEqual(places(start));
        expect(drawings(await editor.json())).toEqual(drawings(start));
    });

    test('one and back is the same as at the start', async ({ editor }) => {
        await editor.open(everything());
        const start = await editor.json();
        await editor.selectAll();
        await editor.rotate(1);
        await editor.rotate(1, 'Control+Shift+r');
        expect(places(await editor.json())).toEqual(places(start));
        expect(drawings(await editor.json())).toEqual(drawings(start));
    });

    test('opposite directions pressed fast cancel each other', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.page.keyboard.press('Control+r');
        await editor.page.keyboard.press('Control+Shift+r');
        await editor.page.waitForTimeout(500);
        await editor.settle();
        expect((await editor.json()).blocks![0].rotation).toBe(0);
    });

    test('two blocks turn around the center of both', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 400, 100)], []));
        await editor.selectAll();
        await editor.rotate();
        expect(places(await editor.json())).toEqual([['A', 250, -50, 90], ['B', 250, 250, 90]]);
    });

    test('the center does not depend on how many parts the links have', async ({ editor }) => {
        // The rectangle of the selection goes from 100,100 to 460,260
        await editor.open(twoBlocks());
        await editor.selectAll();
        await editor.rotate();
        const [a, b] = (await editor.json()).blocks!;
        expect([(a.x + b.x) / 2 + 30, (a.y + b.y) / 2 + 30]).toEqual([280, 180]);
    });
});

test.describe('resizing', () => {
    for (const [name, start, end, size] of [
        ['right', { x: 157, y: 110 }, { x: 197, y: 110 }, [100, 60]],
        ['bottom right', { x: 158, y: 158 }, { x: 198, y: 198 }, [100, 100]],
        ['top left', { x: 102, y: 102 }, { x: 62, y: 62 }, [100, 100]],
    ] as const) {
        test(`from the ${name}, the links follow the ports`, async ({ editor }) => {
            await editor.open(twoBlocks());
            // The handles of the sides are in their middle, where the ports are
            const grab = name === 'right' ? { x: 157, y: 130 } : start;
            await editor.drag(grab, { x: grab.x + end.x - start.x, y: grab.y + end.y - start.y });
            const { width, height } = (await editor.json()).blocks![0].blockRenderInformation!;
            expect([width, height]).toEqual(size);
            expect(linkProblems(await editor.json())).toEqual([]);
            expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        });
    }

    test('a block at 0,0', async ({ editor }) => {
        await editor.open(diagram([block('A', 0, 0), block('B', 300, 100)], [link('L', from('A'), h(30, v(180, h(130, to('B')))))]));
        await editor.drag({ x: 2, y: 2 }, { x: -38, y: -38 });
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
    });
});

test('changes made while the extension is still answering are not lost', async ({ editor }) => {
    await editor.open(twoBlocks(), { replyDelay: 400 });
    await editor.click({ x: 120, y: 115 });
    const start = { x: 120, y: 115 };
    const [a, b, c] = [await editor.toScreen(start), await editor.toScreen({ x: 160, y: 115 }), await editor.toScreen({ x: 200, y: 115 })];
    const mouse = editor.page.mouse;
    for (const [from, to] of [[a, b], [b, c]]) {
        await mouse.move(from.x, from.y);
        await mouse.down();
        await mouse.move(to.x, to.y, { steps: 6 });
        await editor.page.waitForTimeout(30);
        await mouse.up();
    }
    await editor.settle();
    expect((await editor.json()).blocks![0].x).toBe(180);
    expect((await editor.saved()).blocks![0].x).toBe(180);
    expect(linkProblems(await editor.json())).toEqual([]);
});
