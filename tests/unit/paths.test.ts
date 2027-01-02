import * as path from 'path';
import { expect, test } from 'vitest';
import { getPathFromFolder, resolveFromFile } from '../../src/paths';

test('the paths saved in the models have / in any system', () => {
    const folder = path.resolve('my models');
    expect(getPathFromFolder(folder, path.join(folder, 'config', 'options.yaml'))).toBe('config/options.yaml');
    expect(getPathFromFolder(folder, path.resolve('library', 'Iñaki', 'pid.spslk'))).toBe('../library/Iñaki/pid.spslk');
});

test('the path of a file is relative to the one that has it', () => {
    const model = path.join(path.sep, 'my models', 'model.pslk');
    expect(resolveFromFile(model, '../library/pid.spslk').split(path.sep).slice(1)).toEqual(['library', 'pid.spslk']);
    expect(resolveFromFile(model, 'pid.spslk')).not.toMatch(/^[A-Z]:/);
});
