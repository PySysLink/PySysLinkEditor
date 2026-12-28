// Cases without a defined behaviour yet. The screenshots show what happens now, and here it is only checked that the links are valid.
import { expect } from '@playwright/test';
import { test } from '../support/Editor';
import { at, block, diagram, from, h, link, to, v } from '../support/diagram';
import { linkProblems } from '../support/geometry';
import { everything, twoBlocks } from './scenes';

test.afterEach(async ({ editor }) => {
    expect(editor.errors).toEqual([]);
    expect(linkProblems(await editor.json())).toEqual([]);
});

test('Q1 a target dropped on a segment of another link', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100), block('B', 500, 100), block('E', 100, 250)], [
        link('L', from('A'), h(130, to('B'))), link('M', from('E'), h(280, at(250, 280))),
    ]));
    await editor.drag({ x: 243, y: 280 }, { x: 343, y: 130 });
    await editor.screenshot('q1-target-on-segment');
});

test('Q2 a second link dropped on an occupied input port', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100), block('B', 500, 100), block('E', 100, 250)], [
        link('L', from('A'), h(130, to('B'))), link('M', from('E'), h(280, at(250, 280))),
    ]));
    await editor.drag({ x: 243, y: 280 }, { x: 493, y: 130 });
    await editor.screenshot('q2-occupied-port');
});

test('Q3 a link that enters from the back of the block', async ({ editor }) => {
    await editor.open(diagram([block('A', 300, 100), block('B', 150, 220), block('C', 450, 220)], [link('L', from('A'), h(130, at(420, 130)))]));
    await editor.drag({ x: 413, y: 130 }, { x: 143, y: 250 });
    await editor.screenshot('q3-from-the-back');
});

test('Q4 only one block is rotated', async ({ editor }) => {
    await editor.open(twoBlocks());
    await editor.click({ x: 420, y: 215 });
    await editor.screenshot('q4-1-before');
    await editor.rotate();
    await editor.screenshot('q4-2-rotated');
    await editor.drag({ x: 120, y: 115 }, { x: 120, y: 125 });
    await editor.screenshot('q4-3-after-moving-the-other-block');
});

test('Q5 after rotating several blocks they can be off the grid', async ({ editor }) => {
    await editor.open(everything());
    await editor.selectAll();
    await editor.rotate();
    const places = (await editor.json()).blocks!.map(({ id, x, y }) => `${id} ${x},${y}`).join('  ');
    test.info().annotations.push({ type: 'places', description: places });
    console.log(`Q5: ${places}`);
    await editor.screenshot('q5-off-the-grid');
});

test('Q6 a block moved to the other side of its link', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100), block('B', 400, 200)], [link('L', from('A'), h(130, v(280, h(230, to('B')))))]));
    await editor.screenshot('q6-1-before');
    await editor.drag({ x: 420, y: 215 }, { x: 120, y: 295 });
    await editor.screenshot('q6-2-after');
});
