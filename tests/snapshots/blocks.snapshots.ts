// The image of each block, for the block reference of the documentation
import { expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { IMAGES, test } from './SnapshotEditor';

/** Around the block and its ports, in pixels */
const MARGIN = 5;
/** The blocks are captured in several pages at the same time */
const PARTS = 4;

for (let part = 0; part < PARTS; part++) {
    test(`blocks, part ${part + 1} of ${PARTS}`, async ({ editor }) => {
        await editor.openNew();
        const { page } = editor;
        await page.locator('.block-palette-show-hidden').click();
        await page.addStyleTag({ content: '.canvas-grid, .canvas .block-label { visibility: hidden; }' });

        const types = await page.locator('.block-palette-item').evaluateAll(items => items.map(item => item.getAttribute('title')!));
        expect(types.length).toBeGreaterThan(60);
        for (const type of [...new Set(types)].filter((_, i) => i % PARTS === part)) {
            await editor.addBlock(type, -200, -20);
            const block = page.locator('.canvas .block, .canvas .subsystem');
            await expect(block).toHaveCount(1);
            await editor.selectNothing();
            const box = await block.evaluate(element => {
                const parts = [element, ...element.querySelectorAll('.input-port, .output-port, .port-label')];
                const boxes = parts.map(item => item.getBoundingClientRect()).filter(({ width }) => width > 0);
                const [x, y] = [Math.min(...boxes.map(item => item.left)), Math.min(...boxes.map(item => item.top))];
                return { x, y, width: Math.max(...boxes.map(item => item.right)) - x, height: Math.max(...boxes.map(item => item.bottom)) - y };
            });
            const file = path.join(IMAGES, 'blocks', `${type}.png`);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            await page.screenshot({ path: file, clip: {
                x: box.x - MARGIN, y: box.y - MARGIN, width: box.width + 2 * MARGIN, height: box.height + 2 * MARGIN,
            } });
            await block.click();
            await page.keyboard.press('Delete');
            await expect(block).toHaveCount(0);
        }
    });
}
