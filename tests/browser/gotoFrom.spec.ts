// The goto and from blocks, and their shape
import { expect } from '@playwright/test';
import { BlockShape, Rotation } from '../../shared/JsonTypes';
import { block, BlockOptions, diagram, from, h, link, to } from '../support/diagram';
import { IMAGES, test } from '../support/Editor';

function routing(id: string, x: number, y: number, type: string, tag = id, options: BlockOptions = {}, shape: BlockShape = 'tag') {
    const ports = type === 'goto' ? { inputs: 1, outputs: 0 } : { inputs: 0, outputs: 1 };
    const result = block(id, x, y, { ...ports, width: 100, height: 40, ...options });
    Object.assign(result.blockRenderInformation!, { shape, text: tag });
    return { ...result, blockLibrary: 'routing_library', blockType: type, properties: { Tag: { type: 'string', value: tag } } };
}

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

test('the ports are at the flat side of a goto and at the point of a from', async ({ editor }) => {
    const rotations: Rotation[] = [90, 180, 270];
    await editor.open(diagram([
        block('A', 0, 90), routing('speed', 200, 100, 'goto'), routing('f', 0, 200, 'from', 'speed'), block('B', 200, 190),
        ...rotations.map((rotation, i) => routing(`g${rotation}`, i * 130 - 50, 320, 'goto', 'speed', { rotation })),
        ...rotations.map((rotation, i) => routing(`f${rotation}`, i * 130 - 50, 440, 'from', 'speed', { rotation })),
        routing('big', 420, 60, 'goto', 'speed', { width: 200, height: 120 }), routing('long', 420, 220, 'goto', 'a_quite_long_name'),
        routing('small', 420, 300, 'goto', 'x', { width: 60, height: 20 }), routing('thin', 420, 350, 'goto', 'x', { width: 60, height: 160 }),
        routing('triangle', 560, 300, 'goto', 'k', {}, 'triangle'), routing('circle', 560, 380, 'goto', 'k', {}, 'circle'),
    ], [link('L', from('A'), h(120, to('speed'))), link('M', from('f'), h(220, to('B')))]));
    await editor.click({ x: 470, y: 120 });
    await editor.page.screenshot({ path: `${IMAGES}/goto-from.png` });

    // Each port touches the outline
    const gaps = await editor.page.evaluate(() => [...document.querySelectorAll('.block:has(.block--tag)')].flatMap(element => {
        const outline = element.querySelector<SVGPathElement>('.block-outline path')!;
        const toScreen = outline.getScreenCTM()!;
        const points = Array.from({ length: 400 }, (_, i) => outline.getPointAtLength(i / 400 * outline.getTotalLength()).matrixTransform(toScreen));
        return [...element.querySelectorAll('.input-port, .output-port')].map(port => {
            const { x, y, width, height } = port.getBoundingClientRect();
            return Math.min(...points.map(point => Math.hypot(point.x - x - width / 2, point.y - y - height / 2)));
        });
    }));
    expect(gaps).toHaveLength(12);
    expect(Math.max(...gaps)).toBeLessThan(8);
});

test('the shape follows the size of the block', async ({ editor }) => {
    await editor.open(diagram([routing('g', 100, 100, 'goto')], []));
    const outline = editor.page.locator('.block-outline');
    await expect(outline).toHaveAttribute('viewBox', '0 0 100 40');
    await editor.drag({ x: 200, y: 140 }, { x: 260, y: 180 });
    const { width, height } = (await editor.json()).blocks![0].blockRenderInformation!;
    expect(width).toBeGreaterThan(130);
    await expect(outline).toHaveAttribute('viewBox', `0 0 ${width} ${height}`);
});

test('the shape can change', async ({ editor }) => {
    await editor.open(diagram([routing('g', 100, 100, 'goto')], []));
    const classes = () => editor.page.locator('.block-visual').evaluate(element => [element.className, element.childElementCount]);
    const results = [await classes()];
    for (const [i, shape] of (['circle', 'triangle', 'square'] as const).entries()) {
        const json = { ...diagram([routing('g', 100, 100, 'goto', 'g', {}, shape)], []), version: 50 + i };
        await editor.page.evaluate(json => window.postMessage({ type: 'update', json, subsystemIds: [] }, '*'), json);
        await editor.settle();
        results.push(await classes());
    }
    expect(results).toEqual([
        ['block-visual block--tag', 1], ['block-visual block--circle', 0], ['block-visual block--triangle', 1], ['block-visual block--square', 0],
    ]);
});

test('a new from has the tag of the new goto', async ({ editor }) => {
    const blockTypes = ['goto', 'from'].map(name => ({
        name, inputPortNumber: name === 'goto' ? 1 : 0, outputPortNumber: name === 'goto' ? 0 : 1, inputPortTypes: [], outputPortTypes: [],
        previewRenderInformation: { ...routing(name, 0, 0, name, 'S1').blockRenderInformation, default_width: 100, default_height: 40, width: undefined, height: undefined },
        configurationValues: { Tag: { name: 'Tag', type: 'string', defaultValue: 'S1' } },
    }));
    await editor.open(diagram([], []), { libraries: [{ name: 'routing_library', pluginType: 'highLevelBlockLibrary', blockTypes }] });
    for (const [index, name] of ['goto', 'goto', 'from', 'from'].entries()) {
        await editor.doubleClick({ x: 150 * index - 100, y: 100 });
        await editor.page.keyboard.type(name);
        await editor.press('Enter');
    }
    await editor.page.screenshot({ path: `${IMAGES}/goto-from-palette.png` });
    expect((await editor.json()).blocks!.map(({ blockType, properties }) => [blockType, properties.Tag.value]))
        .toEqual([['goto', 'S1'], ['goto', 'S2'], ['from', 'S2'], ['from', 'S1']]);
    await expect(editor.page.locator('.canvas .block-text')).toHaveText(['S1', 'S2', 'S2', 'S1']);
});
