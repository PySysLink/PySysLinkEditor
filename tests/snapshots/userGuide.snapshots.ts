// The pages of the user guide of the documentation
import { expect } from '@playwright/test';
import { Point, connections, linkProblems } from '../support/geometry';
import { SnapshotEditor, test } from './SnapshotEditor';

/** The center of a block or a subsystem, in the diagram */
async function centerOf(editor: SnapshotEditor, label: string): Promise<Point> {
    const json = await editor.json();
    const block = [...json.blocks!, ...(json.subsystems ?? []) as any[]].find(item => item.label === label) as any;
    const { width, height, default_width, default_height } = block.blockRenderInformation ?? block.subsystemRenderInformation;
    return { x: block.x + (width ?? default_width) / 2, y: block.y + (height ?? default_height) / 2 };
}

async function setProperties(editor: SnapshotEditor, label: string, values: Record<string, string>): Promise<void> {
    const window = await editor.openBlock(label);
    for (const [name, value] of Object.entries(values)) {
        await window.property(name).locator('input:visible').first().fill(value);
    }
    await window.apply();
    await window.close();
}

/** Writes the name of the link that arrives to an input */
async function nameLink(editor: SnapshotEditor, target: string, input: number, name: string): Promise<void> {
    const { x, y } = await editor.getPort(target, 'input', input);
    await editor.doubleClick({ x: x - 40, y });
    await editor.page.keyboard.type(name);
    await editor.press('Enter');
}

test('search and menu', async ({ editor }) => {
    await editor.openCopy('getting_started');
    const gain = await centerOf(editor, 'Gain');
    await editor.rightClick(gain);
    await editor.page.waitForTimeout(200);
    await editor.snapshotWindow('user_guide/menu');
    await editor.selectNothing();

    await editor.doubleClick({ x: gain.x - 100, y: gain.y - 100 });
    await editor.page.keyboard.type('int');
    await editor.page.waitForTimeout(300);
    await editor.snapshotWindow('user_guide/search');
});

test('subsystem from the selection', async ({ editor }) => {
    await editor.openCopy('getting_started');
    await editor.click(await centerOf(editor, 'Adder'));
    await editor.click(await centerOf(editor, 'Gain'), ['Shift']);
    await editor.press('Control+g');
    const json = await editor.json();
    expect(json.subsystems).toHaveLength(1);
    expect(linkProblems(json)).toEqual([]);
    await editor.snapshotDiagram('user_guide/subsystem');
    await editor.openSubsystem((json.subsystems as any[])[0].label);
    await editor.selectNothing();
    await editor.snapshotWindow('user_guide/subsystem_inside');
});

test('expressions', async ({ editor }) => {
    await editor.openNew();
    await editor.write('init_script.py', 'm = 2.0\nc = 0.4\nk = 8.0\n');
    await editor.addBlock('StateSpace', 0, 0);
    const window = await editor.openBlock('StateSpace');
    for (const [name, value] of Object.entries({ A: '[[0, 1], [-k/m, -c/m]]', B: '[[0], [1/m]]', C: '[[1, 0]]', D: '[[0]]' })) {
        const property = window.property(name);
        const change = property.getByText('Edit as expression');
        if (await change.isVisible()) { await change.click(); }
        await property.locator('input:visible').first().fill(value);
    }
    await window.apply();
    await window.snapshot('user_guide/expressions');
    await window.close();

    await editor.addBlock('Gain', 0, 150);
    const gain = await editor.openBlock('Gain');
    await gain.property('Gain').locator('input:visible').first().fill('kp');
    await gain.apply();
    await gain.page.waitForTimeout(500);
    await gain.snapshot('user_guide/expression_error');
    await gain.close();
});

test('continuous and discrete signals', async ({ editor }) => {
    await editor.openNew();
    await editor.write('simulation_options.yaml', `StopTime: 2
SolversConfiguration:
  default:
    MaximumTimeStep[double]: 0.01
`);
    await editor.addBlock('SignalGenerator', -260, 0);
    await editor.addBlock('ContinuousToDiscrete', -60, 90);
    await editor.addBlock('scope', 260, 30);
    await setProperties(editor, 'SignalGenerator', { Frequency: '0.5' });
    await setProperties(editor, 'ContinuousToDiscrete', { DiscreteSampleTime: '0.2' });
    await setProperties(editor, 'scope', { InputPortNumber: '2' });
    await editor.connect('SignalGenerator', 'scope', 0);
    const source = await editor.getPort('SignalGenerator', 'output');
    await editor.drag({ x: source.x + 40, y: source.y }, await editor.getPort('ContinuousToDiscrete', 'input'), { modifiers: ['Control'] });
    await editor.connect('ContinuousToDiscrete', 'scope', 1);
    await nameLink(editor, 'scope', 0, 'input');
    await nameLink(editor, 'scope', 1, 'sampled');
    await editor.selectNothing();
    const json = await editor.json();
    expect(linkProblems(json)).toEqual([]);
    expect(connections(json)).toHaveLength(3);
    await editor.snapshotDiagram('user_guide/sampling');

    editor.simulate();
    const scope = await editor.openBlock('scope');
    await scope.snapshotPlot('user_guide/sampling_plot');
    await scope.property('CustomPlot').locator('vscode-checkbox').click();
    await scope.page.locator('.monaco-editor').first().click();
    await scope.page.keyboard.press('Control+a');
    await scope.page.keyboard.press('Delete');
    for (const line of [
        'continuous, discrete = signals',
        'plt.plot(continuous.time, continuous.values, label=continuous.label)',
        'plt.step(discrete.time, discrete.values, where="post", label=discrete.label)',
        'plt.legend()',
    ]) {
        await scope.page.keyboard.type(line);
        await scope.page.keyboard.press('Escape'); // The suggestions
        await scope.page.keyboard.press('Enter');
    }
    await scope.apply();
    await scope.page.waitForTimeout(2000); // The script is run in another process
    await scope.snapshotPlot('user_guide/custom_plot');
    const saved = (await editor.json()).blocks!.find(block => block.label === 'scope')!;
    expect(saved.properties!.PlotScript.value).toContain('label=discrete.label)\nplt.legend()');
    await scope.close();
});
