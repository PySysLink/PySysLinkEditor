import { expect, test } from 'vitest';
import { getSimulationCommand } from '../../src/SimulationTerminalManager';

function environment(path: string, minor: number) {
    return { path, version: { major: 3, minor } } as Parameters<typeof getSimulationCommand>[0];
}

test('the simulation runs with the selected interpreter', () => {
    expect(getSimulationCommand(environment('/venv/bin/python', 14), '/my models/a.pslk', ['--verbose'], '/bin/bash'))
        .toBe('/venv/bin/python -P -m pysyslink_toolkit.cli run --verbose "/my models/a.pslk"');
});

test('an interpreter with spaces in its path is quoted', () => {
    expect(getSimulationCommand(environment('/my envs/bin/python', 14), '/a.pslk', [], '/bin/bash'))
        .toBe('"/my envs/bin/python" -P -m pysyslink_toolkit.cli run "/a.pslk"');
});

test('a Python older than 3.11 does not get the option it does not know', () => {
    expect(getSimulationCommand(environment('/venv/bin/python', 10), '/a.pslk', [], '/bin/bash'))
        .toBe('/venv/bin/python -m pysyslink_toolkit.cli run "/a.pslk"');
});

const PYTHON = 'C:\\venv\\Scripts\\python.exe';
const ACCENTED_PYTHON = 'C:\\Iñaki\\my venv\\python.exe';
const MODEL = "C:\\Iñaki\\My $models\\it's.pslk";

test.each(['C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', '/usr/bin/pwsh'])(
    'PowerShell runs a quoted interpreter, and does not replace its variables: %s', shell => {
        expect(getSimulationCommand(environment(PYTHON, 14), MODEL, ['--verbose', 'a,b/c'], shell))
            .toBe(`${PYTHON} -P -m pysyslink_toolkit.cli run --verbose a,b/c 'C:\\Iñaki\\My $models\\it''s.pslk'`);
        expect(getSimulationCommand(environment(ACCENTED_PYTHON, 14), MODEL, [], shell))
            .toBe(`& '${ACCENTED_PYTHON}' -P -m pysyslink_toolkit.cli run 'C:\\Iñaki\\My $models\\it''s.pslk'`);
    });

test.each(['C:\\WINDOWS\\System32\\cmd.exe', 'C:\\Program Files\\Git\\bin\\bash.exe'])('the other shells of Windows have double quotes: %s', shell => {
    expect(getSimulationCommand(environment(PYTHON, 14), 'C:\\a b.pslk', [], shell))
        .toBe(`"${PYTHON}" -P -m pysyslink_toolkit.cli run "C:\\a b.pslk"`);
});
