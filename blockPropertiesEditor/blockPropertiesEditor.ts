import { BlockData } from '../shared/JsonTypes';
import '@vscode-elements/elements/dist/bundled.js';
import {
    disposeCodeEditors,
    mountCodeEditors,
    readPropertyValue,
    renderPropertyEditor,
} from './PropertyEditor';
import { PathKind, PropertyDefinition, PropertyMetadata } from './propertyTypes';

interface VsCodeApi {
    postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
let currentBlock: BlockData | null = null;
let pickerRequestId = 0;
let previewRequestId = 0;
let latestPreviewRequestId: string | undefined;
let previewTimer: number | undefined;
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

function buildForm(block: BlockData): void {
    disposeCodeEditors();
    const container = document.createElement('vscode-form-container');
    const scrollArea = document.createElement('div');
    scrollArea.className = 'property-form-scroll';

    appendInformation(scrollArea, 'Block Library', block.blockLibrary);
    appendInformation(scrollArea, 'Block Type', block.blockType);
    appendInformation(scrollArea, 'Block ID', block.id);

    scrollArea.append(
        createFieldGroup('Label', block.label),
        createFieldGroup('X', block.x, 'number'),
        createFieldGroup('Y', block.y, 'number')
    );

    const properties = Object.entries(block.properties ?? {});
    if (properties.length > 0) {
        const propertyDivider = document.createElement('vscode-divider');
        propertyDivider.className = 'property-section-divider';
        scrollArea.appendChild(propertyDivider);
    }

    for (const [key, property] of properties) {
        const definition = property as PropertyDefinition;
        const group = document.createElement('div');
        group.className = 'property-form-group';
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
        mountCodeEditors(root, scheduleHTMLPreview);
    }
}

function readUpdatedBlockFromForm(): BlockData {
    if (!currentBlock) {
        throw new Error('No block is selected.');
    }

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

    const updatedBlock: BlockData = {
        ...currentBlock,
        label: label.value,
        x: xValue,
        y: yValue,
        properties: {},
    };
    for (const [key, property] of Object.entries(currentBlock.properties ?? {})) {
        const wrapper = document.querySelector<HTMLElement>(
            `.property-editor[data-property-key="${CSS.escape(key)}"]`
        );
        if (!wrapper) {
            throw new Error(`Editor for property "${key}" is missing.`);
        }
        const result = readPropertyValue(wrapper, property as PropertyDefinition);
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

function scheduleHTMLPreview(): void {
    if (!currentBlock) {
        return;
    }

    const requestId = String(++previewRequestId);
    latestPreviewRequestId = requestId;
    setPreviewStatus('');
    if (previewTimer !== undefined) {
        window.clearTimeout(previewTimer);
    }
    previewTimer = window.setTimeout(() => {
        previewTimer = undefined;
        try {
            vscode.postMessage({
                type: 'previewBlockHTML',
                requestId,
                block: readUpdatedBlockFromForm(),
            });
        } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            setPreviewStatus(`Preview not updated: ${details}`);
        }
    }, 250);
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
appRoot?.addEventListener('input', scheduleHTMLPreview);
appRoot?.addEventListener('change', scheduleHTMLPreview);
appRoot?.addEventListener('click', event => {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-preview-change="true"]')) {
        scheduleHTMLPreview();
    }
});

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
            latestPreviewRequestId = undefined;
            currentBlock = message.block;
            if (currentBlock) {
                buildForm(currentBlock);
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
            console.error('Could not select property path:', message.error);
            break;
        case 'setBlockHTML': {
            if (String(message.requestId) !== latestPreviewRequestId || typeof message.html !== 'string') {
                break;
            }
            const plotArea = document.getElementById('plot-area');
            const propsArea = document.getElementById('props-area');
            const hasHtml = !message.html.startsWith('No HTML for block');
            if (plotArea) {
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
            setPreviewStatus('');
            break;
        }
        case 'blockHTMLPreviewError':
            if (String(message.requestId) === latestPreviewRequestId) {
                setPreviewStatus(`Could not update block preview: ${message.error}`);
            }
            break;
        default:
            console.warn('Unknown message type:', message.type);
    }
});

vscode.postMessage({ type: 'ready' });
