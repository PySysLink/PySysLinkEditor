// The names of the links, and the labels of the ports
import { expect } from '@playwright/test';
import { LinkNamePosition } from '../../shared/Link';
import { JsonData } from '../../shared/JsonTypes';
import { block, diagram, from, h, link, to, v } from '../support/diagram';
import { Editor, IMAGES, test } from '../support/Editor';
import { linkProblems } from '../support/geometry';
import { everything, twoBlocks } from './scenes';

const EDITOR = '.link-name-editor';
const NAME = '.link-name:not(.link-name-editor)';

function named(json: JsonData, id: string, name: string, namePosition?: LinkNamePosition): JsonData {
    return { ...json, links: json.links!.map(item => item.id === id ? { ...item, name, namePosition } : item) };
}
const nameOf = async (editor: Editor, id = 'L') => {
    const { name, namePosition } = (await editor.saved()).links!.find(item => item.id === id)!;
    return { name, namePosition };
};
const box = async (editor: Editor, selector = NAME) => (await editor.page.locator(selector).first().boundingBox())!;

test.beforeEach(async ({ context }) => context.grantPermissions(['clipboard-read', 'clipboard-write']));
test.afterEach(async ({ editor }) => {
    expect(editor.errors).toEqual([]);
    expect(linkProblems(await editor.json())).toEqual([]);
});

test('is written with a double click, in the nearest place', async ({ editor }) => {
    await editor.open(twoBlocks());
    await editor.doubleClick({ x: 281, y: 185 });
    await expect(editor.page.locator(EDITOR)).toBeFocused();
    // The keys are for the text: also the ones that change the diagram
    await editor.page.keyboard.type('speedd');
    await editor.press('Backspace');
    await editor.press('Delete');
    // It fits the text, whose width depends on the font. By default, an input has space for 20 characters
    const defaultWidth = await editor.page.locator(EDITOR).evaluate((input: HTMLInputElement) => {
        const { size } = input;
        input.size = 20;
        const { width } = input.getBoundingClientRect();
        input.size = size;
        return width;
    });
    expect((await box(editor, EDITOR)).width).toBeLessThan(0.75 * defaultWidth);
    await editor.page.screenshot({ path: `${IMAGES}/link-name-editing.png` });
    await editor.press('Enter');
    await expect(editor.page.locator(EDITOR)).toHaveCount(0);
    expect(await nameOf(editor)).toEqual({ name: 'speed', namePosition: { place: 'middle', segmentId: 'L_01', side: 'after' } });
    await expect(editor.page.locator(NAME)).toHaveText('speed');
    const place = await editor.toScreen({ x: 286, y: 180 });
    const { x, y, height } = await box(editor);
    expect(Math.abs(x - place.x)).toBeLessThan(1);
    expect(Math.abs(y + height / 2 - place.y)).toBeLessThan(1);
    expect(await editor.messages('updateJson'), 'undone in one step').toHaveLength(1);
});

test('is changed in its place, cancelled with Escape, accepted with a click outside, and removed if it is empty', async ({ editor }) => {
    const position: LinkNamePosition = { place: 'source', side: 'after' };
    await editor.open(named(twoBlocks(), 'L', 'speed', position));
    const start = await box(editor);
    for (const [text, finish, expected] of [
        ['other', () => editor.press('Escape'), 'speed'],
        ['new', () => editor.click({ x: 180, y: 300 }), 'new'],
        ['last', () => editor.click({ x: 120, y: 115 }), 'last'],
    ] as [string, () => Promise<void>, string][]) {
        await editor.doubleClick({ x: 340, y: 230 });
        await expect(editor.page.locator(EDITOR)).toHaveCount(1);
        const { x, y } = await box(editor, EDITOR);
        expect([Math.abs(x - start.x) < 3, Math.abs(y - start.y) < 3]).toEqual([true, true]);
        await editor.page.keyboard.type(text);
        await finish();
        await expect(editor.page.locator(EDITOR)).toHaveCount(0);
        expect(await nameOf(editor)).toEqual({ name: expected, namePosition: position });
    }
    await editor.page.locator(NAME).dblclick();
    await editor.press('Backspace');
    await editor.press('Enter');
    await expect(editor.page.locator(NAME)).toHaveCount(0);
    expect((await nameOf(editor)).name).toBe('');
});

test('is still edited after an update of the diagram', async ({ editor }) => {
    await editor.open(twoBlocks(), { replyDelay: 400 });
    // The answer to this movement comes with the text half written
    await editor.page.keyboard.press('Control+a');
    await editor.click({ x: 120, y: 115 });
    const [a, b] = [await editor.toScreen({ x: 120, y: 115 }), await editor.toScreen({ x: 120, y: 85 })];
    await editor.page.mouse.move(a.x, a.y);
    await editor.page.mouse.down();
    await editor.page.mouse.move(b.x, b.y, { steps: 5 });
    await editor.page.mouse.up();
    const place = await editor.toScreen({ x: 280, y: 200 });
    await editor.page.mouse.dblclick(place.x, place.y);
    await editor.page.keyboard.type('spe');
    await editor.settle();
    await editor.page.keyboard.type('ed');
    await editor.press('Enter');
    expect((await nameOf(editor)).name).toBe('speed');
});

test('is dragged only to its places', async ({ editor }) => {
    await editor.open(named(twoBlocks(), 'L', 'speed', { place: 'middle', segmentId: 'L_00', side: 'before' }));
    const start = { x: 220, y: 118 };
    await editor.drag(start, { x: 390, y: 260 }, { beforeDrop: async () => {
        // Both sides of 3 segments, the source and the target
        await expect(editor.page.locator('.link-name-place')).toHaveCount(10);
        await editor.page.screenshot({ path: `${IMAGES}/link-name-dragging.png` });
    } });
    await expect(editor.page.locator('.link-name-place')).toHaveCount(0);
    const target = { place: 'target', segmentId: 'L_02', side: 'after' };
    expect(await nameOf(editor)).toEqual({ name: 'speed', namePosition: target });
    expect(await editor.selection()).toMatchObject({ blocks: [], segments: 3 });

    // Escape leaves it where it was
    const before = await box(editor);
    await editor.drag({ x: 380, y: 242 }, { x: 200, y: 100 }, { beforeDrop: () => editor.press('Escape') });
    expect(await nameOf(editor)).toEqual({ name: 'speed', namePosition: target });
    expect(await box(editor)).toEqual(before);
    expect(await editor.messages('updateJson'), 'undone in one step').toHaveLength(1);
});

test('selects its link, and has its menu', async ({ editor }) => {
    await editor.open(named(everything(), 'L', 'speed', { place: 'middle', segmentId: 'L_00', side: 'before' }));
    await editor.click({ x: 420, y: 115 });
    await editor.page.locator(NAME).click();
    expect(await editor.selection()).toMatchObject({ blocks: [], segments: 4, nodes: 6 });
    await editor.click({ x: 420, y: 115 });
    await editor.page.locator(NAME).click({ modifiers: ['Shift'] });
    expect(await editor.selection()).toMatchObject({ blocks: ['B'], segments: 4 });
    await editor.press('Escape');
    await editor.page.locator(NAME).click({ button: 'right' });
    expect(await editor.menu()).toEqual(expect.arrayContaining(['Copy', 'Delete', 'Rename link', 'Select whole link']));
    await editor.press('Escape');

    await editor.click({ x: 180, y: 260 });
    await editor.rightClick({ x: 330, y: 130 }, 'Select whole link');
    expect(await editor.selection()).toMatchObject({ segments: 4 });
    await editor.click({ x: 180, y: 260 });
    await editor.rightClick({ x: 500, y: 130 }, 'Name link');
    await expect(editor.page.locator(EDITOR)).toBeFocused();
    await editor.page.keyboard.type('torque');
    await editor.press('Enter');
    expect((await nameOf(editor, 'M')).name).toBe('torque');
});

test('is copied with its link, and removed with it', async ({ editor }) => {
    await editor.open(named(twoBlocks(), 'L', 'speed', { place: 'middle', segmentId: 'L_01', side: 'after' }));
    await editor.selectAll();
    await editor.press('Control+d');
    await expect(editor.page.locator(NAME)).toHaveCount(2);
    const copy = (await editor.json()).links!.find(({ id }) => id !== 'L')!;
    expect(copy.name).toBe('speed');
    expect(copy.namePosition).toEqual({ place: 'middle', segmentId: copy.segmentNode.children[0].id, side: 'after' });
    await editor.press('Delete');
    await expect(editor.page.locator(NAME)).toHaveCount(1);
});

test('follows its link while a block is dragged, and has equations', async ({ editor }) => {
    await editor.open(named(twoBlocks(), 'L', '$\\dot{x}_1$ (rad/s)', { place: 'middle', segmentId: 'L_02', side: 'before' }));
    await expect(editor.page.locator(`${NAME} .katex`)).toHaveCount(1);
    await expect(editor.page.locator('.katex-error')).toHaveCount(0);
    const start = await box(editor);
    await editor.drag({ x: 420, y: 215 }, { x: 420, y: 275 }, { beforeDrop: async () => {
        await editor.page.waitForTimeout(50);
        const { y } = await box(editor);
        const zoom = (await editor.toScreen({ x: 1, y: 0 })).x - (await editor.toScreen({ x: 0, y: 0 })).x;
        expect(Math.abs(y - start.y - 60 * zoom)).toBeLessThan(2);
    } });
    await editor.page.screenshot({ path: `${IMAGES}/link-name-equation.png` });
});

test('the ports only show the labels that they have, and their number and type are in the tooltip', async ({ editor }) => {
    const adder = block('Add', 300, 100, { inputs: 2 });
    adder.blockRenderInformation!.input_port_labels = ['+', '−'];
    const json = diagram([block('A', 100, 100, { outputs: 2 }), adder], [
        link('L', from('A'), h(120, to('Add'))), link('M', from('A', 1), h(140, v(220, h(140, to('Add', 1))))),
    ]);
    await editor.open(named(json, 'L', 'x', { place: 'target', segmentId: 'L_00', side: 'before' }));
    const texts = await editor.page.locator('.port-label').allTextContents();
    expect(texts.filter(text => text)).toEqual(['+', '−']);
    const titles = await editor.page.locator('[title^="Input"], [title^="Output"]').evaluateAll(ports => ports.map(port => port.getAttribute('title')));
    expect(titles.some(title => title!.startsWith('Input 2: −'))).toBe(true);
    expect(titles.some(title => title!.startsWith('Output 2'))).toBe(true);
    await editor.page.screenshot({ path: `${IMAGES}/port-labels.png` });
});
