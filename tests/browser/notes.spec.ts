// The notes: blocks that only have a text, edited in place
import { expect } from '@playwright/test';
import { Rotation } from '../../shared/JsonTypes';
import { block, diagram, from, h, link, note, to } from '../support/diagram';
import { Editor, IMAGES, test } from '../support/Editor';

const getNotes = async (editor: Editor) => (await editor.json()).blocks!.filter(({ blockType }) => blockType === 'note');
const getTexts = async (editor: Editor) => (await getNotes(editor)).map(({ properties }) => properties.Text.value);
const box = async (editor: Editor, selector: string) => (await editor.page.locator(selector).boundingBox())!;

test.beforeEach(async ({ context }) => context.grantPermissions(['clipboard-read', 'clipboard-write']));
test.afterEach(async ({ editor }) => expect(editor.errors).toEqual([]));

test('shows a text with equations, without a name, in any rotation', async ({ editor }) => {
    const text = 'Speed of the motor, $\\dot{x} = -k x$\nSecond line\n$$\\frac{a}{b}$$';
    await editor.open(diagram([
        block('A', 40, 40), block('B', 180, 40), note('around', 20, 20, 'Behind the blocks', { width: 240, height: 120 }),
        ...([0, 90, 180, 270] as Rotation[]).map((rotation, i) => note(`n${rotation}`, 20 + (i % 2) * 260, 200 + Math.floor(i / 2) * 200, text, { rotation, width: 180, height: 140 })),
        note('selected', 320, 20, 'Selected'), note('empty', 320, 120, '', { height: 40 }),
    ], [link('L', from('A'), h(70, to('B')))]));
    await editor.click({ x: 400, y: 80 });
    await editor.page.screenshot({ path: `${IMAGES}/notes.png` });
    await expect(editor.page.locator('.note .katex-error, .note .block-label')).toHaveCount(0);
    await expect(editor.page.locator('.note .katex-display')).toHaveCount(4);
    // The text is horizontal, and it does not go out of the note
    const problems = await editor.page.locator('.note').evaluateAll(elements => elements.filter(element => {
        const content = element.querySelector('.block-content')!;
        const [outer, inner] = [element, content].map(item => item.getBoundingClientRect());
        const matrix = new DOMMatrix(getComputedStyle(element).transform).multiply(new DOMMatrix(getComputedStyle(content).transform));
        return Math.abs(matrix.a - 1) > 0.01 || (['x', 'y', 'width', 'height'] as const).some(name => Math.abs(outer[name] - inner[name]) > 1);
    }).length);
    expect(problems).toBe(0);
    // The blocks are over the note, so they can be selected
    await editor.click({ x: 70, y: 70 });
    expect((await editor.selection()).blocks).toEqual(['A']);
});

test('is edited with a double click', async ({ editor }) => {
    await editor.open(diagram([note('n', 100, 100, 'Old $x$')], []));
    const start = await editor.toScreen({ x: 200, y: 140 });
    await editor.page.mouse.dblclick(start.x, start.y);
    await expect(editor.page.locator('.note-editor')).toHaveValue('Old $x$');
    await editor.page.screenshot({ path: `${IMAGES}/notes-editing.png` });
    // The keys are for the text: also the ones that change the diagram
    await editor.page.keyboard.type('First $y^2$');
    await editor.press('Enter');
    await editor.page.keyboard.type('Second');
    await editor.press('Backspace');
    await editor.press('Delete');
    expect(await getTexts(editor)).toEqual(['Old $x$']);
    await editor.click({ x: 400, y: 400 });
    await expect(editor.page.locator('.note-editor')).toHaveCount(0);
    expect(await getTexts(editor)).toEqual(['First $y^2$\nSecon']);
    expect((await editor.saved()).blocks![0].properties.Text).toEqual({ type: 'multiline', value: 'First $y^2$\nSecon' });
    await expect(editor.page.locator('.note .katex')).toHaveCount(1);
    expect(await editor.messages('doubleClickOnBlock')).toEqual([]);
});

test('Escape cancels the edition, and Ctrl+Enter accepts it', async ({ editor }) => {
    await editor.open(diagram([note('n', 100, 100, 'Old')], []));
    for (const [key, expected] of [['Escape', 'Old'], ['Control+Enter', 'New']]) {
        await editor.rightClick({ x: 200, y: 140 }, 'Edit text');
        await editor.page.keyboard.type('New');
        await editor.press(key);
        await expect(editor.page.locator('.note-editor')).toHaveCount(0);
        await expect(editor.page.locator('.note .block-text')).toHaveText(expected);
        expect(await getTexts(editor)).toEqual([expected]);
    }
    // It can be empty, and written again
    for (const text of ['', 'Again']) {
        await editor.rightClick({ x: 200, y: 140 }, 'Edit text');
        await editor.press('Backspace');
        await editor.page.keyboard.type(text);
        await editor.press('Control+Enter');
        expect(await getTexts(editor)).toEqual([text]);
    }
});

for (const rotation of [0, 90, 180, 270] as Rotation[]) {
    test(`grows down to show all the text, rotated ${rotation} degrees`, async ({ editor }) => {
        await editor.open(diagram([note('n', 200, 200, 'Short', { rotation, width: 100, height: 100 })], []));
        const before = await box(editor, '.note');
        await editor.rightClick({ x: 250, y: 250 }, 'Edit text');
        for (let i = 0; i < 12; i++) {
            await editor.page.keyboard.type(`Line ${i}`);
            await editor.press('Enter');
        }
        await editor.press('Control+Enter');
        const after = await box(editor, '.note');
        expect(after.height).toBeGreaterThan(before.height * 1.5);
        for (const side of ['x', 'y', 'width'] as const) { expect(after[side]).toBeCloseTo(before[side], 0); }
        const { scrollHeight, clientHeight } = await editor.page.locator('.note .block-content').evaluate(({ scrollHeight, clientHeight }) => ({ scrollHeight, clientHeight }));
        expect(scrollHeight).toBeLessThanOrEqual(clientHeight);
    });
}

test('is moved, resized, copied, rotated and deleted as a block', async ({ editor }) => {
    await editor.open(diagram([note('n', 100, 100, 'Text')], []));
    await editor.drag({ x: 200, y: 140 }, { x: 240, y: 180 });
    expect((await getNotes(editor)).map(({ x, y }) => [x, y])).toEqual([[140, 140]]);
    await editor.drag({ x: 340, y: 220 }, { x: 400, y: 260 });
    const { width, height } = (await getNotes(editor))[0].blockRenderInformation!;
    expect(width).toBeGreaterThan(230);
    expect(height).toBeGreaterThan(100);
    await editor.press('Control+d');
    expect(await getTexts(editor)).toEqual(['Text', 'Text']);
    await editor.rotate();
    expect((await getNotes(editor)).map(({ rotation }) => rotation)).toEqual([0, 90]);
    await editor.press('Control+c');
    await editor.press('Control+v');
    expect(await getTexts(editor)).toEqual(['Text', 'Text', 'Text']);
    await editor.press('Delete');
    expect(await getTexts(editor)).toEqual(['Text', 'Text']);
});

test('the menu does not have the options of a block', async ({ editor }) => {
    await editor.open(diagram([note('n', 100, 100, 'Text')], []));
    await editor.rightClick({ x: 200, y: 140 });
    const items = await editor.menu();
    expect(items).toContain('Edit text');
    expect(items).not.toContain('Rename');
    expect(items).not.toContain('Open');
});

test('a note of the palette can be added', async ({ editor }) => {
    const text = 'Double click to edit. Equations are LaTeX: $e^{i\\pi} + 1 = 0$';
    const previewRenderInformation = { ...note('', 0, 0, text).blockRenderInformation!, width: undefined, height: undefined };
    const libraries = [{ name: 'annotations_library', pluginType: 'highLevelBlockLibrary', blockTypes: [{
        name: 'note', inputPortNumber: 0, outputPortNumber: 0, inputPortTypes: [], outputPortTypes: [], previewRenderInformation,
        configurationValues: { Text: { name: 'Text', type: 'multiline', defaultValue: text } },
    }] }];
    await editor.open(diagram([], []), { libraries });
    const place = await editor.toScreen({ x: 200, y: 200 });
    await editor.page.mouse.dblclick(place.x, place.y);
    await editor.page.keyboard.type('note');
    await editor.press('Enter');
    expect(await getTexts(editor)).toEqual([text]);
    await editor.page.screenshot({ path: `${IMAGES}/notes-palette.png` });
    const { scrollHeight, clientHeight } = await editor.page.locator('.note .block-content').evaluate(({ scrollHeight, clientHeight }) => ({ scrollHeight, clientHeight }));
    expect(scrollHeight).toBeLessThanOrEqual(clientHeight);
});
