// The page "First model" of the documentation. The steps are the ones of the page, so it is also checked that they work.
import { expect } from '@playwright/test';
import { connections, linkProblems } from '../support/geometry';
import { test } from './SnapshotEditor';

test('first model', async ({ editor }) => {
    await editor.openNew();
    await editor.snapshotWindow('first_model/empty_model');

    await editor.addBlock('Constant', -330, -50);
    await editor.addBlock('Adder', -190, -40, { drop: false });
    await editor.snapshotWindow('first_model/add_block');
    await editor.page.mouse.up();
    await editor.settle();
    await editor.addBlock('Gain', -60, -40);
    await editor.addBlock('Integrator', 80, -40);
    await editor.addBlock('scope', 230, -40);

    const adder = await editor.openBlock('Adder');
    await adder.property('Gains').locator('input:visible').nth(1).fill('-1');
    await adder.snapshot('first_model/adder');
    await adder.apply();
    await adder.close();
    const gain = await editor.openBlock('Gain');
    await gain.property('Gain').locator('input:visible').first().fill('2');
    await gain.apply();
    await gain.close();

    for (const [source, target] of [['Constant', 'Adder'], ['Adder', 'Gain'], ['Gain', 'Integrator'], ['Integrator', 'scope']]) {
        await editor.connect(source, target);
    }
    // The feedback is a branch of the link of the scope
    const output = await editor.getPort('Integrator', 'output');
    await editor.drag({ x: output.x + 27, y: output.y }, await editor.getPort('Adder', 'input', 1), { modifiers: ['Control'] });
    await editor.selectNothing();
    await editor.snapshotWindow('first_model/model');
    const json = await editor.json();
    const labels = new Map(json.blocks!.map(block => [block.id, block.label]));
    expect(linkProblems(json)).toEqual([]);
    expect(connections(json).map(text => text.replace(/\w+(?=:)/g, id => labels.get(id) ?? id)).sort()).toEqual([
        'Adder:0 > Gain:0', 'Constant:0 > Adder:0', 'Gain:0 > Integrator:0', 'Integrator:0 > Adder:1', 'Integrator:0 > scope:0',
    ]);

    editor.simulate();
    const scope = await editor.openBlock('scope');
    await scope.snapshotPlot('first_model/scope');
    await scope.close();

    await editor.write('init_script.py', 'time_constant = 0.4\n\nk = 1 / time_constant\n');
    await editor.write('simulation_options.yaml', 'StopTime: 5\n');
    const variable = await editor.openBlock('Gain');
    await variable.property('Gain').locator('input:visible').first().fill('k');
    await variable.snapshot('first_model/gain');
    await variable.apply();
    await variable.close();
    await editor.selectNothing();
    await editor.snapshotWindow('first_model/variables');
    editor.simulate();
    const result = await editor.openBlock('scope');
    await result.snapshotPlot('first_model/scope_variables');
    await result.close();
});
