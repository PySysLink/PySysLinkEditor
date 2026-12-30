import { BlockData } from '../shared/JsonTypes';
import { SUBMODEL_PATH_PROPERTY, isSubmodelBlock } from '../shared/Submodels';
import '@vscode-elements/elements/dist/bundled.js';
import {
    disposeCodeEditors,
    isCodeEditorFocused,
    mountCodeEditors,
    readPropertyValue,
    renderPropertyEditor,
} from './PropertyEditor';
import { getPropertyMetadata, PathKind, PropertyDefinition, PropertyMetadata } from './propertyTypes';
import { LOG_SETTINGS_MESSAGE_TYPE, getLogger, sendLogsToExtension } from '../shared/Log';

const log = getLogger('document');

interface VsCodeApi {
    postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
sendLogsToExtension(vscode);
let currentBlock: BlockData | null = null;
let pickerRequestId = 0;
let previewRequestId = 0;
let previewTimer: number | undefined;
const codePreviewInterval = 5000;
// The mask of a submodel is edited in this window too, and it does not have a position nor a name
const onlyProperties = document.getElementById('props-area')?.dataset.onlyProperties === 'true';

// Request that has not been answered yet. Silent requests do not show their errors.
let pendingPreview: { id: string; block: string; silent: boolean } | undefined;
// Blocks, as JSON, of the last request and of the last one whose result was shown.
let lastRequestedBlock: string | undefined;
let lastShownBlock: string | undefined;
const pendingPathInputs = new Map<string, HTMLInputElement>();

function createFieldGroup(label: string, value: string | number, type = 'text'): HTMLElement {
    const group = document.createElement('vscode-form-group');
    const labelElement = document.createElement('vscode-label');
    labelElement.textContent = label;
    labelElement.title = label;
    const input = document.createElement('input');
    input.id = `standard-${label.toLowerCase()}`;
    input.className = 'property-input';
    input.type = type;
    input.value = String(value ?? '');
    group.append(labelElement, input);
    return group;
}

function appendInformation(container: HTMLElement, label: string, value: string): void {
    const group = document.createElement('vscode-form-group');
    const labelElement = document.createElement('vscode-label');
    labelElement.textContent = label;
    const text = document.createElement('span');
    text.className = 'block-information';
    text.textContent = value;
    group.append(labelElement, text);
    container.appendChild(group);
}

function requestPath(
    input: HTMLInputElement,
    kind: PathKind,
    filters?: Record<string, string[]>
): void {
    const requestId = String(++pickerRequestId);
    pendingPathInputs.set(requestId, input);
    vscode.postMessage({
        type: 'pickPropertyPath',
        requestId,
        kind,
        filters,
        currentValue: input.value,
    });
}

function propertyLabel(key: string, property: PropertyDefinition): string {
    const metadata = property.metadata as PropertyMetadata | undefined;
    return property.label ?? metadata?.label ?? key;
}

function createOpenSubmodelButton(block: BlockData): HTMLElement {
    const button = document.createElement('vscode-button');
    button.className = 'open-submodel';
    button.textContent = 'Open submodel';
    button.setAttribute('type', 'button');
    button.setAttribute('secondary', '');
    button.addEventListener('click', () => {
        // The file can be opened before applying the changes
        const property = block.properties[SUBMODEL_PATH_PROPERTY];
        const wrapper = getPropertyWrapper(SUBMODEL_PATH_PROPERTY);
        const value = wrapper ? readPropertyValue(wrapper, property as PropertyDefinition).value : property.value;
        vscode.postMessage({
            type: 'openSubmodel',
            block: { ...block, properties: { ...block.properties, [SUBMODEL_PATH_PROPERTY]: { ...property, value } } },
        });
    });
    return button;
}

function buildForm(block: BlockData): void {
    disposeCodeEditors();
    const container = document.createElement('vscode-form-container');
    const scrollArea = document.createElement('div');
    scrollArea.className = 'property-form-scroll';

    if (!onlyProperties) {
        appendInformation(scrollArea, 'Block Library', block.blockLibrary);
        appendInformation(scrollArea, 'Block Type', block.blockType);
        appendInformation(scrollArea, 'Block ID', block.id);

        scrollArea.append(
            createFieldGroup('Label', block.label),
            createFieldGroup('X', block.x, 'number'),
            createFieldGroup('Y', block.y, 'number')
        );
    }

    const properties = Object.entries(block.properties ?? {});
    if (properties.length > 0 && !onlyProperties) {
        const propertyDivider = document.createElement('vscode-divider');
        propertyDivider.className = 'property-section-divider';
        scrollArea.appendChild(propertyDivider);
    }

    for (const [key, property] of properties) {
        const definition = property as PropertyDefinition;
        const group = document.createElement('div');
        group.className = 'property-form-group';
        group.dataset.propertyGroup = key;
        const label = document.createElement('vscode-label');
        label.textContent = propertyLabel(key, definition);
        label.title = propertyLabel(key, definition);
        const description = definition.description ?? definition.metadata?.description;
        if (description) {
            label.title = `${label.title}: ${description}`;
        }
        group.append(
            label,
            renderPropertyEditor(key, definition, requestPath)
        );
        if (key === SUBMODEL_PATH_PROPERTY && isSubmodelBlock(block)) {
            group.append(createOpenSubmodelButton(block));
        }
        scrollArea.appendChild(group);
    }

    const validationMessage = document.createElement('div');
    validationMessage.id = 'validation-message';
    validationMessage.setAttribute('role', 'alert');
    validationMessage.setAttribute('aria-live', 'polite');
    container.appendChild(validationMessage);

    const buttons = document.createElement('div');
    buttons.className = 'form-actions';
    const cancelButton = document.createElement('vscode-button');
    cancelButton.textContent = 'Cancel';
    cancelButton.addEventListener('click', onCancel);
    const applyButton = document.createElement('vscode-button');
    applyButton.textContent = 'Apply';
    applyButton.addEventListener('click', () => onSave('apply'));
    const applyCloseButton = document.createElement('vscode-button');
    applyCloseButton.textContent = 'Apply & Close';
    applyCloseButton.setAttribute('appearance', 'cta');
    applyCloseButton.addEventListener('click', () => onSave('applyAndClose'));
    buttons.append(cancelButton, applyButton, applyCloseButton);

    const footer = document.createElement('div');
    footer.className = 'property-form-footer';
    footer.append(validationMessage, buttons);
    container.append(scrollArea, footer);

    const root = document.getElementById('app');
    if (root) {
        root.replaceChildren(container);
        mountCodeEditors(root, previewCodeOnBlur).catch(error => log.error('Could not load the code editor:', error));
    }
    updateVisibility();
    try {
        lastRequestedBlock = lastShownBlock = JSON.stringify(readUpdatedBlockFromForm());
    } catch {
        lastRequestedBlock = lastShownBlock = undefined; // Saved with a value that is not valid
    }
}

function getPropertyWrapper(key: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`.property-editor[data-property-key="${CSS.escape(key)}"]`);
}

function getPropertyGroup(key: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-property-group="${CSS.escape(key)}"]`);
}

function isPropertyVisible(property: PropertyDefinition): boolean {
    const properties = currentBlock?.properties ?? {};
    return Object.entries(getPropertyMetadata(property).visibleWhen ?? {}).every(([key, expected]) => {
        const other = properties[key] as PropertyDefinition | undefined;
        const wrapper = getPropertyWrapper(key);
        if (!other || !wrapper) {
            return true; // A wrong name must not make the property unreachable
        }
        let value: unknown;
        try {
            value = readPropertyValue(wrapper, other).value;
        } catch {
            return false; // Being edited, and not valid yet
        }
        if (typeof value === 'string' && (other.type === 'bool' || value.includes('${'))) {
            return true; // Only the toolkit knows the result of the expression
        }
        return Array.isArray(expected) ? expected.includes(value) : value === expected;
    });
}

function updateVisibility(): void {
    let hasVisibleCode = false;
    for (const [key, property] of Object.entries(currentBlock?.properties ?? {})) {
        const visible = isPropertyVisible(property as PropertyDefinition);
        const group = getPropertyGroup(key);
        if (group) {
            group.hidden = !visible;
        }
        hasVisibleCode ||= visible && property.type === 'code';
    }
    const toolbar = document.getElementById('preview-toolbar');
    if (toolbar) {
        toolbar.hidden = !hasVisibleCode || document.getElementById('props-area')?.dataset.hasPreview !== 'true';
    }
}

function readStandardFields(): { label: string, x: number, y: number } {
    const label = document.querySelector<HTMLInputElement>('#standard-label');
    const x = document.querySelector<HTMLInputElement>('#standard-x');
    const y = document.querySelector<HTMLInputElement>('#standard-y');
    if (!label || !x || !y) {
        throw new Error('The block form is incomplete.');
    }

    const xValue = x.valueAsNumber;
    const yValue = y.valueAsNumber;
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
        throw new Error('Block coordinates must be valid numbers.');
    }
    return { label: label.value, x: xValue, y: yValue };
}

function readUpdatedBlockFromForm(): BlockData {
    if (!currentBlock) {
        throw new Error('No block is selected.');
    }

    const updatedBlock: BlockData = {
        ...currentBlock,
        ...(onlyProperties ? {} : readStandardFields()),
        properties: {},
    };
    for (const [key, property] of Object.entries(currentBlock.properties ?? {})) {
        const wrapper = getPropertyWrapper(key);
        if (!wrapper) {
            throw new Error(`Editor for property "${key}" is missing.`);
        }
        let result: { value: unknown; language?: string };
        try {
            result = readPropertyValue(wrapper, property as PropertyDefinition);
        } catch (error) {
            if (!getPropertyGroup(key)?.hidden) {
                throw error;
            }
            result = { value: property.value }; // The user can not see it to correct it
        }
        updatedBlock.properties[key] = {
            ...property,
            value: result.value,
            ...(result.language ? { language: result.language } : {}),
        };
    }
    return updatedBlock;
}

function setPreviewStatus(message: string): void {
    const status = document.getElementById('preview-status');
    if (status) {
        status.textContent = message;
        status.hidden = message.length === 0;
    }
}

function requestHTMLPreview(silent = false): void {
    if (previewTimer !== undefined) {
        window.clearTimeout(previewTimer);
        previewTimer = undefined;
    }
    let updatedBlock: BlockData;
    try {
        updatedBlock = readUpdatedBlockFromForm();
    } catch (error) {
        if (!silent) {
            const details = error instanceof Error ? error.message : String(error);
            setPreviewStatus(`Preview not updated: ${details}`);
        }
        return;
    }

    const block = JSON.stringify(updatedBlock);
    if (pendingPreview?.block === block) {
        pendingPreview.silent &&= silent;
        return;
    }
    if (silent && (pendingPreview || block === lastRequestedBlock)) {
        return;
    }
    if (!silent) {
        setPreviewStatus('');
    }
    pendingPreview = { id: String(++previewRequestId), block, silent };
    lastRequestedBlock = block;
    vscode.postMessage({
        type: 'previewBlockHTML',
        requestId: pendingPreview.id,
        block: updatedBlock,
    });
}

function scheduleHTMLPreview(): void {
    if (!currentBlock) {
        return;
    }
    if (previewTimer !== undefined) {
        window.clearTimeout(previewTimer);
    }
    previewTimer = window.setTimeout(requestHTMLPreview, 250);
}

function previewCodeOnBlur(): void {
    if (!currentBlock) {
        return;
    }
    try {
        if (JSON.stringify(readUpdatedBlockFromForm()) === lastShownBlock) {
            return;
        }
    } catch {
        // The request shows the error
    }
    requestHTMLPreview();
}

// Returns the request that a message answers, or undefined if there is a newer one.
function finishPreview(requestId: unknown): { block: string; silent: boolean } | undefined {
    if (!pendingPreview || String(requestId) !== pendingPreview.id) {
        return undefined;
    }
    const finished = pendingPreview;
    pendingPreview = undefined;
    return finished;
}

function onSave(action: 'apply' | 'applyAndClose'): void {
    if (!currentBlock) {
        return;
    }

    try {
        vscode.postMessage({
            type: 'update',
            action,
            block: readUpdatedBlockFromForm(),
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const validationMessage = document.getElementById('validation-message');
        if (validationMessage) {
            validationMessage.textContent = message;
        }
    }
}

function onCancel(): void {
    vscode.postMessage({ type: 'cancel' });
}

const appRoot = document.getElementById('app');
const onFormChange = (event: Event): void => {
    // Code is not previewed at every key, but when the editor loses the focus or periodically
    if (event.target instanceof Element && event.target.closest('.monaco-editor')) {
        return;
    }
    updateVisibility();
    scheduleHTMLPreview();
};
appRoot?.addEventListener('input', onFormChange);
appRoot?.addEventListener('change', onFormChange);
appRoot?.addEventListener('click', event => {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-preview-change="true"]')) {
        scheduleHTMLPreview();
    }
});

document.getElementById('update-preview')?.addEventListener('click', () => requestHTMLPreview());

window.setInterval(() => {
    if (currentBlock && isCodeEditorFocused()) {
        requestHTMLPreview(true);
    }
}, codePreviewInterval);

document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.defaultPrevented) {
        return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
        return;
    }
    if (!target.closest('input, select')) {
        return;
    }
    if (target.closest('textarea, [contenteditable="true"], .monaco-editor, button, vscode-button')) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSave('applyAndClose');
}, true);

window.addEventListener('message', event => {
    const message = event.data;
    switch (message.type) {
        case 'updateBlock':
            if (previewTimer !== undefined) {
                window.clearTimeout(previewTimer);
                previewTimer = undefined;
            }
            pendingPreview = undefined;
            currentBlock = message.block;
            if (currentBlock) {
                buildForm(currentBlock);
            }
            if (message.htmlRequestId) {
                // The extension has already requested the html of the block, that arrives later
                pendingPreview = { id: message.htmlRequestId, block: lastRequestedBlock ?? '', silent: false };
            }
            break;
        case 'clearSelection':
            disposeCodeEditors();
            currentBlock = null;
            document.getElementById('app')?.replaceChildren(
                Object.assign(document.createElement('p'), { textContent: 'No block selected' })
            );
            break;
        case 'pathSelected': {
            const input = pendingPathInputs.get(String(message.requestId));
            pendingPathInputs.delete(String(message.requestId));
            if (input && typeof message.path === 'string') {
                input.value = message.path;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
            break;
        }
        case 'pathPickerError':
            pendingPathInputs.delete(String(message.requestId));
            log.error('Could not select property path:', message.error);
            break;
        case 'setBlockHTML': {
            const finished = typeof message.html === 'string' ? finishPreview(message.requestId) : undefined;
            if (!finished) {
                break;
            }
            lastShownBlock = finished.block;
            const plotArea = document.getElementById('plot-area');
            const propsArea = document.getElementById('props-area');
            const hasHtml = !message.html.startsWith('No HTML for block');
            if (plotArea) {
                // Keeps the height while the new plot is drawn, so that the form does not jump
                plotArea.style.minHeight = `${plotArea.offsetHeight}px`;
                window.setTimeout(() => { plotArea.style.minHeight = ''; }, 500);
                plotArea.replaceChildren();
                if (hasHtml) {
                    plotArea.innerHTML = message.html;
                    plotArea.querySelectorAll('script').forEach(previousScript => {
                        const script = document.createElement('script');
                        Array.from(previousScript.attributes).forEach(attribute => {
                            script.setAttribute(attribute.name, attribute.value);
                        });
                        script.textContent = previousScript.textContent;
                        if (script.src) {
                            script.async = false;
                        }
                        previousScript.replaceWith(script);
                    });
                }
                plotArea.hidden = !hasHtml;
            }
            propsArea?.classList.toggle('has-plot', hasHtml);
            propsArea?.classList.toggle('no-plot', !hasHtml);
            if (propsArea) {
                propsArea.dataset.hasPreview = String(hasHtml);
            }
            updateVisibility();
            setPreviewStatus('');
            break;
        }
        case 'blockHTMLPreviewError': {
            const finished = finishPreview(message.requestId);
            if (finished && !finished.silent) {
                lastShownBlock = finished.block;
                const propsArea = document.getElementById('props-area');
                if (propsArea) {
                    propsArea.dataset.hasPreview = 'true'; // To try it again after correcting the code
                }
                updateVisibility();
                setPreviewStatus(`Could not update block preview:\n${message.error}`);
            }
            break;
        }
        case 'refreshBlockHTML':
            // There are other results, or another theme
            if (currentBlock && !onlyProperties) {
                pendingPreview = undefined; // Its plot is already an old one
                requestHTMLPreview();
            }
            break;
        case LOG_SETTINGS_MESSAGE_TYPE:
            break; // Handled by sendLogsToExtension
        default:
            log.warn('Unknown message type:', message.type);
    }
});

vscode.postMessage({ type: 'ready' });
