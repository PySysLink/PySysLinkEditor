import { at, block, diagram, from, h, link, to, v } from '../support/diagram';

/** A (output 160,130) > B (input 400,230) */
export const twoBlocks = () => diagram([block('A', 100, 100), block('B', 400, 200)], [
    link('L', from('A'), h(130, v(280, h(230, to('B'))))),
]);

/** One of each: a link with a branch, a straight one, a rotated block and a loose link */
export const everything = () => diagram([
    block('A', 100, 100), block('B', 400, 100), block('C', 400, 250), block('D', 600, 100), block('R', 600, 250, { rotation: 90 }),
], [
    link('L', from('A'), h(130, h(130, to('B')), v(280, h(280, to('C'))))),
    link('M', from('B'), h(130, to('D'))),
    link('N', from('C'), h(280, v(520, h(220, v(630, to('R')))))),
    link('O', at(100, 330), h(330, v(220, h(370, at(300, 370))))),
]);

/** L1 has a free target at 300,130, and L2 a free source at 350,230 */
export const halves = () => diagram([block('A', 100, 100), block('B', 600, 200)], [
    link('L1', from('A'), h(130, at(300, 130))),
    link('L2', at(350, 230), h(230, to('B'))),
]);
