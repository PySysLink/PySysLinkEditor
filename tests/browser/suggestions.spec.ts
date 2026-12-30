// What the editor shows before doing it: corrections of links, blocks inserted in links, links between ports and blocks of the palette
import { expect } from '@playwright/test';
import { Editor, test } from '../support/Editor';
import { at, block, diagram, from, h, link, to, v } from '../support/diagram';
import { connections, drawings, linkProblems } from '../support/geometry';
import { twoBlocks } from './scenes';

test.afterEach(async ({ editor }) => {
    expect(editor.errors).toEqual([]);
    expect(linkProblems(await editor.json())).toEqual([]);
    expect(await editor.saved()).toMatchObject({ blocks: (await editor.json()).blocks, links: (await editor.json()).links });
});

const previews = (editor: Editor) => editor.page.locator('.link-preview').count();
/** The lines that are seen, of the links and of their previews. Joined, as a link can have several segments in a line. */
const seen = (editor: Editor) => editor.page.evaluate(() => [...document.querySelectorAll('.links .link-line, .links .target-node')]
    .filter(line => getComputedStyle(line).opacity === '1')
    .map(line => [(line.querySelector('.link-line-drawn') ?? line).getAttribute('points'), line.getAttribute('transform')?.replace(' rotate(0)', ''), getComputedStyle(line).stroke, getComputedStyle(line).fill, getComputedStyle(line).strokeDasharray].join(' '))
    .sort());
const arrows = (editor: Editor) => editor.page.locator('.connect-arrow').count();
const free = (editor: Editor) => editor.page.locator('.link-node.free').count();
const during = (editor: Editor, check: () => Promise<void>) => ({ beforeDrop: async () => { await editor.page.waitForTimeout(60); await check(); } });

test.describe('correcting a link', () => {
    test('rotating a block shows it, and it is applied when the block is not selected', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = drawings(await editor.json());
        await editor.click({ x: 420, y: 215 });
        await editor.rotate();
        await editor.screenshot('correction-rotated-preview');
        expect(await previews(editor)).toBe(1);
        expect(drawings(await editor.json()).L).toContain('y=200 from 280 to 430');
        const preview = await seen(editor);
        await editor.click({ x: 300, y: 330 });
        await editor.screenshot('correction-rotated-applied');
        // The arrow is rotated in the preview, and it has other points in the link
        const lines = (all: string[]) => all.filter(text => !text.includes('translate'));
        expect(lines(preview)).toEqual(lines(await seen(editor)));
        expect(preview).toHaveLength(5);
        expect(await previews(editor)).toBe(0);
        expect(drawings(await editor.json()).L).toEqual(['x=280 from 130 to 180', 'x=430 from 180 to 200', 'y=130 from 160 to 280', 'y=180 from 280 to 430']);
        expect(start.L).toHaveLength(3);
    });

    test('the link can still be edited where it is seen', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 420, y: 215 });
        await editor.rotate();
        expect(await editor.elementAt({ x: 350, y: 200 })).not.toContain('link-line');
        await editor.drag({ x: 280, y: 155 }, { x: 320, y: 155 }, during(editor, async () => {
            expect(await previews(editor)).toBe(1);
            expect(await editor.page.locator('.link-preview .selected').count()).toBe(1);
        }));
        await editor.press('Escape');
        expect(drawings(await editor.json()).L).toEqual(['x=320 from 130 to 180', 'x=430 from 180 to 200', 'y=130 from 160 to 320', 'y=180 from 320 to 430']);
    });

    test('rotating a block 4 times leaves its link as it was', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = drawings(await editor.json());
        await editor.click({ x: 420, y: 215 });
        await editor.rotate(4);
        await editor.press('Escape');
        expect((await editor.selection()).blocks).toEqual([]);
        expect(drawings(await editor.json())).toEqual(start);
    });

    test('a block moved to the other side: the link goes around it', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.drag({ x: 420, y: 215 }, { x: 120, y: 295 }, during(editor, async () => expect(await previews(editor)).toBe(1)));
        await editor.screenshot('correction-around-preview');
        expect(await previews(editor)).toBe(1);
        expect(drawings(await editor.json()).L).toHaveLength(3);
        await editor.press('Escape');
        await editor.screenshot('correction-around-applied');
        expect(await previews(editor)).toBe(0);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(drawings(await editor.json()).L).toEqual(['x=280 from 130 to 250', 'x=80 from 250 to 310', 'y=130 from 160 to 280', 'y=250 from 80 to 280', 'y=310 from 80 to 100']);
    });

    test('moving the block back before that leaves the link as it was', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = drawings(await editor.json());
        await editor.drag({ x: 420, y: 215 }, { x: 120, y: 295 });
        await editor.drag({ x: 120, y: 295 }, { x: 420, y: 215 });
        await editor.press('Escape');
        expect(drawings(await editor.json())).toEqual(start);
    });

    test('is not done only by selecting a block', async ({ editor }) => {
        await editor.open(diagram([block('A', 300, 100), block('B', 150, 220)], [link('L', from('A'), h(130, v(400, h(250, to('B')))))]));
        await editor.click({ x: 170, y: 235 });
        expect(await previews(editor)).toBe(0);
        await editor.press('Escape');
        expect(drawings(await editor.json()).L).toHaveLength(3);
        expect(await editor.messages('updateJson')).toEqual([]);
    });

    test('selecting another block is enough', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 420, y: 215 });
        await editor.rotate();
        await editor.press('Escape');
        await editor.rotate();
        expect(await previews(editor)).toBe(0);
        expect(drawings(await editor.json()).L).toHaveLength(4);
    });
});

test.describe('free ends', () => {
    test('are drawn hollow, over the other links', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 500, 100), block('E', 100, 250)], [
            link('M', from('E'), h(280, at(250, 280))), link('L', from('A'), h(130, to('B'))),
        ]));
        expect(await free(editor)).toBe(1);
        await editor.drag({ x: 243, y: 280 }, { x: 343, y: 130 });
        await editor.press('Escape');
        await editor.screenshot('free-target-on-segment');
        expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'E:0 > free']);
        expect(await free(editor)).toBe(1);
        expect(await editor.elementAt({ x: 343, y: 130 })).toContain('free');
    });

    test('an input port with a link does not take another one, and the free one can be moved out', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 500, 100), block('E', 100, 250)], [
            link('M', from('E'), h(280, at(250, 280))), link('L', from('A'), h(130, to('B'))),
        ]));
        await editor.drag({ x: 243, y: 280 }, { x: 493, y: 130 }, during(editor, async () => {
            expect(await editor.page.locator('.link-node.highlighted').count()).toBe(0);
        }));
        await editor.press('Escape');
        await editor.screenshot('free-target-on-port');
        expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'E:0 > free']);
        await editor.drag({ x: 493, y: 130 }, { x: 393, y: 330 });
        expect(Object.values((await editor.json()).links![0].targetNodes)).toMatchObject([{ x: 400, y: 330 }]);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0', 'E:0 > free']);
    });
});

test.describe('a block dropped on a link', () => {
    const scene = () => diagram([block('A', 50, 100), block('B', 400, 100), block('N', 200, 250)], [link('L', from('A'), h(130, to('B')))]);

    test('is shown and inserted', async ({ editor }) => {
        await editor.open(scene());
        let preview: string[] = [];
        const connectedPorts = (page: Editor) => page.page.locator('.canvas .port-connected:not(svg *)').count();
        await editor.drag({ x: 220, y: 265 }, { x: 240, y: 122 }, during(editor, async () => {
            await editor.screenshot('insertion-preview');
            expect(await previews(editor)).toBe(2);
            preview = await seen(editor);
            expect(await connectedPorts(editor)).toBe(4);
            expect((await editor.json()).blocks![2]).toMatchObject({ x: 220, y: 100 });
            expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        }));
        await editor.screenshot('insertion-applied');
        expect(await seen(editor)).toEqual(preview);
        expect(await connectedPorts(editor)).toBe(4);
        expect(await previews(editor)).toBe(0);
        expect(connections(await editor.json())).toEqual(['A:0 > N:0', 'N:0 > B:0']);
        expect((await editor.selection()).blocks).toEqual(['N']);
    });

    test('is not inserted if it goes away', async ({ editor }) => {
        await editor.open(scene());
        await editor.drag({ x: 220, y: 265 }, { x: 240, y: 122 }, during(editor, async () => {
            const { x, y } = await editor.toScreen({ x: 240, y: 330 });
            await editor.page.mouse.move(x, y, { steps: 5 });
            await editor.page.waitForTimeout(60);
            expect(await previews(editor)).toBe(0);
        }));
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
    });
});

test('Escape cancels a drag', async ({ editor }) => {
    await editor.open(twoBlocks());
    const start = await editor.json();
    for (const [from, to] of [[{ x: 420, y: 215 }, { x: 320, y: 295 }], [{ x: 280, y: 180 }, { x: 330, y: 180 }], [{ x: 393, y: 230 }, { x: 330, y: 330 }]]) {
        await editor.drag(from, to, during(editor, async () => {
            expect(await editor.json()).not.toEqual(start);
            await editor.page.keyboard.press('Escape');
        }));
        expect(await editor.json()).toEqual(start);
    }
    expect(await editor.messages('updateJson')).toEqual([]);
    const lines = await editor.lines();
    await editor.open(twoBlocks());
    expect(lines).toEqual(await editor.lines());
});

test.describe('ports that face each other', () => {
    test('are linked by the arrow between them', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 300, 100)], []));
        await editor.screenshot('connect-arrow');
        expect(await arrows(editor)).toBe(1);
        await editor.click({ x: 230, y: 130 });
        await editor.screenshot('connect-arrow-clicked');
        expect(await arrows(editor)).toBe(0);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
    });

    test('can still be clicked', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 300, 100)], []));
        await editor.drag({ x: 164, y: 130 }, { x: 230, y: 200 });
        expect(connections(await editor.json())).toEqual(['A:0 > free']);
        expect(await arrows(editor)).toBe(0);
    });

    test('are shown when a block is aligned with other one', async ({ editor }) => {
        await editor.open(diagram([block('A', 100, 100), block('B', 300, 180)], []));
        expect(await arrows(editor)).toBe(0);
        await editor.drag({ x: 320, y: 195 }, { x: 320, y: 115 }, during(editor, async () => expect(await arrows(editor)).toBe(1)));
        expect(await arrows(editor)).toBe(1);
    });
});

test.describe('a block of the palette', () => {
    const libraries = [{ name: 'test', pluginType: 'python', blockTypes: [{
        name: 'Gain', inputPortNumber: 1, outputPortNumber: 1, inputPortTypes: [], outputPortTypes: [], configurationValues: [],
        previewRenderInformation: { ...block('Gain', 0, 0).blockRenderInformation, width: undefined, height: undefined },
    }] }, { name: 'system', pluginType: 'systemLibrary', blockTypes: [{
        name: 'subsystem', inputPortNumber: 0, outputPortNumber: 0, inputPortTypes: [], outputPortTypes: [], configurationValues: [],
        previewRenderInformation: { ...block('Subsystem', 0, 0, { inputs: 0, outputs: 0 }).blockRenderInformation, width: undefined, height: undefined },
    }, {
        name: 'submodel', inputPortNumber: 0, outputPortNumber: 0, inputPortTypes: [], outputPortTypes: [],
        configurationValues: { SubmodelPath: { name: 'SubmodelPath', type: 'file', defaultValue: '' } },
        previewRenderInformation: { ...block('Submodel', 0, 0, { inputs: 0, outputs: 0 }).blockRenderInformation, width: undefined, height: undefined },
    }] }];
    const scene = () => diagram([block('A', 50, 100), block('B', 400, 100)], [link('L', from('A'), h(130, to('B')))]);

    /** Leaves the button pressed */
    async function dragTo(editor: Editor, point: { x: number, y: number }, item = 'Gain') {
        const box = (await editor.page.locator('.block-palette-item', { hasText: item }).boundingBox())!;
        const place = await editor.toScreen(point);
        await editor.page.mouse.move(box.x + 10, box.y + 10);
        await editor.page.mouse.down();
        await editor.page.mouse.move(box.x - 5, box.y + 15, { steps: 2 });
        await editor.page.mouse.move(place.x, place.y, { steps: 8 });
        await editor.page.waitForTimeout(60);
    }
    const drop = async (editor: Editor) => { await editor.page.mouse.up(); await editor.settle(); };

    test('is already as it will be while it is dragged', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 242, y: 281 });
        await editor.screenshot('palette-drag');
        const place = (blocks: any[]) => blocks.filter(item => item.blockType === 'Gain').map(({ x, y }) => ({ x, y }));
        expect(place((await editor.json()).blocks!)).toEqual([{ x: 210, y: 250 }]);
        expect(place((await editor.saved()).blocks!)).toEqual([]);
        expect(await editor.page.locator('.canvas .block').count()).toBe(3);
        const shown = await editor.page.locator('.canvas .block').last().boundingBox();
        await drop(editor);
        expect(await editor.page.locator('.canvas .block').last().boundingBox()).toEqual(shown);
        expect(place((await editor.saved()).blocks!)).toEqual([{ x: 210, y: 250 }]);
        expect((await editor.selection()).blocks).toEqual(['Gain']);
        expect(await editor.page.locator('.block-palette-ghost').count()).toBe(0);
        // It is a normal block
        await editor.drag({ x: 230, y: 265 }, { x: 280, y: 305 });
        expect(place((await editor.json()).blocks!)).toEqual([{ x: 260, y: 290 }]);
    });

    test('is inserted in a link', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 252, y: 126 });
        await editor.screenshot('palette-insertion');
        expect(await previews(editor)).toBe(2);
        await drop(editor);
        const { blocks } = await editor.json();
        const id = blocks!.find(item => item.blockType === 'Gain')!.id;
        expect(connections(await editor.json())).toEqual([`A:0 > ${id}:0`, `${id}:0 > B:0`].sort());
    });

    test('is removed with Escape', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 252, y: 126 });
        await editor.page.keyboard.press('Escape');
        await drop(editor);
        expect((await editor.json()).blocks).toHaveLength(2);
        expect(await editor.page.locator('.canvas .block').count()).toBe(2);
        expect(await editor.page.locator('.block-palette-ghost').count()).toBe(0);
        expect(await editor.messages('updateJson')).toEqual([]);
        // The next drag works as always
        await editor.drag({ x: 70, y: 115 }, { x: 70, y: 215 });
        expect((await editor.json()).blocks![0]).toMatchObject({ x: 50, y: 200 });
    });

    test('is not added if it is dropped outside of the canvas', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 252, y: 226 });
        const box = (await editor.page.locator('.block-palette-item').first().boundingBox())!;
        await editor.page.mouse.move(box.x + 20, box.y + 20, { steps: 4 });
        await editor.page.waitForTimeout(60);
        expect(await editor.page.locator('.block-palette-ghost .block').isVisible()).toBe(true);
        await drop(editor);
        expect((await editor.json()).blocks).toHaveLength(2);
        expect(await editor.page.locator('.block-palette-ghost').count()).toBe(0);
        expect(await editor.messages('updateJson')).toEqual([]);
    });

    test('can be a submodel, that is a block', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 240, y: 280 }, 'submodel');
        await drop(editor);
        const saved = await editor.saved();
        expect(saved.subsystems ?? []).toEqual([]);
        expect(saved.blocks!.find(item => item.blockType === 'submodel')?.properties).toEqual({ SubmodelPath: { type: 'file', value: '' } });
    });

    test('can be a subsystem', async ({ editor }) => {
        await editor.open(scene(), { libraries });
        await dragTo(editor, { x: 240, y: 280 }, 'subsystem');
        await drop(editor);
        expect((await editor.saved()).subsystems).toMatchObject([{ x: 210, y: 250, label: 'New Subsystem' }]);
    });
});
