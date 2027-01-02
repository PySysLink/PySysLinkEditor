// What the editor knows about the submodels, that are blocks whose content is in another file
import { describe, expect, it } from 'vitest';
import { BlockProperty, JsonData } from '../../shared/JsonTypes';
import {
    getFreePortIndex, havePropertiesSameDefinition, isSubmodelFile, serializeContent, updateSubmodelProperties
} from '../../shared/Submodels';
import { describeContext, findSubmodelUses, findUseOfContext, sortByProximity } from '../../src/document/submodelUses';
import { block, diagram } from '../support/diagram';

const submodel = (id: string, path: string, properties: Record<string, BlockProperty> = {}) => ({
    ...block(id, 0, 0), id, label: `Name of ${id}`, blockLibrary: 'subsystems_library', blockType: 'submodel',
    properties: { SubmodelPath: { type: 'file', value: path }, ...properties },
});
const subsystem = (id: string, jsonData: JsonData) => ({ ...block(id, 0, 0), id, label: `Name of ${id}`, jsonData });
const system = (blocks: any[], subsystems: any[] = []): JsonData => ({ ...diagram(blocks, []), subsystems });
const parameter = (name: string, type: string, defaultValue: unknown, metadata?: object) => ({ [name]: { name, type, defaultValue, metadata } });

/** An absolute path of this system. In Windows, VS Code has the letter of the drive in lower case. */
const at = (path: string) => process.platform === 'win32' ? 'c:' + path.replaceAll('/', '\\') : path;

describe('the properties of a submodel', () => {
    it('are the ones of its mask, and keep their values', () => {
        const { properties } = submodel('s', 'pid.spslk', {
            Kp: { type: 'double', value: '2*k', metadata: { label: 'Old' } }, removed: { type: 'double', value: 1 },
            becomesText: { type: 'double', value: 3 }, becomesArray: { type: 'double', value: 3 }, becomesBool: { type: 'string', value: 'a' },
        });
        const updated = updateSubmodelProperties(properties, {
            ...parameter('becomesText', 'string', ''), ...parameter('Kp', 'double', 1, { label: 'New' }), ...parameter('added', 'int', 5, {}),
            ...parameter('becomesArray', 'double[]', [1]), ...parameter('becomesBool', 'bool', false),
        });
        expect(updated).toEqual({
            SubmodelPath: { type: 'file', value: 'pid.spslk' },
            becomesText: { type: 'string', value: 3 },
            Kp: { type: 'double', value: '2*k', metadata: { label: 'New' } },
            added: { type: 'int', value: 5 },
            becomesArray: { type: 'double[]', value: [1] },
            becomesBool: { type: 'bool', value: false },
        });
        expect(Object.keys(updated)).toEqual(['SubmodelPath', 'becomesText', 'Kp', 'added', 'becomesArray', 'becomesBool']);
    });

    it('are compared without their values', () => {
        const a = submodel('s', 'a.spslk', { k: { type: 'int', value: 1 } });
        expect(havePropertiesSameDefinition(a, submodel('s', 'b.spslk', { k: { type: 'int', value: 2 } }))).toBe(true);
        expect(havePropertiesSameDefinition(a, submodel('s', 'a.spslk', { k: { type: 'double', value: 1 } }))).toBe(false);
        expect(havePropertiesSameDefinition(a, submodel('s', 'a.spslk'))).toBe(false);
    });
});

describe('the blocks that use a submodel', () => {
    const files: Record<string, JsonData> = {
        [at('/project/model.pslk')]: system(
            [submodel('a', 'lib/pid.spslk'), submodel('b', at('/project/lib/pid.spslk')), submodel('empty', ''), submodel('computed', '${name}.spslk'), block('X', 0, 0)],
            [subsystem('sub', system([submodel('c', 'lib/outer.spslk')]))]
        ),
        [at('/project/lib/outer.spslk')]: system([submodel('d', './pid.spslk'), submodel('missing', 'missing.spslk')]),
        [at('/project/lib/pid.spslk')]: system([submodel('loop', 'outer.spslk')]),
    };
    const read = (path: string) => files[path];

    it('are found in the subsystems and in other submodels', () => {
        const uses = findSubmodelUses([at('/project/model.pslk'), at('/project/broken.pslk')], at('/project/lib/pid.spslk'), read);
        expect(uses.map(use => use.blockIds)).toEqual([['sub', 'c', 'd'], ['a'], ['a', 'loop', 'd'], ['b'], ['b', 'loop', 'd']]);
        expect(uses[0]).toMatchObject({ pslkPath: at('/project/model.pslk'), labels: ['Name of sub', 'Name of c', 'Name of d'] });
        expect(describeContext(uses[0], uses[0].labels)).toBe('model › Name of sub › Name of c › Name of d');
    });

    it('are not valid when the block does not exist, or has another submodel', () => {
        const find = (blockIds: string[]) => findUseOfContext({ pslkPath: at('/project/model.pslk'), blockIds }, at('/project/lib/pid.spslk'), read);
        expect(find(['sub', 'c', 'd'])?.labels).toHaveLength(3);
        expect(find(['sub', 'c'])).toBeUndefined();
        expect(find(['other'])).toBeUndefined();
    });

    it('are sorted by how close they are', () => {
        expect(sortByProximity([at('/z/far/model.pslk'), at('/project/b.pslk'), at('/project/lib/c.pslk'), at('/project/a.pslk')], at('/project/lib/pid.spslk')))
            .toEqual([at('/project/lib/c.pslk'), at('/project/a.pslk'), at('/project/b.pslk'), at('/z/far/model.pslk')]);
    });
});

it('the type of a file is given by its extension', () => {
    expect(['a.spslk', 'A.SPSLK', 'a.pslk', 'spslk'].map(isSubmodelFile)).toEqual([true, true, false, false]);
});

it('the content does not have the versions of the diagrams, but a parameter can have that name', () => {
    const create = (version: number, value: number) => ({
        ...system([submodel('s', '', { version: { type: 'int', value } })], [subsystem('sub', { ...system([]), version })]), version
    });
    expect(serializeContent(create(1, 1))).toBe(serializeContent(create(2, 1)));
    expect(serializeContent(create(1, 1))).not.toBe(serializeContent(create(1, 2)));
});

it('a new port has the first free index', () => {
    const port = (id: string, blockType: string, value: number) => ({ ...block(id, 0, 0), blockType, properties: { PortIndex: { type: 'int', value } } });
    const json = system([port('a', 'input_port', 0), port('b', 'input_port', 2), port('c', 'output_port', 0)]);
    expect([getFreePortIndex(json, 'input_port'), getFreePortIndex(json, 'output_port'), getFreePortIndex(undefined, 'input_port')]).toEqual([1, 1, 0]);
});
