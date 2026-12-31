// The pages of the examples of the documentation. The models are the ones of PySysLinkExamples.
import * as fs from 'fs';
import * as path from 'path';
import { expect } from '@playwright/test';
import { linkProblems } from '../support/geometry';
import { EXAMPLES, SnapshotEditor, test } from './SnapshotEditor';

async function snapshotProperties(editor: SnapshotEditor, block: string, name: string): Promise<void> {
    const window = await editor.openBlock(block);
    await window.snapshot(name);
    await window.close();
}

async function snapshotPlots(editor: SnapshotEditor, plots: Record<string, string>): Promise<void> {
    editor.simulate();
    for (const [scope, name] of Object.entries(plots)) {
        const window = await editor.openBlock(scope);
        await window.snapshotPlot(name);
        await window.close();
    }
}

/** The diagram of an example, the properties of some of its blocks, and the plots of its scopes */
function testExample(folder: string, properties: Record<string, string>, plots: Record<string, string>): void {
    test(folder, async ({ editor }) => {
        await editor.openCopy(folder);
        expect(linkProblems(await editor.json())).toEqual([]);
        await editor.snapshotDiagram(`${folder}/diagram`);
        for (const [block, name] of Object.entries(properties)) { await snapshotProperties(editor, block, `${folder}/${name}`); }
        await snapshotPlots(editor, Object.fromEntries(Object.entries(plots).map(([scope, name]) => [scope, `${folder}/${name}`])));
    });
}

// The model has five independent systems, that are found by one of their blocks
for (const [name, scopes] of Object.entries({
    integrator: { Ramp: 'integrator_plot' },
    three_integrators: { Oscillator: 'three_integrators_plot' },
    siso_system_feedback: { 'Feedback system': 'siso_system_feedback_plot' },
    mimo_system: { 'First output': 'mimo_system_first_output', 'Second output': 'mimo_system_second_output' },
    python_control: { 'Step response': 'python_control_plot' },
})) {
    test(`continuous systems, ${name}`, async ({ editor }) => {
        const folder = 'continuous_systems';
        await editor.openCopy('continuous_system', { labels: Object.keys(scopes) });
        expect(linkProblems(await editor.json())).toEqual([]);
        await editor.snapshotDiagram(`${folder}/${name}`);
        if (name === 'python_control') { await snapshotProperties(editor, 'Python Control', `${folder}/python_control_properties`); }
        await snapshotPlots(editor, Object.fromEntries(Object.entries(scopes).map(([scope, plot]) => [scope, `${folder}/${plot}`])));
    });
}

test('solvers, diagrams', async ({ editor }) => {
    await editor.openCopy('solvers');
    expect(linkProblems(await editor.json())).toEqual([]);
    await editor.snapshotDiagram('solvers_example/comparison_setup');
});

test('solvers, only one system', async ({ editor }) => {
    await editor.openCopy('solvers', { labels: ['Gain 1', 'Euler Forward'], exact: true });
    await editor.snapshotDiagram('solvers_example/system_diagram');
});

for (const [name, forward, backward] of [
    ['euler_forward_stable', 0.01, 0.01], ['euler_backward_stable', 0.01, 0.15], ['euler_comparison', 0.08, 0.08],
    ['euler_forward_edge', 0.1, 0.1], ['euler_forward_unstable', 0.102, 0.102],
] as const) {
    test(`solvers, ${name}`, async ({ editor }) => {
        await editor.openCopy('solvers');
        const steps = [forward, backward];
        const options = fs.readFileSync(path.join(EXAMPLES, 'solvers', 'simulation_options.yaml'), 'utf8');
        await editor.write('simulation_options.yaml', options.replace(/0\.08/g, () => String(steps.shift())));
        await snapshotPlots(editor, { 'Solutions': `solvers_example/${name}` });
    });
}

test('dc motor', async ({ editor }) => {
    await editor.openCopy('dc_motor');
    expect(linkProblems(await editor.json())).toEqual([]);
    await editor.snapshotDiagram('dc_motor/diagram');
    await snapshotProperties(editor, 'PID', 'dc_motor/pid');
    await snapshotPlots(editor, { Speed: 'dc_motor/speed', 'Voltage and current': 'dc_motor/voltage_and_current' });
    await editor.openSubsystem('Motor');
    await editor.snapshotDiagram('dc_motor/motor');
});

testExample('water_tanks', { Pump: 'pump' }, { Levels: 'levels', Flows: 'flows' });
testExample('signal_filter', { Filter: 'filter' }, { Signals: 'signals', 'Number of cycles': 'cycles' });
testExample('riccati_equation', {}, { Solution: 'solution', 'Gain K': 'gain' });
testExample('embedded_code', { Controller: 'controller' }, { 'Speed of the vehicle': 'speed', Control: 'control' });
testExample('rlc_circuit', { Circuit: 'circuit' }, { 'Voltage and current': 'voltage_and_current', Power: 'power' });
testExample('vhdl_filter', { Filter: 'filter' }, { Signals: 'signals' });
testExample('bouncing_ball', { Ball: 'ball' }, { 'Height and speed': 'height_and_speed', 'Total energy': 'energy' });
testExample('pid_submodel', { 'Small PID': 'pid_properties' }, { Temperatures: 'temperatures' });

test('submodel', async ({ editor }) => {
    await editor.openCopy('pid_submodel', { model: 'pid.spslk' });
    expect(linkProblems(await editor.json())).toEqual([]);
    await editor.snapshotWindow('pid_submodel/submodel');
    const mask = await editor.openMask();
    await mask.snapshot('pid_submodel/mask');
    await mask.close();
});

// PeakHold is a C++ block, that has to be built and installed with the engine. Its images are kept if it is not
const engine = (process.env.PATH ?? '').split(path.delimiter).find(folder => fs.existsSync(path.join(folder, 'PySysLinkBase')));
const cppBlocks = engine !== undefined && fs.existsSync(path.join(engine, '..', 'lib', 'pysyslink_plugins', 'my_cpp_blocks'));

for (const name of ['first_order', 'peak_hold']) {
    test(`custom blocks, ${name}`, async ({ editor }) => {
        test.skip(name === 'peak_hold' && !cppBlocks, 'The library my_cpp_blocks is not installed');
        await editor.openCopy('custom_blocks', { model: `${name}.pslk` });
        expect(linkProblems(await editor.json())).toEqual([]);
        await editor.snapshotDiagram(`custom_blocks/${name}_diagram`);
        await snapshotPlots(editor, { scope: `custom_blocks/${name}_plot` });
    });
}
