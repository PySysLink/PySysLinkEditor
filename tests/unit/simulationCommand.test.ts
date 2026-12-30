import { expect, test } from 'vitest';
import { getSimulationCommand } from '../../src/SimulationTerminalManager';

function environment(path: string, minor: number) {
    return { path, version: { major: 3, minor } } as Parameters<typeof getSimulationCommand>[0];
}

test('the simulation runs with the selected interpreter', () => {
    expect(getSimulationCommand(environment('/venv/bin/python', 14), '/my models/a.pslk', ['--verbose']))
        .toBe('/venv/bin/python -P -m pysyslink_toolkit.cli run --verbose "/my models/a.pslk"');
});

test('an interpreter with spaces in its path is quoted', () => {
    expect(getSimulationCommand(environment('/my envs/bin/python', 14), '/a.pslk', []))
        .toBe('"/my envs/bin/python" -P -m pysyslink_toolkit.cli run "/a.pslk"');
});

test('a Python older than 3.11 does not get the option it does not know', () => {
    expect(getSimulationCommand(environment('/venv/bin/python', 10), '/a.pslk', []))
        .toBe('/venv/bin/python -m pysyslink_toolkit.cli run "/a.pslk"');
});
