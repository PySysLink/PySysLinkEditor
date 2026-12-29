// The controls that a submodel has in the page of the editor
import { expect } from '@playwright/test';
import { block, diagram } from '../support/diagram';
import { IMAGES, test } from '../support/Editor';

const { blockRenderInformation } = block('x', 0, 0);
const createType = (name: string) => ({
    name, inputPortNumber: 1, outputPortNumber: 0, inputPortTypes: [], outputPortTypes: [], previewRenderInformation: blockRenderInformation,
    configurationValues: name === 'submodel' ? {} : { PortIndex: { name: 'PortIndex', type: 'int', defaultValue: 0 } },
});
const libraries = [{ name: 'subsystems_library', pluginType: 'systemLibrary', blockTypes: ['input_port', 'output_port', 'submodel'].map(createType) }];
const submodel = () => ({ ...block('S', 300, 100), blockLibrary: 'subsystems_library', blockType: 'submodel' });

test('a submodel has a mask and a context in place of the files of the simulation', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100)], []), { isSubmodel: true });
    const controls = editor.page.locator('.top-controls');
    await expect(controls.locator('.file-selector')).toHaveCount(1);
    await controls.getByText('Edit mask').click();
    await controls.locator('.file-selector vscode-button').click();
    expect([await editor.messages('editMask'), await editor.messages('selectSubmodelContext')].map(messages => messages.length)).toEqual([1, 1]);

    await editor.page.evaluate(() => window.postMessage({ type: 'submodelContext', label: 'dc_motor › Speed control › PID' }, '*'));
    const context = editor.page.locator('#submodel_context');
    await expect(context).toHaveAttribute('title', 'dc_motor › Speed control › PID');
    // It is kept when the diagram is drawn again
    await editor.drag({ x: 130, y: 130 }, { x: 200, y: 200 });
    await expect(context).toHaveAttribute('title', 'dc_motor › Speed control › PID');
    await editor.page.screenshot({ path: `${IMAGES}/submodel-toolbar.png` });
    expect(editor.errors).toEqual([]);
});

test('a model has the files of the simulation', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100)], []));
    await expect(editor.page.locator('.top-controls .file-selector')).toHaveCount(3);
    await expect(editor.page.locator('#edit-mask')).toHaveCount(0);
});

test('the files of the simulation are optional', async ({ editor }) => {
    await editor.open({ ...diagram([block('A', 100, 100)], []), simulation_configuration: 'options.yaml' });
    const field = (id: string) => editor.page.locator('.file-selector', { has: editor.page.locator(`#${id}`) });
    const options = field('simulation_options_file');
    const clear = options.getByTitle('Stop using the selected file');
    await expect(options.locator('vscode-textfield')).toHaveJSProperty('value', 'options.yaml');
    await expect(field('toolkit_configuration_file').locator('vscode-textfield')).toHaveAttribute('placeholder', 'Default configuration');
    await expect(field('toolkit_configuration_file').getByTitle('Stop using the selected file')).toBeHidden();
    // The files with the reserved names are used if there are not other ones selected
    const files = ['simulation_configuration', 'initialization_python_script_path'];
    await editor.page.evaluate(files => window.postMessage({ type: 'reservedFiles', files }, '*'), files);
    await expect(field('initialization_script_file').locator('vscode-textfield')).toHaveAttribute('placeholder', 'init_script.py');
    await expect(options.locator('vscode-textfield')).toHaveJSProperty('value', 'options.yaml');
    await editor.page.screenshot({ path: `${IMAGES}/model-toolbar.png` });

    await clear.click();
    expect(await editor.messages('clearConfigurationFile')).toEqual([{ type: 'clearConfigurationFile', file: 'simulation_configuration' }]);
    await editor.page.evaluate(json => window.postMessage({ type: 'update', json, subsystemIds: [] }, '*'), { ...diagram([block('A', 100, 100)], []), version: 50 });
    await expect(options.locator('vscode-textfield')).toHaveJSProperty('value', '');
    await expect(options.locator('vscode-textfield')).toHaveAttribute('placeholder', 'simulation_options.yaml');
    await expect(clear).toBeHidden();
    expect(editor.errors).toEqual([]);
});

test('a submodel is opened from its menu', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100), submodel()], []));
    await editor.rightClick({ x: 130, y: 130 });
    expect(await editor.menu()).not.toContain('Open submodel');
    await editor.press('Escape');
    await editor.rightClick({ x: 330, y: 130 }, 'Open submodel');
    expect(await editor.messages('openSubmodel')).toMatchObject([{ blockId: 'S' }]);
    // The double click is for its parameters, as in any block
    await editor.doubleClick({ x: 330, y: 130 });
    expect(await editor.messages('doubleClickOnBlock')).toMatchObject([{ blockId: 'S' }]);
});

test('the new ports have the next index', async ({ editor }) => {
    await editor.open(diagram([], []), { libraries, isSubmodel: true });
    for (const [index, name] of ['input_port', 'input_port', 'output_port'].entries()) {
        await editor.doubleClick({ x: 100 * index - 100, y: 100 });
        await editor.page.keyboard.type(name);
        await editor.press('Enter');
    }
    expect((await editor.json()).blocks!.map(({ blockType, properties }) => [blockType, properties.PortIndex.value]))
        .toEqual([['input_port', 0], ['input_port', 1], ['output_port', 0]]);
});

test('a submodel has a button to go back to the system that uses it', async ({ editor }) => {
    await editor.open(diagram([block('A', 100, 100)], []), { isSubmodel: true });
    const back = editor.page.getByText('← Back');
    const setContext = (label: string, hasParent: boolean) =>
        editor.page.evaluate(context => window.postMessage({ type: 'submodelContext', ...context }, '*'), { label, hasParent });
    await setContext('None', false);
    await expect(back).toBeHidden();
    await setContext('model › PID', true);
    await editor.page.screenshot({ path: `${IMAGES}/submodel-back.png` });
    await back.click();
    expect(await editor.messages('goToParent')).toHaveLength(1);
});
