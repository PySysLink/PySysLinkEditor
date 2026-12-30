// The files of the simulation, that a model may not have
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubmodelContexts } from '../../src/document/SubmodelContexts';
import { block, diagram } from '../support/diagram';
import { FakeServer, Request, createState, openEditor, writeJson } from '../support/session';
import { TextDocument, test as host, workspace } from '../support/vscodeStub';

const answer = ({ method, params }: Request): unknown => method === 'getLibraries'
    ? { libraries: [], palette: null, paletteError: null }
    : method === 'getBlockRenderInformation'
        ? JSON.stringify({ ...params.block.blockRenderInformation, input_ports: 1, output_ports: 1, input_port_types: [], output_port_types: [] })
        : {};

let directory: string;
let contexts: SubmodelContexts;
let server: FakeServer;
const open = (content: object | string) => openEditor(writeJson(directory, 'model.pslk', content), server, contexts);

beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pysyslink-editor-'));
    contexts = new SubmodelContexts(createState());
    server = new FakeServer(answer);
    Object.assign(host, { messages: [], commands: [], answer: undefined, files: [], panel: undefined });
    workspace.textDocuments.length = 0;
});
afterEach(() => contexts.dispose());

describe('a model without files', () => {
    it('has the blocks of the palette, also when it is an empty file', async () => {
        const editor = open('');
        editor.send({ type: 'updateBlockPalette' });
        await vi.waitFor(() => expect(editor.posted('setBlockLibraries')).toHaveLength(1));
        expect(host.messages).toEqual([]);
        expect(editor.document.edits).toBe(0);
    });
});

describe('a file of the model', () => {
    const files = { simulation_configuration: 'options.yaml', initialization_python_script_path: 'init.py', toolkit_configuration_path: 'config.yaml' };

    it.each(Object.keys(files))('can be removed: %s', async file => {
        const editor = open({ ...diagram([block('A', 0, 0)], []), ...files });
        editor.send({ type: 'clearConfigurationFile', file });
        await vi.waitFor(() => expect(editor.json()).toMatchObject({ ...files, [file]: '' }));
        // The palette depends on the configuration of the toolkit
        await vi.waitFor(() => expect(server.of('getLibraries')).toHaveLength(file === 'toolkit_configuration_path' ? 1 : 0));
        expect(editor.posted('update').at(-1).json).toMatchObject({ ...files, [file]: '' });
    });

    it('is also shown inside of the subsystems', async () => {
        const subsystem = { ...block('sub', 0, 0), id: 'sub', label: 'sub', jsonData: diagram([], []) };
        const editor = open({ ...diagram([], []), ...files, subsystems: [subsystem] });
        editor.send({ type: 'doubleClickOnSubsystem', subsystemId: 'sub' });
        await vi.waitFor(() => expect(editor.posted('update').at(-1).subsystemIds).toEqual(['sub']));
        expect(editor.posted('update').at(-1).json).toMatchObject(files);
        // They are not written in the subsystem
        editor.send({ type: 'updateJson', json: { ...editor.posted('update').at(-1).json, blocks: [block('A', 0, 0)] }, subsystemIds: ['sub'] });
        await vi.waitFor(() => expect(editor.json().subsystems![0].jsonData.blocks).toHaveLength(1));
        expect(editor.json().subsystems![0].jsonData.simulation_configuration).toBe('');
    });
});

describe('a file with a reserved name', () => {
    const settle = () => new Promise(resolve => setTimeout(resolve, 300));
    const create = (name: string) => workspace.save(new TextDocument(writeJson(directory, name, 'content')));
    const start = async (content: object) => {
        const editor = open(content);
        editor.send({ type: 'updateBlockPalette' });
        await vi.waitFor(() => expect(editor.posted('setBlockLibraries')).toHaveLength(1));
        await settle();
        server.requests.length = 0;
        return editor;
    };
    const model = () => diagram([block('A', 0, 0)], []);

    it('is used when it is created', async () => {
        const editor = await start(model());
        expect(editor.posted('reservedFiles').at(-1).files).toEqual([]);
        create('init_script.py');
        await settle();
        expect(editor.posted('reservedFiles').at(-1).files).toEqual(['initialization_python_script_path']);
        expect(server.requests.map(request => request.method)).toEqual(['getBlockRenderInformation']);
        create('toolkit_config.yaml');
        await settle();
        expect(server.of('getLibraries')).toHaveLength(1);
        expect(server.of('getBlockRenderInformation')).toHaveLength(2);
        create('simulation_options.yaml');
        expect(editor.posted('reservedFiles').at(-1).files).toHaveLength(3);
        // It is not written in the model
        expect(editor.json().toolkit_configuration_path).toBe('');
    });

    it('is not used if there is another one selected', async () => {
        await start({ ...model(), initialization_python_script_path: 'mine.py', toolkit_configuration_path: 'mine.yaml' });
        create('init_script.py');
        create('toolkit_config.yaml');
        await settle();
        expect(server.requests).toEqual([]);
    });

    it('or a selected one is used after saving the model, that the server reads', async () => {
        const editor = await start({ ...model(), toolkit_configuration_path: 'mine.yaml' });
        editor.send({ type: 'clearConfigurationFile', file: 'toolkit_configuration_path' });
        await settle();
        server.requests.length = 0;
        editor.save();
        await settle();
        expect(server.of('getLibraries').length).toBeGreaterThan(0);
        server.requests.length = 0;
        editor.save();
        await settle();
        expect(server.requests).toEqual([]);
    });
});

describe('the names of the subsystems', () => {
    const subsystem = (id: string, label: string, subsystems: object[] = []) => ({ ...block(id, 0, 0), id, label, jsonData: { ...diagram([], []), subsystems } });
    const model = (outerLabel: string) => ({ ...diagram([], []), subsystems: [subsystem('outer', outerLabel, [subsystem('inner', 'Motor')])] });

    it('are sent with the path, also if they are the same or they change while it is open', async () => {
        const editor = open(model('Motor'));
        const last = () => editor.posted('update').at(-1);
        editor.send({ type: 'doubleClickOnSubsystem', subsystemId: 'outer' });
        await vi.waitFor(() => expect(last()).toMatchObject({ subsystemIds: ['outer'], subsystemLabels: { outer: 'Motor' } }));
        editor.send({ type: 'doubleClickOnSubsystem', subsystemId: 'inner' });
        await vi.waitFor(() => expect(last()).toMatchObject({ subsystemIds: ['outer', 'inner'], subsystemLabels: { outer: 'Motor', inner: 'Motor' } }));
        // For example undoing, that does not change the shown diagram
        editor.send({ type: 'updateJson', json: model('Plant'), subsystemIds: [] });
        await vi.waitFor(() => expect(last()).toMatchObject({ subsystemIds: ['outer', 'inner'], subsystemLabels: { outer: 'Plant', inner: 'Motor' } }));
        editor.send({ type: 'goToSubsystem', subsystemId: 'outer' });
        await vi.waitFor(() => expect(last()).toMatchObject({ subsystemIds: ['outer'], subsystemLabels: { outer: 'Plant' } }));
    });
});
