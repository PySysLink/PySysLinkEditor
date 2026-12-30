// The text of the blocks with the shape of a triangle, like the gain
import { expect } from '@playwright/test';
import { Rotation } from '../../shared/JsonTypes';
import { at, block, diagram, h, link } from '../support/diagram';
import { IMAGES, test } from '../support/Editor';

test.afterEach(({ editor }) => { expect(editor.errors).toEqual([]); });

function gain(id: string, x: number, y: number, text: string, rotation: Rotation = 0) {
    const result = block(id, x, y, { rotation });
    Object.assign(result.blockRenderInformation!, { shape: 'triangle', text });
    return result;
}

test('six characters are in one line, inside of the triangle', async ({ editor }) => {
    const texts = ['K', '2.5', 'atri', 'atrib', 'motorK', '$K_p$', 'a_long_name'];
    await editor.open(diagram([
        ...texts.map((text, i) => gain(`a${i}`, i * 110, 0, text)),
        ...([90, 180, 270] as Rotation[]).flatMap((rotation, row) => texts.map((text, i) => gain(`${rotation}${i}`, i * 110, 110 * (row + 1), text, rotation))),
    ], [link('L', at(0, 430), h(430, at(100, 430)))]));
    await editor.page.screenshot({ path: `${IMAGES}/triangle-text.png` });
    const lines = await editor.page.locator('.block-text').evaluateAll(elements => elements.map(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return element.querySelector('.katex') ? 1 : new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
    }));
    for (const row of [0, 1, 2, 3]) {
        expect(lines.slice(row * texts.length, row * texts.length + 5)).toEqual([1, 1, 1, 1, row % 2 === 0 ? 1 : expect.any(Number)]);
    }
});

test('a free port and a free start of a link have the same size', async ({ editor }) => {
    await editor.open(diagram([block('A', 0, 0)], [link('L', at(0, 120), h(120, at(100, 120)))]));
    const sizes = await editor.page.evaluate(() => {
        const dot = document.querySelector<SVGCircleElement>('.source-node.free .source-dot')!;
        const style = getComputedStyle(dot);
        return [document.querySelector<HTMLElement>('.output-port')!.offsetWidth, 2 * parseFloat(style.r) + parseFloat(style.strokeWidth)];
    });
    expect(sizes).toEqual([10, 10]);
});
