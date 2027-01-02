// The files of the submodels, as the extension opens and saves them
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockProperty, JsonData } from '../../shared/JsonTypes';
import { SubmodelContexts } from '../../src/document/SubmodelContexts';
import { block, diagram } from '../support/diagram';
import { FakeServer, Request, createState, openEditor, writeJson } from '../support/session';
import { TextDocument, Uri, test as host, window as vscodeWindow, workspace } from '../support/vscodeStub';

let directory: string;
let contexts: SubmodelContexts;
let state: any;
/** The parameters of the submodels, that the toolkit reads from their files */
let parameters: Record<string, object>;
let inputPorts: number;
let renderError: string | undefined;
let blockHtml: unknown;

const submodel = (id: string, file: string, properties: Record<string, BlockProperty> = {}) => ({
    ...block(id, 0, 0), id, label: `Name of ${id}`, blockLibrary: 'subsystems_library', blockType: 'submodel',
    properties: { SubmodelPath: { type: 'file', value: file }, ...properties },
});
const system = (blocks: any[], subsystems: any[] = []) => ({ ...diagram(blocks, []), toolkit_configuration_path: 'config.yaml', subsystems });
const subsystem = (id: string, jsonData: JsonData) => ({ ...block(id, 0, 0), id, label: `Name of ${id}`, jsonData });

function answer({ method, params }: Request): unknown {
    switch (method) {
        case 'getLibraries': return { libraries: [], palette: null, paletteError: null };
        case 'getMaskHTML': return { html: '<table></table>' };
        case 'getBlockHTML': return blockHtml;
        case 'getSubsystemRenderInformation': return {};
        case 'getSubmodelPath': {
            const file = params.block.properties.SubmodelPath.value;
            return { path: file ? path.resolve(path.dirname(params.pslkPath), file) : null };
        }
        case 'getBlockRenderInformation':
            if (renderError) { throw new Error(renderError); }
            return JSON.stringify({
                ...params.block.blockRenderInformation, input_ports: inputPorts, output_ports: 1, input_port_types: [], output_port_types: [],
                additional_properties: params.block.blockType === 'submodel' ? parameters : {},
            });
        default: throw new Error(method);
    }
}

let server: FakeServer;
const open = (file: string) => openEditor(file, server, contexts);
const start = async (editor: ReturnType<typeof open>) => {
    editor.send({ type: 'updateBlockPalette' });
    await vi.waitFor(() => expect(editor.posted('setBlockLibraries').length).toBeGreaterThan(0));
    await settle();
};
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

beforeEach(() => {
    directory = Uri.file(fs.mkdtempSync(path.join(os.tmpdir(), 'pysyslink-editor-'))).fsPath;
    state = createState();
    contexts = new SubmodelContexts(state);
    server = new FakeServer(answer);
    parameters = { k: { name: 'k', type: 'double', defaultValue: 1 } };
    inputPorts = 1;
    renderError = undefined;
    blockHtml = { html: 'No HTML for block x' };
    Object.assign(host, { messages: [], commands: [], answer: undefined, files: [], panel: undefined });
    workspace.textDocuments.length = 0;
});
afterEach(() => contexts.dispose());

describe('a submodel', () => {
    it('is saved without the files of the simulation, and keeps its mask', async () => {
        const file = writeJson(directory, 'pid.spslk', { version: 1, blocks: [], links: [], subsystems: [], mask: 'blockText: A', initialization_script: 'b = 1' });
        const editor = open(file);
        await start(editor);
        expect(editor.document.edits).toBe(0);
        editor.send({ type: 'updateJson', json: { ...system([block('A', 0, 0)]), mask: 'old' }, subsystemIds: [] });
        await settle();
        const json = editor.json();
        expect(json.blocks).toHaveLength(1);
        expect(json).toMatchObject({ mask: 'blockText: A', initialization_script: 'b = 1' });
        expect(Object.keys(json).filter(key => key.endsWith('_path') || key === 'simulation_configuration')).toEqual([]);
    });

    it('can be an empty file, and is not modified when it is opened', async () => {
        const editor = open(writeJson(directory, 'new.spslk', ''));
        await start(editor);
        expect(editor.document.getText()).toBe('');
        expect(editor.posted('submodelContext').at(-1)).toEqual({ type: 'submodelContext', label: 'None', hasParent: false });
        expect(server.of('getLibraries')[0].context).toEqual({ mask: '', initializationScript: '' });
        expect(host.messages).toEqual([]);
    });

    it('uses the first block that has it as its context', async () => {
        const model = writeJson(directory, 'model.pslk', system([], [subsystem('sub', system([submodel('s', 'pid.spslk')]))]));
        const file = writeJson(directory, 'pid.spslk', system([block('A', 0, 0)]));
        host.files = [model];
        const editor = open(file);
        await start(editor);
        expect(editor.posted('submodelContext').at(-1).label).toBe('model › Name of sub › Name of s');
        expect(server.of('getBlockRenderInformation')[0]).toMatchObject({ pslkPath: file, context: { pslkPath: model, blockIds: ['sub', 's'] } });

        host.answer = 'model';
        editor.send({ type: 'selectSubmodelContext' });
        await settle();
        expect(editor.posted('submodelContext').at(-1).label).toBe('model');
        expect(server.of('getBlockRenderInformation').at(-1).context).toMatchObject({ pslkPath: model, blockIds: [] });

        // It is remembered
        contexts = new SubmodelContexts(state);
        await contexts.initialize(file);
        expect(contexts.get(file)).toEqual({ pslkPath: model, blockIds: [] });
        // The block does not exist now
        await state.update(`submodelContext:${file}`, { pslkPath: model, blockIds: ['removed'] });
        contexts = new SubmodelContexts(state);
        await contexts.initialize(file);
        expect(contexts.get(file)?.blockIds).toEqual(['sub', 's']);
    });

    it('has its mask edited in the window of the properties', async () => {
        const editor = open(writeJson(directory, 'pid.spslk', { ...system([block('A', 0, 0)]), mask: 'blockText: A' }));
        await start(editor);
        editor.send({ type: 'editMask' });
        await vi.waitFor(() => expect(host.panel?.webview.html).toContain('Check mask'));
        const window = host.panel!;
        editor.send({ type: 'editMask' });
        await settle();
        expect([host.panel, window.reveals]).toEqual([window, [1]]);
        window.receive({ type: 'ready' });
        const { block: mask } = window.posted.find(message => message.type === 'updateBlock');
        expect(mask.properties.mask).toMatchObject({ type: 'code', value: 'blockText: A', metadata: { language: 'yaml' } });

        mask.properties.mask.value = 'blockText: B';
        mask.properties.initialization_script.value = 'c = 2';
        window.receive({ type: 'previewBlockHTML', requestId: '1', block: mask });
        await settle();
        expect(server.of('getMaskHTML').at(-1).context).toEqual({ mask: 'blockText: B', initializationScript: 'c = 2' });
        expect(editor.json().mask).toBe('blockText: A');

        server.requests.length = 0;
        window.receive({ type: 'update', action: 'applyAndClose', block: mask });
        await vi.waitFor(() => expect(window.isDisposed).toBe(true));
        expect(editor.json()).toMatchObject({ mask: 'blockText: B', initialization_script: 'c = 2' });
        expect(editor.json().blocks).toHaveLength(1);
        expect(server.of('getBlockRenderInformation')[0].context).toEqual({ mask: 'blockText: B', initializationScript: 'c = 2' });
    });
});

describe('the window of the properties', () => {
    const openWindow = async (editor: ReturnType<typeof open>, blockId: string) => {
        host.panel = undefined;
        editor.send({ type: 'doubleClickOnBlock', blockId });
        await vi.waitFor(() => expect(host.panel?.webview.html).toContain('props-area'));
        return host.panel!;
    };

    it('is only one for each block, and is closed with the editor', async () => {
        const inside = system([block('A', 0, 0)]);
        const editor = open(writeJson(directory, 'model.pslk', system([block('A', 0, 0), block('B', 0, 0)], [subsystem('sub', inside)])));
        await start(editor);
        const window = await openWindow(editor, 'A');
        window.viewColumn = 3; // The one of its own window
        host.panel = undefined;
        editor.send({ type: 'doubleClickOnBlock', blockId: 'A' });
        await settle();
        expect([host.panel, window.reveals]).toEqual([undefined, [3]]);

        const other = await openWindow(editor, 'B');
        editor.send({ type: 'doubleClickOnSubsystem', subsystemId: 'sub' });
        await settle();
        const inner = await openWindow(editor, 'A'); // Another block with the same id
        window.dispose();
        expect(await openWindow(editor, 'A').catch(() => undefined)).toBeUndefined(); // Still in the subsystem
        expect(inner.reveals).toHaveLength(1);
        editor.send({ type: 'goToRootSubsystem' });
        await settle();
        const again = await openWindow(editor, 'A');
        editor.close();
        expect([other, inner, again].map(({ isDisposed }) => isDisposed)).toEqual([true, true, true]);
    });

    it('gives the theme to the server, and is told when it changes', async () => {
        const editor = open(writeJson(directory, 'model.pslk', system([block('A', 0, 0)])));
        await start(editor);
        const window = await openWindow(editor, 'A');
        window.receive({ type: 'ready' });
        await settle();
        const { block: shown } = window.posted.find(message => message.type === 'updateBlock');
        for (const [kind, theme] of [[2, 'dark'], [3, 'dark'], [4, 'light'], [1, 'light']] as const) {
            vscodeWindow.setColorTheme(kind);
            expect(window.posted.at(-1)).toEqual({ type: 'refreshBlockHTML' });
            window.receive({ type: 'previewBlockHTML', requestId: theme, block: shown });
            await settle();
            expect(server.of('getBlockHTML').at(-1).theme).toBe(theme);
        }
        window.dispose();
        const messages = window.posted.length;
        vscodeWindow.setColorTheme(1);
        expect(window.posted).toHaveLength(messages);
    });

    it('is told when there are new results, once for each simulation', async () => {
        const editor = open(writeJson(directory, 'model.pslk', system([block('A', 0, 0)])));
        await start(editor);
        blockHtml = { error: 'There is no data', resultsPath: '/results/first.json' };
        const window = await openWindow(editor, 'A');
        window.receive({ type: 'ready' });
        await settle();
        const { block: shown } = window.posted.find(message => message.type === 'updateBlock');
        const refreshes = () => window.posted.filter(({ type }) => type === 'refreshBlockHTML').length;
        const change = async (...paths: string[]) => {
            for (const path of paths) { workspace.changeFile(path); await settle(); }
            await new Promise(resolve => setTimeout(resolve, 320));
        };
        await change('/results/first.json', '/results/first.json', '/results/first.json');
        expect(refreshes()).toBe(1);
        await change('/results/other.json', '/other/first.json');
        expect(refreshes()).toBe(1);

        // The simulation options have another file now
        blockHtml = { html: '<p>plot</p>', resultsPath: '/results/second.json' };
        window.receive({ type: 'previewBlockHTML', requestId: '1', block: shown });
        await settle();
        await change('/results/first.json');
        expect(refreshes()).toBe(1);
        await change('/results/second.json');
        expect(refreshes()).toBe(2);

        workspace.changeFile('/results/second.json');
        window.dispose();
        await change('/results/second.json');
        expect(refreshes()).toBe(2);
    });

    it('is opened without waiting for the server, and shows its error', async () => {
        const editor = open(writeJson(directory, 'model.pslk', system([block('A', 0, 0)])));
        await start(editor);
        let fail = (_error: Error) => {};
        blockHtml = new Promise((_resolve, reject) => { fail = reject; });
        const window = await openWindow(editor, 'A');
        window.receive({ type: 'ready' });
        await settle();
        expect(window.posted.map(({ type }) => type)).toEqual(['updateBlock']);
        fail(new Error('Kp is not defined'));
        await settle();
        expect(window.posted.at(-1)).toEqual({ type: 'blockHTMLPreviewError', requestId: 'initial', error: 'Kp is not defined' });
        // Another load of the page asks for it again
        blockHtml = { html: '<p>plot</p>' };
        window.receive({ type: 'ready' });
        await settle();
        expect(window.posted.at(-1)).toEqual({ type: 'setBlockHTML', requestId: 'initial', html: '<p>plot</p>' });
    });

    it('only saves what was edited in it', async () => {
        const gain = (value: number) => ({ gain: { type: 'double', value } });
        const editor = open(writeJson(directory, 'model.pslk', system([{ ...block('A', 0, 0), id: 'A', properties: gain(1) }])));
        await start(editor);
        const window = await openWindow(editor, 'A');
        window.receive({ type: 'ready' });
        const { block: shown } = window.posted[0];
        const json = editor.json();
        editor.send({ type: 'updateJson', json: { ...json, blocks: [{ ...json.blocks![0], x: 500, rotation: 90 }] }, subsystemIds: [] });
        await settle();
        for (const value of [2, 1]) {
            window.receive({ type: 'update', action: 'apply', block: { ...shown, properties: gain(value) } });
            await vi.waitFor(() => expect(editor.json().blocks![0]).toMatchObject({ x: 500, rotation: 90, properties: gain(value) }));
        }

        editor.send({ type: 'updateJson', json: { ...json, blocks: [] }, subsystemIds: [] });
        await settle();
        window.receive({ type: 'update', action: 'applyAndClose', block: shown });
        await vi.waitFor(() => expect(host.messages.at(-1)).toContain('does not exist now'));
        expect(window.isDisposed).toBe(false);
    });
});

describe('the block of a submodel', () => {
    it('is updated when its file is saved, and the document is only modified if there are changes', async () => {
        const model = writeJson(directory, 'model.pslk', system([submodel('s', 'pid.spslk'), block('A', 0, 0)]));
        const file = writeJson(directory, 'pid.spslk', system([]));
        const editor = open(model);
        await start(editor);
        expect(editor.json().blocks![0].properties.k).toEqual({ type: 'double', value: 1 });
        const inner = open(file);

        const { edits } = editor.document;
        const requests = server.of('getBlockRenderInformation').length;
        inner.save();
        await new Promise(resolve => setTimeout(resolve, 260));
        expect(server.of('getBlockRenderInformation').length).toBeGreaterThan(requests);
        expect(editor.document.edits).toBe(edits);

        parameters = { gain: { name: 'gain', type: 'int', defaultValue: 7 } };
        inputPorts = 3;
        inner.save();
        await vi.waitFor(() => expect(editor.json().blocks![0].inputPorts).toBe(3));
        expect(editor.json().blocks![0].properties).toEqual({
            SubmodelPath: { type: 'file', value: 'pid.spslk' }, gain: { type: 'int', value: 7 }
        });
        expect(editor.posted('update').at(-1).json.blocks[0].inputPorts).toBe(3);
    });

    it('and the rest of the blocks are updated when the initialization script is saved', async () => {
        const blocks = system([block('A', 0, 0)]);
        const model = open(writeJson(directory, 'model.pslk', { ...blocks, initialization_python_script_path: 'scripts/init.py' }));
        const file = writeJson(directory, 'pid.spslk', blocks);
        await contexts.set(file, { pslkPath: model.document.uri.fsPath, blockIds: [] });
        const inner = open(file);
        await start(model);
        await start(inner);
        inputPorts = 4;
        workspace.save(new TextDocument(path.join(directory, 'other.py')));
        await new Promise(resolve => setTimeout(resolve, 260));
        expect(model.json().blocks![0].inputPorts).toBe(1);
        workspace.save(new TextDocument(path.join(directory, 'scripts', 'init.py')));
        await vi.waitFor(() => expect([model, inner].map(editor => editor.json().blocks![0].inputPorts)).toEqual([4, 4]));
    });

    it('shows its parameters in the window after its file is chosen', async () => {
        parameters = {};
        const editor = open(writeJson(directory, 'model.pslk', system([submodel('s', '')])));
        await start(editor);
        editor.send({ type: 'doubleClickOnBlock', blockId: 's' });
        await vi.waitFor(() => expect(host.panel?.webview.html).toContain('props-area'));
        const window = host.panel!;
        parameters = { k: { name: 'k', type: 'double', defaultValue: 1 } };
        window.receive({ type: 'update', action: 'apply', block: submodel('s', 'pid.spslk') });
        await vi.waitFor(() => expect(window.posted.filter(message => message.type === 'updateBlock')).toHaveLength(1));
        expect(Object.keys(window.posted.at(-1).block.properties)).toEqual(['SubmodelPath', 'k']);

        window.receive({ type: 'update', action: 'apply', block: submodel('s', 'pid.spslk', { k: { type: 'double', value: 5 } }) });
        await vi.waitFor(() => expect(editor.json().blocks![0].properties.k.value).toBe(5));
        await settle();
        expect(window.posted.filter(message => message.type === 'updateBlock')).toHaveLength(1);
    });

    it('opens its file, with that block as the context', async () => {
        const model = writeJson(directory, 'model.pslk', system([], [subsystem('sub', system([submodel('a', 'outer.spslk'), submodel('empty', '')]))]));
        const outer = writeJson(directory, 'outer.spslk', system([submodel('b', 'library/inner.spslk')]));
        const editor = open(model);
        await start(editor);
        editor.send({ type: 'doubleClickOnSubsystem', subsystemId: 'sub' });
        await settle();
        editor.send({ type: 'openSubmodel', blockId: 'a' });
        await vi.waitFor(() => expect(host.commands).toHaveLength(1));
        expect(host.commands[0]).toMatchObject(['vscode.openWith', { fsPath: outer }, 'pysyslink-editor.modelBlockEditor', { viewColumn: 1 }]);
        expect(contexts.get(outer)).toEqual({ pslkPath: model, blockIds: ['sub', 'a'] });

        // From there, one that does not exist
        const outerEditor = open(outer);
        await start(outerEditor);
        const inner = path.join(directory, 'library', 'inner.spslk');
        outerEditor.send({ type: 'openSubmodel', blockId: 'b' });
        await settle();
        expect(host.messages).toEqual([`${inner} does not exist.`]);
        expect([fs.existsSync(inner), host.commands.length]).toEqual([false, 1]);
        host.answer = 'Create';
        outerEditor.send({ type: 'openSubmodel', blockId: 'b' });
        await vi.waitFor(() => expect(host.commands).toHaveLength(2));
        expect(fs.readFileSync(inner, 'utf8')).toBe('');
        expect(contexts.get(inner)).toEqual({ pslkPath: model, blockIds: ['sub', 'a', 'b'] });

        editor.send({ type: 'openSubmodel', blockId: 'empty' });
        await settle();
        expect(host.messages.at(-1)).toContain("Choose the file of the submodel 'Name of empty' (submodel, id empty) first");
    });

    it('is returned to from its file, in the subsystem where it is', async () => {
        const model = writeJson(directory, 'model.pslk', system([], [subsystem('sub', system([submodel('a', 'outer.spslk')]))]));
        const outer = writeJson(directory, 'outer.spslk', system([], [subsystem('deep', system([submodel('b', 'library/inner.spslk')]))]));
        const inner = writeJson(directory, 'library/inner.spslk', system([]));
        await contexts.set(inner, { pslkPath: model, blockIds: ['sub', 'a', 'deep', 'b'] });
        const shown = (editor: ReturnType<typeof open>) => editor.posted('update').at(-1).subsystemIds;
        const back = async (editor: ReturnType<typeof open>) => {
            host.commands.length = 0;
            editor.send({ type: 'goToParent' });
            await settle();
            return host.commands.map(([command, uri]) => [command, (uri as any).fsPath]);
        };

        // The other files are not open yet
        const innerEditor = open(inner);
        await start(innerEditor);
        expect(await back(innerEditor)).toEqual([['vscode.openWith', outer]]);
        const outerEditor = open(outer);
        expect(shown(outerEditor)).toEqual(['deep']);
        expect(contexts.get(outer)).toEqual({ pslkPath: model, blockIds: ['sub', 'a'] });

        // Already open, in another system
        const modelEditor = open(model);
        await start(modelEditor);
        expect(shown(modelEditor)).toEqual([]);
        expect(await back(outerEditor)).toEqual([['vscode.openWith', model]]);
        expect(shown(modelEditor)).toEqual(['sub']);
        const updates = modelEditor.posted('update').length;
        await back(outerEditor);
        expect(modelEditor.posted('update')).toHaveLength(updates);

        // Only the model is known, or the subsystem was removed
        await contexts.set(inner, { pslkPath: model, blockIds: [] });
        await back(innerEditor);
        expect(shown(modelEditor)).toEqual([]);
        await contexts.set(inner, { pslkPath: model, blockIds: ['removed', 'b'] });
        expect(await back(innerEditor)).toEqual([]);
        expect(host.messages.at(-1)).toContain('Choose another context');
    });

    it('shows an error only once while it does not change', async () => {
        const editor = open(writeJson(directory, 'model.pslk', system([submodel('s', 'pid.spslk', { k: { type: 'double', value: 5 } })])));
        renderError = 'pid.spslk does not exist';
        await start(editor);
        const move = async (x: number) => {
            const json = editor.json();
            editor.send({ type: 'updateJson', json: { ...json, blocks: [{ ...json.blocks![0], x }] }, subsystemIds: [] });
            await settle();
        };
        await move(10);
        await move(20);
        expect(host.messages).toHaveLength(1);
        expect(editor.json().blocks![0].properties.k.value).toBe(5);
        renderError = 'another error';
        await move(30);
        expect(host.messages).toHaveLength(2);
    });
});
