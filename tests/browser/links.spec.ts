import { expect } from '@playwright/test';
import { test } from '../support/Editor';
import { at, block, diagram, from, h, link, to, v } from '../support/diagram';
import { connections, drawings, linkProblems } from '../support/geometry';
import { halves, twoBlocks } from './scenes';

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

test.describe('creating links', () => {
    const blocks = () => diagram([block('A', 100, 100), block('B', 400, 200)], []);

    test('from an output port to an input port', async ({ editor }) => {
        await editor.open(blocks());
        await editor.drag({ x: 163, y: 130 }, { x: 397, y: 230 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(await editor.arrows()).toEqual([{ x: 400, y: 230, direction: 'right' }]);
    });

    test('from an input port to an output port', async ({ editor }) => {
        await editor.open(blocks());
        await editor.drag({ x: 397, y: 230 }, { x: 163, y: 130 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(await editor.arrows()).toEqual([{ x: 400, y: 230, direction: 'right' }]);
    });

    test('without a port at the end', async ({ editor }) => {
        await editor.open(blocks());
        await editor.drag({ x: 163, y: 130 }, { x: 300, y: 300 });
        expect(connections(await editor.json())).toEqual(['A:0 > free']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('while it is dragged it is drawn with horizontal and vertical lines', async ({ editor }) => {
        await editor.open(blocks());
        await editor.drag({ x: 163, y: 130 }, { x: 330, y: 300 }, {
            beforeDrop: async () => {
                await editor.page.waitForTimeout(50);
                expect(linkProblems(await editor.json())).toEqual([]);
            },
        });
    });

    test('a click on a port does not leave a link without length', async ({ editor }) => {
        await editor.open(blocks());
        await editor.click({ x: 163, y: 130 });
        expect((await editor.json()).links).toEqual([]);
    });
});

test.describe('selecting and grabbing the ends', () => {
    test('a connected source can be grabbed next to its port, and disconnected', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 164, y: 130 }, { x: 220, y: 60 });
        await editor.screenshot('source-connected');
        expect(connections(await editor.json())).toEqual(['free > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    for (const [rotation, dx, dy] of [[0, 1, 0], [90, 0, 1], [180, -1, 0], [270, 0, -1]] as const) {
        test(`the dot is at the end of the link, and it is grabbed outside the block at ${rotation} degrees`, async ({ editor }) => {
            const circle = (name: string) => editor.page.evaluate(selector => {
                const element = document.querySelector(selector)!;
                return { x: Number(element.getAttribute('cx')), y: Number(element.getAttribute('cy')) };
            }, `.source-${name}`);
            const end = async () => { const { sourceX, sourceY } = (await editor.json()).links![0]; return { x: sourceX, y: sourceY }; };
            // The output port is 30 px away from the center of the block, at 230,230
            const port = { x: 230 + 30 * dx, y: 230 + 30 * dy };
            const start = { x: port.x + 9 * dx, y: port.y + 9 * dy };
            await editor.open(diagram([block('A', 200, 200, { rotation })], [
                link('L', at(port.x, port.y), dx ? h(port.y, v(port.x + 60 * dx, at(port.x + 60 * dx, 330))) : v(port.x, h(port.y + 60 * dy, at(330, port.y + 60 * dy)))),
            ]));
            // Dropped near the port, it is connected
            await editor.drag(port, { x: port.x + 60 * dx + 30 * dy, y: port.y + 60 * dy + 30 * dx });
            await editor.drag(await end(), port);
            expect(connections(await editor.json())).toEqual(['A:0 > free']);
            expect([await circle('dot'), await circle('grab')]).toEqual([port, start]);
            await editor.drag(start, { x: start.x + 60 * dx + 30 * dy, y: start.y + 60 * dy + 30 * dx }, {
                beforeDrop: async () => {
                    await editor.page.waitForTimeout(50);
                    expect(await end()).not.toEqual(port);
                    expect([await circle('dot'), await circle('grab')]).toEqual([await end(), await end()]);
                },
            });
            expect(connections(await editor.json())).toEqual(['free > free']);
            expect([await circle('dot'), await circle('grab')]).toEqual([await end(), await end()]);
        });
    }

    test('with the block rotated 180 degrees the source is grabbed on the left', async ({ editor }) => {
        await editor.open(diagram([block('A', 300, 100, { rotation: 180 })], [link('L', from('A'), h(130, v(200, h(230, at(100, 230)))))]));
        await editor.drag({ x: 296, y: 130 }, { x: 250, y: 60 });
        expect(connections(await editor.json())).toEqual(['free > free']);
    });

    test('a free source can be grabbed', async ({ editor }) => {
        await editor.open(halves());
        await editor.drag({ x: 350, y: 230 }, { x: 350, y: 330 });
        const moved = (await editor.json()).links!.find(item => item.id === 'L2')!;
        expect([moved.sourceX, moved.sourceY]).toEqual([350, 330]);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('a connected target can be grabbed at its arrow, and disconnected', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 393, y: 230 }, { x: 340, y: 330 });
        expect(connections(await editor.json())).toEqual(['A:0 > free']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('the target is still selected after moving it', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 393, y: 230 }, { x: 340, y: 330 });
        await editor.drag((({ x, y }) => ({ x: x - 7, y }))((await editor.arrows())[0]), { x: 393, y: 230 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect((await editor.selection()).nodes).toBe(1);
    });

    test('the target of a straight link is still selected after moving it', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100)], [link('L', from('A'), h(130, at(300, 130)))]));
        await editor.drag({ x: 294, y: 130 }, { x: 294, y: 230 });
        expect((await editor.arrows())[0]).toMatchObject({ x: 300, y: 230 });
        expect((await editor.selection()).nodes).toBe(1);
    });
});

test.describe('joining links', () => {
    test('a free target dropped on a free source', async ({ editor }) => {
        await editor.open(halves());
        await editor.drag({ x: 294, y: 130 }, { x: 344, y: 230 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect((await editor.json()).links).toHaveLength(1);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('a free source dropped on a free target', async ({ editor }) => {
        await editor.open(halves());
        await editor.drag({ x: 350, y: 230 }, { x: 300, y: 130 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect((await editor.json()).links).toHaveLength(1);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('a free source dropped on a segment makes a branch', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 600, 300), block('C', 600, 500)], [
            link('L', from('A'), h(130, v(300, h(330, to('B'))))),
            link('N', at(400, 530), h(530, to('C'))),
        ]));
        await editor.drag({ x: 400, y: 530 }, { x: 300, y: 230 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'A:0 > C:0']);
        expect((await editor.json()).links).toHaveLength(1);
        expect(linkProblems(await editor.json())).toEqual([]);
        expect(await editor.lines()).toHaveLength((await editor.selection()).allSegments);
    });
});

test.describe('branches', () => {
    for (const [name, start] of [['horizontal', { x: 220, y: 130 }], ['vertical', { x: 280, y: 180 }]] as const) {
        test(`Ctrl and dragging a ${name} segment starts one`, async ({ editor }) => {
            const json = twoBlocks();
            json.blocks!.push(block('C', 400, 350));
            await editor.open(json);
            await editor.drag(start, { x: 397, y: 380 }, { modifiers: ['Control'] });
            expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'A:0 > C:0']);
            expect(linkProblems(await editor.json())).toEqual([]);
        });
    }

    test('Ctrl and dragging a corner starts one', async ({ editor }) => {
        const json = twoBlocks();
        json.blocks!.push(block('C', 400, 350));
        await editor.open(json);
        await editor.drag({ x: 280, y: 130 }, { x: 397, y: 380 }, { modifiers: ['Control'] });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'A:0 > C:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('Delete on a branch removes only that branch', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 400, 100), block('C', 400, 250)], [
            link('L', from('A'), h(130, h(130, to('B')), v(280, h(280, to('C'))))),
        ]));
        await editor.click({ x: 330, y: 280 });
        await editor.press('Delete');
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
    });

    test('Delete with everything selected leaves nothing', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 400, 100), block('C', 400, 250)], [
            link('L', from('A'), h(130, h(130, to('B')), v(280, h(280, to('C'))))),
        ]));
        await editor.selectAll();
        await editor.press('Delete');
        const json = await editor.saved();
        expect([json.blocks, json.links]).toEqual([[], []]);
    });
});

test.describe('segments', () => {
    test('a middle one moves with the mouse', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 280, y: 180 }, { x: 330, y: 180 });
        expect(drawings(await editor.json())).toEqual({ L: ['x=330 from 130 to 230', 'y=130 from 160 to 330', 'y=230 from 330 to 400'] });
        expect((await editor.selection()).segments).toBe(1);
    });

    test('the first and the last ones stay connected', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 220, y: 130 }, { x: 220, y: 60 });
        await editor.drag({ x: 340, y: 230 }, { x: 340, y: 300 });
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(linkProblems(await editor.json())).toEqual([]);
        await editor.screenshot('segments-moved');
    });

    test('a corner moves with the mouse', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 280, y: 230 }, { x: 240, y: 280 });
        expect(drawings(await editor.json()).L).toContain('x=240 from 130 to 280');
        expect(linkProblems(await editor.json())).toEqual([]);
    });
});

test('dragging a link over the canvas does not select the text of the labels', async ({ editor }) => {
    await editor.open(diagram([block('A', 300, 100), block('B', 150, 220), block('C', 450, 220)], [link('L', from('A'), h(130, at(420, 130)))]));
    await editor.drag({ x: 413, y: 130 }, { x: 143, y: 250 });
    expect(await editor.page.evaluate(() => getSelection()?.type)).not.toBe('Range');
});

test.describe('an end dragged near a port', () => {
    const highlighted = (editor: any) => editor.page.locator('.link-node.highlighted').count();
    const during = (editor: any, check: () => Promise<void>) => ({ beforeDrop: async () => { await editor.page.waitForTimeout(50); await check(); } });
    const scene = () => diagram([block('A', 100, 100), block('B', 400, 200)], [link('L', at(200, 280), h(280, at(300, 280)))]);
    const target = async (editor: any) => { const { x, y } = Object.values((await editor.json()).links[0].targetNodes)[0] as any; return [x, y]; };
    const source = async (editor: any) => { const { sourceX, sourceY } = (await editor.json()).links[0]; return [sourceX, sourceY]; };

    for (const grid of [true, false]) {
        test(`${grid ? 'with' : 'without'} the grid, a target goes to the port and it is highlighted`, async ({ editor }) => {
            await editor.open(scene());
            await editor.setGrid(grid);
            await editor.drag({ x: 293, y: 280 }, { x: 389, y: 236 }, during(editor, async () => {
                await editor.screenshot('snap-target');
                expect(await target(editor)).toEqual([400, 230]);
                expect(await highlighted(editor)).toBe(1);
            }));
            expect(connections(await editor.json())).toEqual(['free > B:0']);
            expect(await highlighted(editor)).toBe(0);
        });

        test(`${grid ? 'with' : 'without'} the grid, a source goes to the port and it is highlighted, and it can leave it slowly`, async ({ editor }) => {
            await editor.open(scene());
            await editor.setGrid(grid);
            await editor.drag({ x: 200, y: 280 }, { x: 164, y: 134 }, during(editor, async () => {
                await editor.screenshot('snap-source');
                expect(await source(editor)).toEqual([160, 130]);
                expect(await highlighted(editor)).toBe(1);
            }));
            expect(connections(await editor.json())).toEqual(['A:0 > free']);
            expect(await highlighted(editor)).toBe(0);
            await editor.drag({ x: 169, y: 130 }, { x: 229, y: 130 }, { steps: 30, ...during(editor, async () => {
                expect(await source(editor)).toEqual([220, 130]);
                expect(await highlighted(editor)).toBe(0);
            }) });
            expect(connections(await editor.json())).toEqual(['free > free']);
        });
    }

    test('a connected target moved a little stays at its port, highlighted only until the drop', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 393, y: 230 }, { x: 397, y: 233 }, during(editor, async () => {
            expect(await highlighted(editor)).toBe(1);
        }));
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(await highlighted(editor)).toBe(0);
    });

    test('a target is not attracted by an output port', async ({ editor }) => {
        await editor.open(scene());
        await editor.drag({ x: 293, y: 280 }, { x: 157, y: 134 }, during(editor, async () => {
            expect(await highlighted(editor)).toBe(0);
        }));
        expect(connections(await editor.json())).toEqual(['free > free']);
    });

    test('moving a block with its links does not highlight them', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.selectAll();
        await editor.drag({ x: 120, y: 115 }, { x: 160, y: 145 }, during(editor, async () => {
            expect(await highlighted(editor)).toBe(0);
        }));
    });
});

test.describe('entering an input port', () => {
    const origin = { 0: [400, 200], 90: [370, 230], 180: [340, 200], 270: [370, 170] } as const;
    const direction = { 0: 'right', 90: 'down', 180: 'left', 270: 'up' } as const;
    for (const rotation of [0, 90, 180, 270] as const) {
        test(`a link dropped sideways on a block at ${rotation} degrees enters straight`, async ({ editor }) => {
            const [x, y] = origin[rotation];
            const sideways = rotation % 180 === 0 ? h(80, v(300, at(300, 120))) : v(150, h(120, at(300, 120)));
            await editor.open(diagram([block('B', x, y, { rotation })], [link('L', at(150, 80), sideways)]));
            // The arrow is grabbed by its middle
            const grab = rotation % 180 === 0 ? { x: 0, y: -7 } : { x: -7, y: 0 };
            await editor.drag({ x: 300 + grab.x, y: 120 + grab.y }, { x: 400 + grab.x, y: 230 + grab.y });
            // It is corrected when it is not selected anymore
            await editor.press('Escape');
            await editor.screenshot(`port-entry-${rotation}`);
            expect(connections(await editor.json())).toEqual(['free > B:0']);
            expect(linkProblems(await editor.json())).toEqual([]);
            expect(await editor.arrows()).toEqual([{ x: 400, y: 230, direction: direction[rotation] }]);
        });
    }
});

test.describe('a selected link', () => {
    test('looks like a selected block, and the mouse finds it also between its dashes', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.doubleClick({ x: 280, y: 180 }, ['Shift']);
        expect(await editor.selection()).toMatchObject({ blocks: ['A'], segments: 3 });
        const color = await editor.page.locator('.block.selected .block--square').evaluate(element => getComputedStyle(element).borderTopColor);
        for (const line of await editor.page.locator('.link-line-drawn').all()) {
            await expect(line).toHaveCSS('stroke', color);
            await expect(line).toHaveCSS('stroke-dasharray', '5px, 3px');
        }
        for (let y = 150; y < 166; y++) {
            expect(await editor.elementAt({ x: 280, y })).toContain('link-line');
        }
    });

    test('has small nodes between its segments, that are grabbed from around them', async ({ editor }) => {
        await editor.open(twoBlocks());
        const node = editor.page.locator('circle.link-node').first();
        await expect(node).toHaveCSS('r', '3.5px');
        expect(await editor.elementAt({ x: 284, y: 127 })).toContain('link-node');
    });
});

test('only the branches have a visible dot, not the corners nor the links that cross', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100), block('B', 400, 100), block('C', 400, 250)], [
        link('L', from('A'), h(130, h(130, to('B')), v(280, h(280, to('C'))))),
        link('M', at(200, 200), h(200, at(350, 200))), // Crosses the branch of L
    ]));
    await editor.screenshot('branch-dot');
    const color = await editor.page.locator('.link-line').first().evaluate(element => getComputedStyle(element).stroke);
    const dots = await editor.page.locator('circle.link-node').evaluateAll(nodes => nodes.map(node =>
        ({ x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')), fill: getComputedStyle(node).fill })));
    const visible = dots.filter(dot => dot.fill === color);
    expect(new Set(visible.map(dot => `${dot.x},${dot.y}`))).toEqual(new Set(['280,130']));
    expect(dots.length).toBeGreaterThan(visible.length);
});

for (const theme of ['light', 'dark', 'highContrast']) {
    test(`the links are drawn with the ${theme} theme`, async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.page.evaluate(kind => window.dispatchEvent(new MessageEvent('message', { data: { type: 'colorThemeKindChanged', kind } })), theme);
        const border = await editor.page.locator('.block--square').first().evaluate(element => getComputedStyle(element).borderTopColor);
        await expect(editor.page.locator('.link-line').first()).toHaveCSS('stroke', border);
    });
}
