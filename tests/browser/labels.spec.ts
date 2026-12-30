// The names of the blocks and the subsystems, that have to be the same for both
import { expect } from '@playwright/test';
import { IMAGES, test } from '../support/Editor';
import { block, diagram, subsystem } from '../support/diagram';
import { Rotation } from '../../shared/JsonTypes';

test.afterEach(async ({ editor }) => expect(editor.errors).toEqual([]));

const ROTATIONS: Rotation[] = [0, 90, 180, 270];
const SIZE = { width: 120, height: 60 };

test('a subsystem has its name in the same place and with the same style as a block', async ({ editor }) => {
    await editor.open(diagram(
        ROTATIONS.map((rotation, i) => block(`Name ${i}`, 60 + 200 * i, 100, { ...SIZE, rotation })), [],
        ROTATIONS.map((rotation, i) => ({ ...subsystem(`Subsystem ${i}`, 60 + 200 * i, 350, { ...SIZE, rotation }), label: `Name ${i}` })),
    ));
    const labels = await editor.page.locator('.block-label').evaluateAll(elements => elements.map(element => {
        const label = element.getBoundingClientRect();
        const parent = element.parentElement!.getBoundingClientRect();
        const { color, opacity, fontSize, fontFamily, textAlign } = getComputedStyle(element);
        // The angle in the screen, 0 if it can be read
        const matrix = new DOMMatrix(getComputedStyle(element.parentElement!).transform).multiply(new DOMMatrix(getComputedStyle(element).transform));
        return {
            x: Math.round(label.x - parent.x), y: Math.round(label.y - parent.y), width: Math.round(label.width), height: Math.round(label.height),
            // Under it, or at its left if it is vertical
            isOutside: label.y >= parent.bottom || label.right <= parent.x, angle: Math.abs(Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI)),
            color, opacity, fontSize, fontFamily, textAlign,
        };
    }));
    await editor.page.screenshot({ path: `${IMAGES}/labels.png` });
    expect(labels).toHaveLength(8);
    expect(labels.slice(4)).toEqual(labels.slice(0, 4));
    expect(labels.every(({ isOutside, angle }) => isOutside && angle === 0)).toBe(true);
    // The name is only once
    expect(await editor.page.locator('.subsystem .block-text').count()).toBe(0);
});

test('a name can be a little wider than its block', async ({ editor }) => {
    const name = 'Speed controller';
    await editor.open(diagram(ROTATIONS.map((rotation, i) => ({ ...block(`B${i}`, 60 + 180 * i, 100, { width: 80, height: 80, rotation }), label: name })), [],
        [{ ...subsystem('S', 60, 300, { width: 80, height: 80 }), label: name }, { ...subsystem('T', 240, 300, { width: 80, height: 80 }), label: `${name} of the motor` }]));
    await editor.page.screenshot({ path: `${IMAGES}/labels-long.png` });
    const areCut = await editor.page.locator('.block-label').evaluateAll(labels => labels.map(label => label.scrollWidth > label.clientWidth));
    expect(areCut).toEqual([false, false, false, false, false, true]);
});

test('a short name is not wider than its block, so that it does not cover what is around', async ({ editor }) => {
    await editor.open(diagram(ROTATIONS.map((rotation, i) => block(`B${i}`, 60 + 180 * i, 100, { width: 80, height: 60, rotation })), []));
    const widths = await editor.page.locator('.block-label').evaluateAll(labels => labels.map(label => (label as HTMLElement).offsetWidth));
    expect(widths).toEqual(ROTATIONS.map(rotation => rotation % 180 === 0 ? 80 : 60));
});

test('the name of a subsystem is changed with a double click on it', async ({ editor }) => {
    await editor.open(diagram([], [], [subsystem('S', 100, 100), subsystem('T', 300, 100)]));
    const names = async () => (await editor.json()).subsystems!.map(({ label }) => label);
    const label = editor.page.locator('.subsystem .block-label').first();
    await label.dblclick();
    await editor.page.keyboard.type('Other');
    await editor.press('Escape');
    expect(await names()).toEqual(['S', 'T']);
    await expect(label).toHaveValue('S');

    await label.dblclick();
    // The keys are for the text, and not for the selected elements
    await editor.page.keyboard.type('Control');
    await editor.press('Backspace');
    await editor.press('Enter');
    expect(await names()).toEqual(['Contro', 'T']);
    expect((await editor.saved()).subsystems!.map(({ label }) => label)).toEqual(['Contro', 'T']);
    expect(await editor.messages('doubleClickOnSubsystem')).toEqual([]);
});

test('the buttons of the open subsystems have their names', async ({ editor }) => {
    const json = diagram([block('A', 100, 100)], []);
    await editor.open(json);
    const show = async (version: number, subsystemLabels: Record<string, string>) => {
        await editor.page.evaluate(message => window.postMessage(message, '*'), { type: 'update', json: { ...json, version }, subsystemIds: ['id1', 'id2', 'id3'], subsystemLabels });
        await editor.settle();
    };
    const buttons = editor.page.locator('.subsystem-navigation vscode-button');
    await show(50, { id1: 'Motor', id2: 'Motor', id3: 'Controller of the electrical motor of the left wheel' });
    await expect(buttons).toHaveText(['Go to root subsystem', 'Motor', 'Motor', 'Controller of the electrical motor of the left wheel']);
    await expect(buttons.last()).toHaveAttribute('title', 'Controller of the electrical motor of the left wheel');
    await editor.page.screenshot({ path: `${IMAGES}/subsystem-navigation.png` });
    await buttons.nth(2).click();
    expect(await editor.messages('goToSubsystem')).toEqual([{ type: 'goToSubsystem', subsystemId: 'id2' }]);
    // Only a name has changed, and not the diagram
    await show(50, { id1: 'Plant', id2: 'Motor', id3: 'Controller' });
    await expect(buttons).toHaveText(['Go to root subsystem', 'Plant', 'Motor', 'Controller']);
});
