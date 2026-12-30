// The menu of the right click, and the window to search blocks of the double click
import { expect } from '@playwright/test';
import { IMAGES, Editor, test } from '../support/Editor';
import { block, diagram, from, h, link, subsystem, to } from '../support/diagram';
import { connections, linkProblems } from '../support/geometry';
import { everything, twoBlocks } from './scenes';

test.beforeEach(async ({ context }) => context.grantPermissions(['clipboard-read', 'clipboard-write']));
test.afterEach(async ({ editor }) => {
    expect(editor.errors).toEqual([]);
    expect(linkProblems(await editor.json())).toEqual([]);
    expect(await editor.saved()).toMatchObject({ blocks: (await editor.json()).blocks, links: (await editor.json()).links });
});

const EMPTY = { x: 180, y: 260 };
const labels = async (editor: Editor) => (await editor.json()).blocks!.map(item => item.label);

test.describe('the menu', () => {
    const canvasMenu = ['Paste', 'Add block...', 'Select all', 'Reset zoom'];

    test('of a block selects it, and has its actions', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 420, y: 215 });
        await editor.rightClick({ x: 120, y: 115 });
        expect(await editor.menu()).toEqual(['Cut', 'Copy', 'Duplicate', 'Delete', 'Rotate clockwise', 'Rotate counterclockwise', 'Rename', 'Open']);
        expect((await editor.selection()).blocks).toEqual(['A']);
        await editor.screenshot('menu-block');
        await editor.press('Escape');
        expect(await editor.menu()).toEqual([]);
        expect((await editor.selection()).blocks, 'Escape is only for the menu').toEqual(['A']);
    });

    test('of several elements keeps the selection', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.selectAll();
        const selection = await editor.selection();
        await editor.rightClick({ x: 120, y: 115 });
        expect(await editor.menu()).toEqual(['Cut', 'Copy', 'Duplicate', 'Delete', 'Rotate clockwise', 'Rotate counterclockwise']);
        expect(await editor.selection()).toEqual(selection);
    });

    test('of a part of a link deletes it, and has the actions of the link', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.rightClick({ x: 280, y: 180 });
        expect(await editor.menu()).toEqual(['Delete', 'Name link', 'Select whole link']);
        await editor.press('Escape');
        await editor.rightClick({ x: 280, y: 180 }, 'Delete');
        expect((await editor.json()).links).toEqual([]);
        expect((await editor.json()).blocks).toHaveLength(2);
    });

    test('of a subsystem opens it', async ({ editor }) => {
        await editor.open(diagram([block('A', 300, 100)], [], [subsystem('S', 100, 100)]));
        await editor.rightClick({ x: 130, y: 115 }, 'Open');
        expect(await editor.messages('doubleClickOnSubsystem')).toEqual([{ type: 'doubleClickOnSubsystem', subsystemId: 'S' }]);
    });

    test('of a subsystem renames it', async ({ editor }) => {
        await editor.open(diagram([], [], [subsystem('S', 100, 100)]));
        await editor.rightClick({ x: 130, y: 115 }, 'Rename');
        await editor.page.keyboard.type('Control');
        await editor.press('Enter');
        expect((await editor.saved()).subsystems!.map(({ label }) => label)).toEqual(['Control']);
    });

    test('of an empty place', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.rightClick(EMPTY);
        expect(await editor.menu()).toEqual(canvasMenu);
        await editor.screenshot('menu-canvas');
        await editor.click({ x: 330, y: 300 });
        expect(await editor.menu(), 'closed with a click outside').toEqual([]);
        await editor.rightClick(EMPTY, 'Select all');
        const selection = await editor.selection();
        expect([selection.blocks, selection.segments, selection.nodes]).toEqual([['A', 'B'], selection.allSegments, selection.allNodes]);
    });

    test('is inside of the page next to its border', async ({ editor }) => {
        await editor.open(twoBlocks());
        const area = (await editor.page.locator('.canvas-container').boundingBox())!;
        await editor.page.mouse.click(area.x + area.width - 5, area.y + area.height - 5, { button: 'right' });
        await editor.page.waitForTimeout(50);
        const menu = (await editor.page.locator('vscode-context-menu .context-menu').boundingBox())!;
        const { width, height } = editor.page.viewportSize()!;
        expect(menu.x + menu.width).toBeLessThanOrEqual(width);
        expect(menu.y + menu.height).toBeLessThanOrEqual(height);
        expect(menu.height).toBeGreaterThan(80);
    });

    test('can be used with the keyboard', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.rightClick({ x: 120, y: 115 });
        for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']) { await editor.press(key); }
        expect(await labels(editor)).toEqual(['B']);
    });

    test('rotates, renames and opens a block', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = (await editor.json()).links;
        await editor.rightClick({ x: 120, y: 115 }, 'Rotate clockwise');
        expect((await editor.json()).blocks![0].rotation).toBe(90);
        await editor.rightClick({ x: 120, y: 115 }, 'Rotate counterclockwise');
        expect((await editor.json()).blocks![0].rotation).toBe(0);
        await editor.press('Escape');
        expect((await editor.json()).links).toEqual(start);
        await editor.rightClick({ x: 120, y: 115 }, 'Rename');
        await editor.page.keyboard.type('Gain 2');
        await editor.press('Enter');
        expect(await labels(editor)).toEqual(['Gain 2', 'B']);
        await editor.rightClick({ x: 120, y: 115 }, 'Open');
        expect(await editor.messages('doubleClickOnBlock')).toEqual([{ type: 'doubleClickOnBlock', blockId: 'A' }]);
    });
});

test.describe('cut, copy and paste', () => {
    test('from the menu, pasting where it was opened', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.rightClick({ x: 120, y: 115 }, 'Copy');
        await editor.rightClick(EMPTY, 'Paste');
        expect((await editor.json()).blocks!.map(({ label, x, y }) => [label, x, y])).toEqual([['A', 100, 100], ['B', 400, 200], ['A', 180, 260]]);
        expect((await editor.selection()).blocks).toEqual(['A']);
    });

    for (const [name, cut] of [
        ['the menu', (editor: Editor) => editor.rightClick({ x: 120, y: 115 }, 'Cut')],
        ['Ctrl+X', async (editor: Editor) => { await editor.press('Control+x'); await editor.page.waitForTimeout(100); await editor.settle(); }],
    ] as [string, (editor: Editor) => Promise<void>][]) {
        test(`${name} cuts everything, and it can be pasted`, async ({ editor }) => {
            await editor.open(twoBlocks());
            await editor.press('Control+a');
            await cut(editor);
            expect(await editor.saved()).toMatchObject({ blocks: [], links: [] });
            await editor.rightClick({ x: 280, y: 200 }, 'Paste');
            expect((await editor.saved()).blocks!.map(item => item.label)).toEqual(['A', 'B']);
            const ids = (await editor.json()).blocks!.map(item => item.id);
            expect(connections(await editor.json())).toEqual([`${ids[0]}:0 > ${ids[1]}:0`]);
        });
    }

    test('cutting a block leaves its link free', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.rightClick({ x: 120, y: 115 }, 'Cut');
        expect(await labels(editor)).toEqual(['B']);
        expect(connections(await editor.json())).toEqual(['free > B:0']);
    });

    test('nothing is cut, and the clipboard is kept, with only a part of a link', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.press('Control+c');
        await editor.click({ x: 280, y: 180 });
        await editor.press('Control+x');
        await editor.page.waitForTimeout(100);
        expect((await editor.json()).links).toHaveLength(1);
        await editor.rightClick(EMPTY, 'Paste');
        expect(await labels(editor)).toEqual(['A', 'B', 'A']);
    });

    test('pasting any other text does nothing', async ({ editor }) => {
        await editor.open(twoBlocks());
        for (const text of ['hello', '{"blocks": []}', 'null', '']) {
            await editor.page.evaluate(value => navigator.clipboard.writeText(value), text);
            await editor.rightClick(EMPTY, 'Paste');
        }
        expect(await editor.messages('updateJson')).toEqual([]);
    });
});

test.describe('duplicating', () => {
    const places = async (editor: Editor) => (await editor.json()).blocks!.map(({ label, x, y }) => `${label} ${x},${y}`);

    test('from the menu and with Ctrl+D, next to the original and without the clipboard', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.page.evaluate(() => navigator.clipboard.writeText('other'));
        await editor.rightClick({ x: 120, y: 115 }, 'Duplicate');
        expect(await places(editor)).toEqual(['A 100,100', 'B 400,200', 'A 120,120']);
        await editor.press('Control+d');
        expect(await places(editor)).toEqual(['A 100,100', 'B 400,200', 'A 120,120', 'A 140,140']);
        expect((await editor.selection()).blocks).toEqual(['A']);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(await editor.page.evaluate(() => navigator.clipboard.readText())).toBe('other');
    });

    test('Ctrl and dragging a block that is not selected moves only a copy of it', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 420, y: 215 });
        await editor.drag({ x: 120, y: 115 }, { x: 170, y: 285 }, { modifiers: ['Control'], beforeDrop: async () => {
            await editor.page.waitForTimeout(50);
            await editor.screenshot('duplicate-drag');
            expect(await editor.page.locator('.canvas .block').count()).toBe(3);
            expect((await editor.saved()).blocks).toHaveLength(2);
        } });
        expect(await places(editor)).toEqual(['A 100,100', 'B 400,200', 'A 150,270']);
        expect((await editor.selection()).blocks).toEqual(['A']);
        expect(connections(await editor.json())).toEqual(['A:0 > B:0']);
        expect(await editor.messages('updateJson')).toHaveLength(1);
        // The copy is a normal block
        await editor.drag({ x: 170, y: 285 }, { x: 180, y: 305 });
        expect((await places(editor))[2]).toBe('A 160,290');
    });

    test('Ctrl and dragging the selection copies all of it, with its links', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = await editor.json();
        await editor.selectAll();
        await editor.drag({ x: 120, y: 115 }, { x: 140, y: 295 }, { modifiers: ['Control'] });
        const json = await editor.json();
        expect(await places(editor)).toEqual(['A 100,100', 'B 400,200', 'A 120,280', 'B 420,380']);
        const [, , a, b] = json.blocks!.map(item => item.id);
        expect(connections(json)).toEqual(expect.arrayContaining(['A:0 > B:0', `${a}:0 > ${b}:0`]));
        expect(json.links).toHaveLength(2);
        expect(json.links!.find(item => item.id === 'L')).toEqual(start.links![0]);
        expect(await editor.selection()).toMatchObject({ blocks: ['A', 'B'], segments: 3 });
    });

    test('is cancelled with Escape, and a click with Ctrl does nothing', async ({ editor }) => {
        await editor.open(twoBlocks());
        const start = await editor.json();
        await editor.drag({ x: 120, y: 115 }, { x: 170, y: 285 }, { modifiers: ['Control'], beforeDrop: () => editor.page.keyboard.press('Escape') });
        await editor.click({ x: 120, y: 115 }, ['Control']);
        expect(await editor.json()).toEqual(start);
        expect(await editor.page.locator('.canvas .block').count()).toBe(2);
        expect(await editor.messages('updateJson')).toEqual([]);
    });

    test('a copy dropped on a link is inserted in it', async ({ editor }) => {
        await editor.open(diagram([block('A', 50, 100), block('B', 500, 100), block('N', 200, 250)], [link('L', from('A'), h(130, to('B')))]));
        await editor.drag({ x: 220, y: 265 }, { x: 270, y: 117 }, { modifiers: ['Control'] });
        const id = (await editor.json()).blocks![3].id;
        expect(connections(await editor.json())).toEqual([`A:0 > ${id}:0`, `${id}:0 > B:0`].sort());
    });

    test('a subsystem', async ({ editor }) => {
        await editor.open(diagram([], [], [subsystem('S', 100, 100), subsystem('T', 400, 300)]));
        await editor.drag({ x: 120, y: 115 }, { x: 220, y: 215 }, { modifiers: ['Control'] });
        expect((await editor.saved()).subsystems!.map(({ label, x, y }) => `${label} ${x},${y}`)).toEqual(['S 100,100', 'T 400,300', 'S 200,200']);
    });
});

test.describe('Shift and double click on a link', () => {
    test('selects all of it, and it can be copied', async ({ editor }) => {
        await editor.open(everything());
        for (const point of [{ x: 280, y: 200 }, { x: 330, y: 130 }]) {
            await editor.doubleClick(point, ['Shift']);
            // It has 4 segments, 3 nodes between them, its source and its two targets
            expect(await editor.selection()).toMatchObject({ blocks: [], segments: 4, nodes: 6 });
        }
        await editor.screenshot('link-selected');
        await editor.rightClick({ x: 280, y: 200 });
        expect(await editor.menu()).toContain('Copy');
        await editor.press('Escape');
        await editor.press('Control+d');
        expect((await editor.json()).links).toHaveLength(5);
        await editor.press('Escape');
        await editor.doubleClick({ x: 280, y: 200 }, ['Shift']);
        await editor.press('Delete');
        expect((await editor.json()).links!.some(item => item.id === 'L')).toBe(false);
    });

    test('adds it to the selection, and one click selects only a part', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 120, y: 115 });
        await editor.doubleClick({ x: 280, y: 180 }, ['Shift']);
        expect(await editor.selection()).toMatchObject({ blocks: ['A'], segments: 3 });
        await editor.page.waitForTimeout(600); // Not a triple click
        await editor.click({ x: 280, y: 180 });
        expect(await editor.selection()).toMatchObject({ blocks: [], segments: 1, nodes: 0 });
    });

    test('also with its correction previewed, and after applying it', async ({ editor }) => {
        await editor.open(twoBlocks());
        await editor.click({ x: 420, y: 215 });
        await editor.rotate();
        await editor.doubleClick({ x: 280, y: 150 }, ['Shift']);
        // It stays selected, so its correction is still a preview
        expect(await editor.page.locator('.links > .link-line:not(.selected), .links > .link-node:not(.selected)').count()).toBe(0);
        await editor.press('Escape');
        await editor.doubleClick({ x: 280, y: 150 }, ['Shift']);
        const selection = await editor.selection();
        expect([selection.segments, selection.nodes]).toEqual([selection.allSegments, selection.allNodes]);
    });
});

test.describe('searching blocks', () => {
    const type = (name: string, inputs = 1, outputs = 1) => ({
        name, inputPortNumber: inputs, outputPortNumber: outputs, inputPortTypes: [], outputPortTypes: [], configurationValues: [],
        previewRenderInformation: { ...block(name, 0, 0, { inputs, outputs }).blockRenderInformation, width: undefined, height: undefined },
    });
    const libraries = [
        { name: 'basic', pluginType: 'python', blockTypes: [type('Gain'), type('GainLowLevel'), type('Constant', 0), type('Step', 0), type('Scope', 1, 0), type('Integrator')] },
        { name: 'other', pluginType: 'python', blockTypes: [type('LowPassFilter'), type('HighPassFilter')] },
    ];
    const entry = (name: string, hidden = false) => ({ library: 'basic', blockType: name, hidden });
    const section = (name: string, blocks: unknown[], subcategories: unknown[] = []) => ({ name, uncategorized: false, blocks, subcategories });
    const palette = { categories: [
        section('Basic', [], [
            section('Sources', [entry('Constant'), entry('Step')]),
            section('Math', [entry('Gain'), entry('GainLowLevel', true), entry('NotInstalled')]),
            section('Continuous', [entry('Integrator')]),
            section('Sinks', [entry('Scope')]),
        ]),
        section('Filters', [{ library: 'other', blockType: 'LowPassFilter', hidden: false }, { library: 'other', blockType: 'HighPassFilter', hidden: false }]),
    ] };
    const scene = () => diagram([block('A', 50, 100), block('B', 400, 100)], [link('L', from('A'), h(130, to('B')))]);
    const open = async (editor: Editor, point = { x: 200, y: 260 }) => {
        await editor.open(scene(), { libraries, palette });
        await editor.doubleClick(point);
    };
    const isOpen = (editor: Editor) => editor.page.locator('.block-search').isVisible();
    /** The sections that are shown, with + if they are open, and the blocks that are seen */
    const shown = (editor: Editor) => editor.page.evaluate(() => ({
        sections: [...document.querySelectorAll('.block-search details')].filter(item => (item as HTMLElement).checkVisibility())
            .filter(item => item.parentElement!.tagName !== 'DETAILS' || (item.parentElement as HTMLDetailsElement).open)
            .map(item => `${(item as HTMLDetailsElement).open ? '+' : '-'}${item.querySelector('summary')!.textContent}`),
        blocks: [...document.querySelectorAll('.block-search .block-palette-item')].filter(item => item.checkVisibility())
            .map(item => item.querySelector('.block-palette-item-label')!.textContent),
    }));
    const added = async (editor: Editor) => (await editor.json()).blocks!.slice(2).map(({ label, x, y }) => ({ label, x, y }));

    test('starts with the sections closed, and ready to write', async ({ editor }) => {
        await open(editor);
        expect(await shown(editor)).toEqual({ sections: ['-Basic (5)', '-Filters (2)'], blocks: [] });
        await editor.screenshot('search-start');
        await editor.page.keyboard.type('gain');
        expect(await editor.page.locator('.block-search input').inputValue()).toBe('gain');
    });

    test('filters the blocks and the sections', async ({ editor }) => {
        await open(editor);
        const search = async (text: string) => {
            await editor.page.keyboard.press('Control+a');
            await editor.page.keyboard.type(text);
            return shown(editor);
        };
        // Two categories, but three sections with blocks
        expect(await search('t')).toEqual({ sections: ['+Basic (3)', '+Sources (2)', '-Continuous (1)', '+Filters (2)'], blocks: ['Constant', 'Step', 'LowPassFilter', 'HighPassFilter'] });
        // Two sections of the same category
        expect(await search('in')).toEqual({ sections: ['+Basic (2)', '+Math (1)', '+Continuous (1)'], blocks: ['Gain', 'Integrator'] });
        await editor.screenshot('search-two-sections');
        expect(await search('st')).toEqual({ sections: ['+Basic (2)', '+Sources (2)'], blocks: ['Constant', 'Step'] });
        expect(await search('n')).toEqual({ sections: ['+Basic (3)', '+Math (1)', '-Sources (1)', '-Continuous (1)'], blocks: ['Gain'] });
        expect(await search('pass')).toEqual({ sections: ['+Filters (2)'], blocks: ['LowPassFilter', 'HighPassFilter'] });
        await editor.screenshot('search-filter');
        expect(await search('filter LOW')).toEqual({ sections: ['+Filters (1)'], blocks: ['LowPassFilter'] });
        expect(await search('gain')).toEqual({ sections: ['+Basic (1)', '+Math (1)'], blocks: ['Gain'] });
        expect(await search('zzz')).toEqual({ sections: [], blocks: [] });
        expect(await editor.page.locator('.block-search').innerText()).toContain('No blocks found');
        await editor.page.keyboard.press('Control+a');
        await editor.page.keyboard.press('Delete');
        expect(await shown(editor)).toEqual({ sections: ['-Basic (5)', '-Filters (2)'], blocks: [] });
        expect(await labels(editor)).toEqual(['A', 'B']);
    });

    test('the best match is the one with the largest part of its name, and its sections are the first ones', async ({ editor }) => {
        const names = ['DiscreteIntegrator', 'Constant', 'Integrator', 'PointInput', 'InputPoint', 'Interpolation'];
        const inLibrary = (...blocks: string[]) => blocks.map(blockType => ({ library: 'all', blockType, hidden: false }));
        await editor.open(scene(), {
            libraries: [{ name: 'all', pluginType: 'python', blockTypes: names.map(name => type(name)) }],
            palette: { categories: [
                section('Discrete', inLibrary('DiscreteIntegrator')),
                section('Tables', inLibrary('Interpolation')),
                section('Basic', [], [section('Points', inLibrary('PointInput', 'InputPoint')), section('Continuous', inLibrary('Constant', 'Integrator'))]),
            ] },
        });
        await editor.doubleClick({ x: 200, y: 260 });
        const best = editor.page.locator('.block-search .block-palette-item--best');
        await expect(best).toHaveCount(0);
        await editor.page.keyboard.type('int');
        // With the same length, the text is nearer to the start of the name
        await expect(best).toHaveText(/Integrator$/);
        await expect(best).toHaveCount(1);
        expect(await shown(editor)).toEqual({ sections: ['+Basic (3)', '+Continuous (1)', '-Points (2)', '-Discrete (1)', '-Tables (1)'], blocks: ['Integrator'] });
        await editor.screenshot('search-best-match');
        await editor.page.keyboard.type(' dis');
        await expect(best).toHaveText(/DiscreteIntegrator$/);
        for (let i = 0; i < 4; i++) { await editor.page.keyboard.press('Backspace'); }
        await editor.press('Enter');
        expect((await added(editor)).map(({ label }) => label)).toEqual(['Integrator']);
    });

    test('Enter inserts the best match, and nothing without a text or a match', async ({ editor }) => {
        await open(editor);
        await editor.press('Enter');
        expect([await added(editor), await isOpen(editor)]).toEqual([[], true]);
        await editor.page.keyboard.type('zzz');
        await editor.press('Enter');
        expect([await added(editor), await isOpen(editor)]).toEqual([[], true]);
        for (let i = 0; i < 3; i++) { await editor.page.keyboard.press('Backspace'); }
        await editor.page.keyboard.type('integ');
        await editor.press('Enter');
        // With its center in the place of the double click
        expect(await added(editor)).toEqual([{ label: 'Integrator', x: 170, y: 230 }]);
        expect(await isOpen(editor)).toBe(false);
        expect((await editor.selection()).blocks).toEqual(['Integrator']);
        await editor.screenshot('search-inserted');
        await editor.press('Delete');
        expect(await added(editor)).toEqual([]);
    });

    test('the hidden blocks are shown from the bottom of the palette', async ({ editor }) => {
        await editor.open(scene(), { libraries, palette });
        const hidden = editor.page.locator('.block-palette-sidebar .block-palette-item--hidden');
        const checkbox = editor.page.locator('.block-palette-show-hidden');
        const box = (await checkbox.boundingBox())!;
        const list = (await editor.page.locator('.block-palette-sections').boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(list.y + list.height);
        expect(box.y + box.height).toBeLessThanOrEqual(editor.page.viewportSize()!.height);
        await expect(hidden).toHaveCount(0);
        await checkbox.click();
        await expect(hidden).toHaveCount(1);
        await editor.page.screenshot({ path: `${IMAGES}/palette-hidden.png` });
    });

    test('a click inserts a block, looking for it by hand', async ({ editor }) => {
        await open(editor, { x: 203, y: 258 });
        const search = editor.page.locator('.block-search');
        await search.getByText('Basic (5)').click();
        await search.getByText('Sources (2)').click();
        expect(await shown(editor)).toEqual({ sections: ['+Basic (5)', '+Sources (2)', '-Math (1)', '-Continuous (1)', '-Sinks (1)', '-Filters (2)'], blocks: ['Constant', 'Step'] });
        await editor.screenshot('search-by-hand');
        // The text can still be written, and the sections opened by hand stay
        await editor.page.keyboard.type('t');
        expect(await shown(editor)).toEqual({ sections: ['+Basic (3)', '+Sources (2)', '-Continuous (1)', '+Filters (2)'], blocks: ['Constant', 'Step', 'LowPassFilter', 'HighPassFilter'] });
        await search.getByText('Step', { exact: true }).last().click();
        await editor.settle();
        expect(await added(editor)).toEqual([{ label: 'Step', x: 170, y: 230 }]);
    });

    test('Escape or a click outside cancel it', async ({ editor }) => {
        await open(editor);
        await editor.click({ x: 70, y: 115 });
        expect([await isOpen(editor), (await editor.selection()).blocks]).toEqual([false, ['A']]);
        await editor.doubleClick({ x: 200, y: 260 });
        await editor.page.keyboard.type('gain');
        await editor.press('Escape');
        expect(await isOpen(editor)).toBe(false);
        await editor.press('Enter');
        // Again in another place, without the previous text
        await editor.doubleClick({ x: 300, y: 260 });
        expect((await shown(editor)).sections).toHaveLength(2);
        expect(await editor.messages('updateJson')).toEqual([]);
    });

    test('its keys are not for the diagram', async ({ editor }) => {
        await open(editor);
        await editor.page.keyboard.type('gain');
        for (const key of ['Control+a', 'Control+c', 'Delete', 'Control+v', 'Control+x']) { await editor.page.keyboard.press(key); }
        await editor.settle();
        expect((await editor.selection()).blocks).toEqual([]);
        expect(await editor.messages('updateJson')).toEqual([]);
    });

    test('only opens on an empty place', async ({ editor }) => {
        await open(editor, { x: 70, y: 115 });
        expect(await isOpen(editor)).toBe(false);
        await editor.doubleClick({ x: 250, y: 130 });
        expect(await isOpen(editor)).toBe(false);
    });

    test('next to a link the block is inserted in it, as when it is dropped there', async ({ editor }) => {
        await open(editor, { x: 250, y: 136 });
        await editor.page.keyboard.type('gain');
        await editor.press('Enter');
        expect(await added(editor)).toEqual([{ label: 'Gain', x: 220, y: 100 }]);
        const id = (await editor.json()).blocks![2].id;
        expect(connections(await editor.json())).toEqual([`A:0 > ${id}:0`, `${id}:0 > B:0`].sort());
    });

    test('from the menu, and next to the border of the page', async ({ editor }) => {
        await editor.open(scene(), { libraries, palette });
        await editor.rightClick({ x: 200, y: 260 }, 'Add block...');
        await editor.page.keyboard.type('scope');
        await editor.press('Enter');
        expect(await added(editor)).toEqual([{ label: 'Scope', x: 170, y: 230 }]);
        const area = (await editor.page.locator('.canvas-container').boundingBox())!;
        await editor.page.mouse.dblclick(area.x + area.width - 5, area.y + area.height - 5);
        // With everything open it has its maximum height
        for (const name of ['Filters (2)', 'Basic (5)', 'Sources (2)', 'Math (1)', 'Continuous (1)']) { await editor.page.locator('.block-search').getByText(name).click(); }
        const box = (await editor.page.locator('.block-search').boundingBox())!;
        expect(box.height).toBe(340);
        const { width, height } = editor.page.viewportSize()!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
    });
});
