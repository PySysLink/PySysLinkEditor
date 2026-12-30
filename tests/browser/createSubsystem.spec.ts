// Moving the selection to a new subsystem
import { expect } from '@playwright/test';
import { JsonData } from '../../shared/JsonTypes';
import { block, diagram, from, h, link, to, v } from '../support/diagram';
import { IMAGES, test } from '../support/Editor';
import { connections, linkProblems } from '../support/geometry';

const createType = (name: string, inputs: number, outputs: number, width: number, height: number, configuration: object, shape: string) => {
    const { blockRenderInformation } = block(name, 0, 0, { inputs, outputs });
    return {
        name, inputPortNumber: inputs, outputPortNumber: outputs, inputPortTypes: [], outputPortTypes: [], configurationValues: configuration,
        previewRenderInformation: {
            ...blockRenderInformation, shape, text: name, default_width: width, default_height: height, max_width: 500, max_height: 260, width: undefined, height: undefined
        },
    };
};
const index = { PortIndex: { name: 'PortIndex', type: 'int', defaultValue: 0 } };
const tag = { Tag: { name: 'Tag', type: 'string', defaultValue: 'S1' } };
const libraries = [
    { name: 'subsystems_library', pluginType: 'systemLibrary', blockTypes: [
        createType('input_port', 0, 1, 140, 60, index, 'circle'), createType('output_port', 1, 0, 140, 60, index, 'circle'),
        createType('subsystem', 0, 0, 220, 120, {}, 'square'),
    ] },
    { name: 'routing_library', pluginType: 'highLevelBlockLibrary', blockTypes: [
        createType('goto', 1, 0, 100, 40, tag, 'tag'), createType('from', 0, 1, 100, 40, tag, 'tag'),
    ] },
];

/** A control loop, with a scope for the reference and the speed */
const loop = (): JsonData => {
    const named = (label: string, ...options: Parameters<typeof block>) => ({ ...block(...options), label });
    return diagram([
        named('reference', 'R', -300, 100), named('error', 'E', -160, 100, { inputs: 2 }), named('Kp', 'P', 0, 40), named('Ki', 'I', 0, 160),
        named('integrator', 'N', 100, 160), named('sum', 'S', 220, 100, { inputs: 2 }), named('motor', 'M', 380, 90, { width: 100, height: 80 }),
        named('sensor', 'F', 160, 300, { rotation: 180 }), named('scope', 'X', 560, 100, { inputs: 2 }),
    ], [
        link('ref', from('R'), h(130, v(-190, h(120, to('E', 0))), v(-200, h(0, v(530, h(120, to('X', 0))))))),
        link('err', from('E'), h(130, v(-50, h(70, to('P'))), v(-50, h(190, to('I'))))),
        link('p', from('P'), h(70, v(190, h(120, to('S', 0))))), link('i', from('I'), h(190, to('N'))),
        link('n', from('N'), h(190, v(190, h(140, to('S', 1))))), link('u', from('S'), h(130, to('M'))),
        link('y', from('M'), h(130, h(130, v(530, h(140, to('X', 1)))), v(510, h(330, to('F'))))),
        link('f', from('F'), h(330, v(-190, h(140, to('E', 1))))),
    ]);
};

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

test('the selection is moved to a subsystem in its place, that is selected', async ({ editor }) => {
    await editor.open(loop(), { libraries });
    await editor.page.screenshot({ path: `${IMAGES}/create-subsystem-before.png` });
    // From the menu of a selected block, so the others are still selected
    const controller = [[-130, 145], [30, 85], [30, 205], [130, 205], [250, 145]];
    for (const [i, [x, y]] of controller.entries()) {
        await editor.click({ x, y }, i > 0 ? ['Shift'] : []);
    }
    expect((await editor.selection()).blocks.sort()).toEqual(['Ki', 'Kp', 'error', 'integrator', 'sum']);
    await editor.rightClick({ x: 30, y: 85 }, 'Create subsystem from selection');
    await editor.settle();

    const json = await editor.json();
    const [subsystem] = json.subsystems!;
    expect(json.blocks!.map(({ id }) => id)).toEqual(['R', 'M', 'F', 'X']);
    expect(subsystem.jsonData.blocks!.map(({ label }) => label)).toEqual(
        ['error', 'Kp', 'Ki', 'integrator', 'sum', 'reference', 'sensor', 'sum']
    );
    const id = subsystem.id;
    expect(connections(json)).toEqual([`F:0 > ${id}:1`, 'M:0 > F:0', 'M:0 > X:1', `R:0 > ${id}:0`, 'R:0 > X:0', `${id}:0 > M:0`].sort());
    expect([linkProblems(json), linkProblems(subsystem.jsonData)]).toEqual([[], []]);
    expect(await editor.saved()).toMatchObject({ subsystems: [{ id, inputPorts: 2, outputPorts: 1 }] });
    await expect(editor.page.locator('.subsystem-visual.selected, .subsystem.selected').first()).toBeVisible();
    await editor.page.screenshot({ path: `${IMAGES}/create-subsystem-after.png` });
    await editor.open({ ...subsystem.jsonData, version: 100 }, { libraries });
    await editor.page.screenshot({ path: `${IMAGES}/create-subsystem-inside.png` });
});

test('Ctrl+G does the same, in only one change', async ({ editor }) => {
    await editor.open(loop(), { libraries });
    await editor.click({ x: 190, y: 345 });
    await editor.press('Control+g');
    await editor.settle();
    expect((await editor.json()).subsystems).toHaveLength(1);
    expect(await editor.messages('updateJson')).toHaveLength(1);
    await editor.page.screenshot({ path: `${IMAGES}/create-subsystem-rotated.png` });
    expect(linkProblems(await editor.json())).toEqual([]);
});

test('it needs some elements, and the blocks of the ports', async ({ editor }) => {
    await editor.open(loop(), { libraries });
    await editor.press('Control+g');
    await editor.click({ x: 330, y: 130 });
    await editor.press('Control+g');
    expect((await editor.json()).subsystems).toEqual([]);
    await editor.open(loop());
    await editor.rightClick({ x: 30, y: 85 });
    expect(await editor.menu()).not.toContain('Create subsystem from selection');
    await editor.press('Escape');
    await editor.press('Control+g');
    expect(await editor.messages('updateJson')).toEqual([]);
});
