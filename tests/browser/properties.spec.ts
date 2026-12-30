// The window with the properties of a block, that is also the one of the mask of a submodel
import { expect } from '@playwright/test';
import { BlockProperty } from '../../shared/JsonTypes';
import { block } from '../support/diagram';
import { IMAGES } from '../support/Editor';
import { test } from '../support/PropertiesWindow';

const create = (properties: Record<string, BlockProperty>) => ({ ...block('A', 10, 20), properties });
const code = (value: string, language: string): BlockProperty => ({ type: 'code', value, metadata: { language } });

test('an option can be an expression', async ({ properties }) => {
    const metadata = { options: ['euler', { label: 'Runge-Kutta', value: 'rk4' }] };
    await properties.open(create({
        method: { type: 'enum', value: 'rk4', metadata }, computed: { type: 'enum', value: '${name}', metadata }, old: { type: 'enum', value: 'removed', metadata },
    }));
    expect(await properties.apply()).toEqual({ method: 'rk4', computed: '${name}', old: 'removed' });
    const method = properties.group('method');
    await expect(method.locator('input')).toBeHidden();
    await expect(properties.group('computed').locator('input')).toHaveValue('${name}');

    await method.locator('select').selectOption('Expression…');
    await properties.page.keyboard.type('solver');
    expect(await properties.apply()).toMatchObject({ method: '${solver}' });
    await method.locator('select').selectOption('euler');
    expect(await properties.apply()).toMatchObject({ method: 'euler' });
});

test('a boolean can be an expression', async ({ properties }) => {
    await properties.open(create({
        enabled: { type: 'bool', value: true }, computed: { type: 'bool', value: 'k > 1' },
        gain: { type: 'double', value: 2, metadata: { visibleWhen: { enabled: false } } },
    }));
    expect(await properties.apply()).toEqual({ enabled: true, computed: 'k > 1', gain: 2 });
    await expect(properties.group('gain')).toBeHidden();
    const enabled = properties.group('enabled');
    const middle = async (selector: string) => { const { y, height } = (await enabled.locator(selector).boundingBox())!; return y + height / 2; };
    expect(Math.abs(await middle('vscode-checkbox .icon') - await middle('.mode-button'))).toBeLessThan(1.5);
    await enabled.getByRole('button', { name: 'Edit as expression' }).click();
    await expect(enabled.locator('input:visible')).toHaveValue('True');
    await enabled.locator('[data-scalar-expression]').fill('not other');
    await expect(properties.group('gain')).toBeVisible(); // It can be false
    expect(await properties.apply()).toMatchObject({ enabled: 'not other' });
    await enabled.getByText('Edit as checkbox').click();
    await enabled.locator('vscode-checkbox').click();
    expect(await properties.apply()).toMatchObject({ enabled: false });
    await properties.page.screenshot({ path: `${IMAGES}/properties-expressions.png` });
});

test('a submodel shows its parameters when they change, and opens its file', async ({ properties }) => {
    const submodel = {
        ...create({ SubmodelPath: { type: 'file', value: '', metadata: { label: 'File' } } }), blockLibrary: 'subsystems_library', blockType: 'submodel',
    };
    await properties.open(submodel, {
        save: async saved => ({ ...saved, properties: { ...saved.properties, k: { type: 'double', value: 3 } } }),
    });
    await properties.group('SubmodelPath').locator('input').fill('pid.spslk');
    await properties.page.getByText('Open submodel').click();
    await expect.poll(() => properties.opened.map(({ properties }) => properties.SubmodelPath.value)).toEqual(['pid.spslk']);
    expect(await properties.apply()).toEqual({ SubmodelPath: 'pid.spslk' });
    await expect(properties.group('k').locator('input')).toHaveValue('3');
    await properties.page.screenshot({ path: `${IMAGES}/properties-submodel.png` });
    expect(await properties.apply()).toEqual({ SubmodelPath: 'pid.spslk', k: 3 });
});

test('the plot is drawn again when the items of a list or a matrix change', async ({ properties }) => {
    await properties.open(create({ list: { type: 'string[]', value: ['a', 'b'] }, matrix: { type: 'matrix<double>', value: [[1], [2]] } }), {
        requestHtml: async ({ properties }) => JSON.stringify([properties.list.value, properties.matrix.value]),
    });
    const plot = properties.page.locator('#plot-area');
    const click = (name: string, text: string) => properties.group(name).locator('vscode-button', { hasText: text }).first().click();
    await click('list', 'Remove');
    await expect(plot).toHaveText('[["b"],[[1],[2]]]');
    await click('list', 'Add item');
    await expect(plot).toHaveText('[["b",""],[[1],[2]]]');
    await click('matrix', 'Remove row');
    await expect(plot).toHaveText('[["b",""],[[2]]]');
    // The new numbers have to be written first
    for (const text of ['Add row', 'Add column']) {
        await click('matrix', text);
        await expect(properties.page.locator('#preview-status')).toContainText('Preview not updated');
    }
    // Only the ones that save the changes are blue
    expect(await properties.page.locator('#app vscode-button:not([secondary])').allTextContents()).toEqual(['Cancel', 'Apply', 'Apply & Close']);
});

test('any column of a matrix can be removed, except the only one', async ({ properties }) => {
    const wide = Array.from({ length: 14 }, (_, i) => i);
    await properties.open(create({ m: { type: 'matrix<double>', value: [[1, 2, 3], [4, 5, 6]] }, wide: { type: 'matrix<double>', value: [wide] } }), {
        requestHtml: async ({ properties }) => JSON.stringify(properties.m.value),
    });
    const plot = properties.page.locator('#plot-area');
    const buttons = properties.group('m').locator('.matrix-columns vscode-button');
    // Each button is under its column, also if they do not fit in the window
    for (const name of ['m', 'wide']) {
        const [cells, places] = await Promise.all(['.matrix-row:first-child > input', '.matrix-columns > vscode-button'].map(selector =>
            properties.group(name).locator(selector).evaluateAll(elements => elements.map(element => {
                const { x, width } = element.getBoundingClientRect();
                return [Math.round(x), Math.round(width)];
            }))));
        expect(places).toEqual(cells);
    }
    await properties.page.screenshot({ path: `${IMAGES}/properties-matrix.png` });

    await buttons.nth(1).click();
    await expect(plot).toHaveText('[[1,3],[4,6]]');
    await buttons.nth(0).click();
    await expect(plot).toHaveText('[[3],[6]]');
    await expect(buttons).toHaveCount(1);
    await expect(buttons).toHaveAttribute('disabled');

    await properties.group('m').getByText('Add column').click();
    await expect(buttons).toHaveCount(2);
    await buttons.nth(0).click();
    await properties.group('m').locator('.matrix-row input').first().fill('7');
    await properties.group('m').locator('.matrix-row input').last().fill('8');
    expect((await properties.apply()).m).toEqual([[7], [8]]);
});

test('the mask of a submodel is checked while it is edited', async ({ properties }) => {
    await properties.open(create({ mask: code('blockText: PID', 'yaml'), initialization_script: code('b = 2', 'python') }), {
        onlyProperties: true, previewLabel: 'Check mask', save: async () => undefined,
        requestHtml: async ({ properties }) => {
            if (properties.mask.value.includes('wrong')) { throw new Error('The mask is not valid'); }
            return `<table><tr><td>${properties.initialization_script.value}</td></tr></table>`;
        },
    });
    const { page } = properties;
    await expect(page.locator('#plot-area')).toHaveText('b = 2');
    await expect(page.locator('.block-information, #standard-label, .code-language-row:visible')).toHaveCount(0);

    const write = async (name: string, text: string) => {
        await properties.group(name).locator('.view-lines').click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type(text);
        await page.getByText('Check mask').click();
    };
    await write('initialization_script', '1');
    await expect(page.locator('#plot-area')).toHaveText('b = 21');
    await page.screenshot({ path: `${IMAGES}/properties-mask.png` });
    await write('mask', ' wrong');
    await expect(page.locator('#preview-status')).toContainText('The mask is not valid');
    // It can be saved to continue later
    expect(await properties.apply()).toEqual({ mask: 'blockText: PID wrong', initialization_script: 'b = 21' });
});

test('the form is shown before the plot, that does not replace a newer one', async ({ properties }) => {
    const answers: ((html: string) => void)[] = [];
    await properties.open(create({ gain: { type: 'double', value: 1 } }), {
        requestHtml: () => new Promise(resolve => answers.push(resolve)),
    });
    const plot = properties.page.locator('#plot-area');
    await expect(plot).toBeHidden();
    await properties.group('gain').locator('input').fill('2');
    await expect.poll(() => answers.length).toBe(2);
    answers[1]('<p>gain 2</p>');
    await expect(plot).toHaveText('gain 2');
    answers[0]('<p>gain 1</p>');
    await properties.page.waitForTimeout(100);
    await expect(plot).toHaveText('gain 2');
});

test('the plot is drawn again when the theme or the results change, with what is written in the form', async ({ properties }) => {
    let theme = 'light';
    await properties.open(create({ gain: { type: 'double', value: 1 } }), {
        requestHtml: async ({ properties }) => `<p>${theme} ${properties.gain.value}</p>`,
    });
    const plot = properties.page.locator('#plot-area');
    await expect(plot).toHaveText('light 1');
    await properties.group('gain').locator('input').fill('2');
    await expect(plot).toHaveText('light 2');
    theme = 'dark';
    await properties.page.evaluate(() => window.postMessage({ type: 'refreshBlockHTML' }, '*'));
    await expect(plot).toHaveText('dark 2');
});

test('the HTML of a block has the colors of the theme, and its figures a white page', async ({ properties }) => {
    // As the FMU blocks, with a figure
    const html = '<style>.info th, .info td { border: 1px solid #ccc; } .info th { background: #eee; }</style><div class="info"><h2>Motor</h2>'
        + '<table><tr><th>Variable</th><th>Unit</th></tr><tr><td>speed</td><td>rad/s</td></tr></table></div>'
        + '<svg width="200" height="80"><text x="10" y="40">A figure</text></svg>';
    await properties.open(create({ gain: { type: 'double', value: 2 } }), { requestHtml: async () => html });
    const { page } = properties;
    await page.evaluate(() => Object.entries({ foreground: '#cccccc', 'editor-background': '#1f1f1f', 'panel-border': '#2b2b2b', 'input-background': '#313131', 'input-foreground': '#cccccc' })
        .forEach(([name, value]) => document.documentElement.style.setProperty(`--vscode-${name}`, value)));
    const plot = page.locator('#plot-area');
    await page.screenshot({ path: `${IMAGES}/properties-html-dark.png` });
    await expect(plot.locator('h2')).toHaveCSS('color', 'rgb(204, 204, 204)');
    await expect(plot).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(plot.locator('th').first()).not.toHaveCSS('background-color', 'rgb(238, 238, 238)');
    await expect(plot.locator('svg')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});
