import * as monaco from 'monaco-editor/editor/editor.api.js';
import type { VscodeCheckbox } from '@vscode-elements/elements/dist/vscode-checkbox/vscode-checkbox.js';

import {
    EnumOption,
    getEnumOptions,
    getPropertyMetadata,
    PathPicker,
    PathKind,
    PropertyDefinition,
} from './propertyTypes';

const codeEditors = new Map<string, monaco.editor.IStandaloneCodeEditor>();
const codeLanguages = ['python', 'javascript', 'typescript', 'json', 'html', 'css', 'yaml', 'sql', 'shell', 'cpp', 'plaintext'];

type ArrayItemControl = HTMLInputElement | HTMLSelectElement | VscodeCheckbox;

function isVscodeCheckbox(element: Element): element is VscodeCheckbox {
    return element.localName === 'vscode-checkbox';
}

function setDisabled(element: HTMLElement, disabled: boolean): void {
    if (disabled) {
        element.setAttribute('disabled', '');
    }
}

function createInput(type: string, value: unknown, readonly: boolean, description?: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = type;
    input.className = 'property-input';
    input.value = value == null ? '' : String(value);
    input.readOnly = readonly;
    if (type === 'checkbox' || type === 'color') {
        input.disabled = readonly;
    }
    if (description) {
        input.title = description;
    }
    return input;
}

function addOptions(select: HTMLSelectElement, options: EnumOption[], currentValue: unknown): void {
    for (const option of options) {
        const element = document.createElement('option');
        element.value = option.value;
        element.textContent = option.label;
        select.appendChild(element);
    }
    const value = currentValue == null ? '' : String(currentValue);
    if (value && !options.some(option => option.value === value)) {
        const legacyOption = document.createElement('option');
        legacyOption.value = value;
        legacyOption.textContent = value;
        select.appendChild(legacyOption);
    }
    select.value = value;
}

function makeArrayItem(
    itemType: string,
    value: unknown,
    options: EnumOption[],
    readonly: boolean,
    description?: string,
    metadata = getPropertyMetadata({ type: itemType, value })
): HTMLElement {
    let input: HTMLElement;
    if (itemType === 'bool') {
        const checkbox = document.createElement('vscode-checkbox');
        checkbox.checked = value === true || value === 'true';
        checkbox.disabled = readonly;
        checkbox.title = description ?? '';
        input = checkbox;
    } else if (itemType === 'enum' && options.length > 0) {
        const select = document.createElement('select');
        select.className = 'property-input';
        select.disabled = readonly;
        addOptions(select, options, value);
        input = select;
    } else {
        const inputType = itemType === 'int' || itemType === 'float' || itemType === 'double'
            ? 'number'
            : 'text';
        const field = createInput(inputType, value, readonly, description);
        if (itemType === 'int') {
            field.step = String(metadata.step ?? '1');
        } else if (inputType === 'number') {
            field.step = String(metadata.step ?? 'any');
        }
        if (metadata.min !== undefined) {
            field.min = String(metadata.min);
        }
        if (metadata.max !== undefined) {
            field.max = String(metadata.max);
        }
        input = field;
    }
    return input;
}

function renderArray(
    type: string,
    values: unknown[],
    property: PropertyDefinition,
    pathPicker: PathPicker
): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const itemType = property.itemType ?? type.slice(0, -2);
    const options = getEnumOptions(metadata.options);
    const container = document.createElement('div');
    container.className = 'collection-editor';
    container.dataset.collectionKind = 'array';
    container.dataset.itemType = itemType;

    const addRow = (value: unknown = ''): void => {
        const row = document.createElement('div');
        row.className = 'collection-row';
        const input = makeArrayItem(itemType, value, options, Boolean(metadata.readonly), metadata.description, metadata);
        input.dataset.collectionValue = 'true';
        row.appendChild(input);

        if (itemType === 'file' || itemType === 'directory') {
            const browseButton = document.createElement('vscode-button');
            browseButton.textContent = 'Browse…';
            browseButton.setAttribute('type', 'button');
            setDisabled(browseButton, Boolean(metadata.readonly));
            browseButton.addEventListener('click', () => {
                if (input instanceof HTMLInputElement) {
                    pathPicker(input, itemType, metadata.filters);
                }
            });
            row.appendChild(browseButton);
        }

        const removeButton = document.createElement('vscode-button');
        removeButton.textContent = 'Remove';
        removeButton.setAttribute('type', 'button');
        removeButton.dataset.previewChange = 'true';
        setDisabled(removeButton, Boolean(metadata.readonly));
        removeButton.addEventListener('click', () => row.remove());
        row.appendChild(removeButton);
        container.insertBefore(row, addButton);
    };

    const addButton = document.createElement('vscode-button');
    addButton.textContent = 'Add item';
    addButton.setAttribute('type', 'button');
    addButton.dataset.previewChange = 'true';
    setDisabled(addButton, Boolean(metadata.readonly));
    addButton.addEventListener('click', () => addRow(itemType === 'bool' ? false : ''));
    container.appendChild(addButton);
    values.forEach(value => addRow(value));
    return container;
}

function renderMatrix(property: PropertyDefinition, values: unknown[][]): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const matrix = document.createElement('div');
    matrix.className = 'matrix-editor';
    matrix.dataset.collectionKind = 'matrix';
    const itemType = property.type.match(/^matrix<(.+)>$/)?.[1] ?? property.itemType ?? 'double';
    let columns = Math.max(1, ...values.map(row => row.length));
    const rows = values.length ? values : [Array(columns).fill('')];

    const addRow = (valuesForRow: unknown[] = Array(columns).fill('')): void => {
        const row = document.createElement('div');
        row.className = 'matrix-row';
        for (let column = 0; column < columns; column += 1) {
            const input = makeArrayItem(
                itemType,
                valuesForRow[column] ?? '',
                [],
                Boolean(metadata.readonly),
                metadata.description,
                metadata
            );
            input.dataset.matrixCell = 'true';
            row.appendChild(input);
        }
        const removeButton = document.createElement('vscode-button');
        removeButton.textContent = 'Remove row';
        removeButton.setAttribute('type', 'button');
        removeButton.dataset.previewChange = 'true';
        setDisabled(removeButton, Boolean(metadata.readonly));
        removeButton.addEventListener('click', () => row.remove());
        row.appendChild(removeButton);
        matrix.insertBefore(row, controls);
    };

    const controls = document.createElement('div');
    controls.className = 'matrix-controls';
    const addRowButton = document.createElement('vscode-button');
    addRowButton.textContent = 'Add row';
    addRowButton.setAttribute('type', 'button');
    addRowButton.dataset.previewChange = 'true';
    setDisabled(addRowButton, Boolean(metadata.readonly));
    addRowButton.addEventListener('click', () => addRow());
    const addColumnButton = document.createElement('vscode-button');
    addColumnButton.textContent = 'Add column';
    addColumnButton.setAttribute('type', 'button');
    addColumnButton.dataset.previewChange = 'true';
    setDisabled(addColumnButton, Boolean(metadata.readonly));
    addColumnButton.addEventListener('click', () => {
        columns += 1;
        matrix.querySelectorAll<HTMLElement>('.matrix-row').forEach(row => {
            const input = makeArrayItem(
                itemType,
                '',
                [],
                Boolean(metadata.readonly),
                metadata.description,
                metadata
            );
            input.dataset.matrixCell = 'true';
            row.insertBefore(input, row.lastElementChild);
        });
    });
    controls.append(addRowButton, addColumnButton);
    matrix.appendChild(controls);
    rows.forEach(row => addRow(row));
    return matrix;
}

export function renderPropertyEditor(
    key: string,
    property: PropertyDefinition,
    pathPicker: PathPicker
): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const wrapper = document.createElement('div');
    wrapper.className = 'property-editor';
    wrapper.dataset.propertyKey = key;
    wrapper.dataset.propertyType = property.type;

    const type = property.type;
    let control: HTMLElement;

    if (type === 'code') {
        const editor = document.createElement('div');
        editor.className = 'code-editor';
        editor.dataset.codeProperty = key;
        editor.dataset.codeValue = property.value == null ? '' : String(property.value);
        editor.dataset.codeLanguage = metadata.language && codeLanguages.includes(metadata.language)
            ? metadata.language
            : 'python';
        editor.dataset.codeReadonly = String(Boolean(metadata.readonly));

        const languageRow = document.createElement('div');
        languageRow.className = 'code-language-row';
        const languageLabel = document.createElement('label');
        languageLabel.textContent = 'Language';
        const languageSelect = document.createElement('select');
        languageSelect.className = 'property-input code-language';
        for (const language of codeLanguages) {
            const option = document.createElement('option');
            option.value = language;
            option.textContent = language;
            languageSelect.appendChild(option);
        }
        languageSelect.value = editor.dataset.codeLanguage;
        languageSelect.disabled = Boolean(metadata.readonly);
        languageRow.append(languageLabel, languageSelect);

        const host = document.createElement('div');
        host.className = 'monaco-editor-host';
        editor.append(languageRow, host);
        control = editor;
    } else if (/^matrix(?:<.+>)?$/.test(type)) {
        control = renderMatrix(property, Array.isArray(property.value) ? property.value : []);
    } else if (type.endsWith('[]') || /^vector(?:<.+>)?$/.test(type)) {
        const arrayType = type.startsWith('vector')
            ? `${type.match(/^vector<(.+)>$/)?.[1] ?? property.itemType ?? 'double'}[]`
            : type;
        control = renderArray(arrayType, Array.isArray(property.value) ? property.value : [], property, pathPicker);
    } else if (type === 'bool') {
        const checkbox = document.createElement('vscode-checkbox');
        checkbox.checked = property.value === true || property.value === 'true';
        checkbox.disabled = Boolean(metadata.readonly);
        checkbox.title = metadata.description ?? '';
        control = checkbox;
    } else if (type === 'enum' && metadata.options?.length) {
        const select = document.createElement('select');
        select.className = 'property-input';
        select.disabled = Boolean(metadata.readonly);
        select.title = metadata.description ?? '';
        addOptions(select, getEnumOptions(metadata.options), property.value);
        control = select;
    } else if (type === 'file' || type === 'directory') {
        const pathRow = document.createElement('div');
        pathRow.className = 'path-editor';
        const input = createInput('text', property.value, Boolean(metadata.readonly), metadata.description);
        input.classList.add('path-input');
        const button = document.createElement('vscode-button');
        button.textContent = 'Browse…';
        button.setAttribute('type', 'button');
        setDisabled(button, Boolean(metadata.readonly));
        button.addEventListener('click', () => pathPicker(input, type as PathKind, metadata.filters));
        pathRow.append(input, button);
        control = pathRow;
    } else if (type === 'multiline' || type === 'expression') {
        const textarea = document.createElement('textarea');
        textarea.className = 'property-input multiline-editor';
        textarea.value = property.value == null ? '' : String(property.value);
        textarea.readOnly = Boolean(metadata.readonly);
        textarea.title = metadata.description ?? '';
        control = textarea;
    } else if (type === 'color') {
        const input = createInput('color', property.value ?? '#000000', Boolean(metadata.readonly), metadata.description);
        control = input;
    } else if (property.value !== null && typeof property.value === 'object') {
        const display = document.createElement('pre');
        display.className = 'readonly-value';
        display.textContent = JSON.stringify(property.value, null, 2);
        wrapper.dataset.readonlyObject = 'true';
        control = display;
    } else {
        const inputType = type === 'int' || type === 'float' || type === 'double' ? 'number' : 'text';
        const input = createInput(inputType, property.value, Boolean(metadata.readonly), metadata.description);
        input.dataset.scalarValue = 'true';
        if (type === 'int') {
            input.step = String(metadata.step ?? '1');
        } else if (inputType === 'number') {
            input.step = String(metadata.step ?? 'any');
        }
        if (metadata.min !== undefined) {
            input.min = String(metadata.min);
        }
        if (metadata.max !== undefined) {
            input.max = String(metadata.max);
        }
        control = input;
    }

    wrapper.appendChild(control);
    if (metadata.unit) {
        const unit = document.createElement('span');
        unit.className = 'property-unit';
        unit.textContent = metadata.unit;
        wrapper.appendChild(unit);
    }
    return wrapper;
}

export function mountCodeEditors(root: HTMLElement, onBlur?: () => void): void {
    const elements = root.querySelectorAll<HTMLElement>('[data-code-property]');

    elements.forEach(element => {
        const key = element.dataset.codeProperty!;
        const host = element.querySelector<HTMLElement>('.monaco-editor-host');
        const languageSelect = element.querySelector<HTMLSelectElement>('.code-language');
        if (!host || !languageSelect) {
            return;
        }

        // Dispose previous instance, if any.
        codeEditors.get(key)?.dispose();

        // Create editor.
        const editor = monaco.editor.create(host, {
            value: element.dataset.codeValue ?? '',
            language: languageSelect.value,
            theme: 'vs-dark',
            automaticLayout: true,
            // VS Code pastes in webviews with document.execCommand('paste'), which only works
            // if the editor takes its input from a text area.
            editContext: false,
            minimap: {
                enabled: false
            },
            readOnly: element.dataset.codeReadonly === 'true'
        });

        codeEditors.set(key, editor);
        editor.onDidBlurEditorWidget(() => onBlur?.());

        languageSelect.addEventListener('change', () => {
            monaco.editor.setModelLanguage(editor.getModel()!, languageSelect.value);
        });

        // Force initial layout after DOM rendering.
        requestAnimationFrame(() => {
            editor.layout();
        });

        console.log(`Monaco editor initialized: ${key}`);
    });
}

export function isCodeEditorFocused(): boolean {
    return [...codeEditors.values()].some(editor => editor.hasWidgetFocus());
}

export function disposeCodeEditors(): void {
    codeEditors.forEach(editor => editor.dispose());
    codeEditors.clear();
}

function parseItemValue(
    input: ArrayItemControl,
    itemType: string,
    property: PropertyDefinition
): unknown {
    if (itemType === 'bool') {
        if (input instanceof HTMLInputElement) {
            return input.checked;
        }
        if (isVscodeCheckbox(input)) {
            return input.checked;
        }
        throw new Error('Boolean array item editor is invalid.');
    }
    if (itemType === 'int' || itemType === 'float' || itemType === 'double') {
        if (!(input instanceof HTMLInputElement)) {
            throw new Error(`Numeric ${itemType} array item editor is invalid.`);
        }
        const numeric = input.valueAsNumber;
        if (!Number.isFinite(numeric) || (itemType === 'int' && !Number.isInteger(numeric))) {
            throw new Error(`Enter a valid ${itemType} value.`);
        }
        const metadata = getPropertyMetadata(property);
        if (metadata.min !== undefined && numeric < metadata.min) {
            throw new Error(`Array values must be at least ${metadata.min}.`);
        }
        if (metadata.max !== undefined && numeric > metadata.max) {
            throw new Error(`Array values must be at most ${metadata.max}.`);
        }
        if (input.validity.stepMismatch) {
            throw new Error(`Array values must use steps of ${metadata.step ?? (itemType === 'int' ? 1 : 'any')}.`);
        }
        return numeric;
    }
    return input.value;
}

function validateNumber(input: HTMLInputElement, type: string, property: PropertyDefinition): number {
    const metadata = getPropertyMetadata(property);
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || (type === 'int' && !Number.isInteger(value))) {
        throw new Error(`${metadata.label ?? type} must be a valid ${type} value.`);
    }
    if (metadata.min !== undefined && value < metadata.min) {
        throw new Error(`${metadata.label ?? type} must be at least ${metadata.min}.`);
    }
    if (metadata.max !== undefined && value > metadata.max) {
        throw new Error(`${metadata.label ?? type} must be at most ${metadata.max}.`);
    }
    if (input.validity.stepMismatch) {
        throw new Error(`${metadata.label ?? type} must use steps of ${metadata.step ?? (type === 'int' ? 1 : 'any')}.`);
    }
    return value;
}

export function readPropertyValue(
    wrapper: HTMLElement,
    property: PropertyDefinition
): { value: unknown; language?: string } {
    const type = property.type;
    if (type === 'code') {
        const editor = codeEditors.get(wrapper.dataset.propertyKey!);
        const language = wrapper.querySelector<HTMLSelectElement>('.code-language')?.value;
        if (!editor || !language) {
            throw new Error(`Code editor for ${wrapper.dataset.propertyKey} is not ready.`);
        }
        return { value: editor.getValue(), language };
    }
    if (wrapper.dataset.readonlyObject === 'true') {
        return { value: property.value };
    }
    if (/^matrix(?:<.+>)?$/.test(type)) {
        const cells = Array.from(wrapper.querySelectorAll<HTMLElement>('.matrix-row'));
        const itemType = type.match(/^matrix<(.+)>$/)?.[1] ?? property.itemType ?? 'double';
        const value = cells.map(row => Array.from(row.querySelectorAll<ArrayItemControl>('[data-matrix-cell="true"]'))
            .map(input => parseItemValue(input, itemType, property)));
        return { value };
    }
    if (type.endsWith('[]') || /^vector(?:<.+>)?$/.test(type)) {
        const itemType = type.startsWith('vector')
            ? type.match(/^vector<(.+)>$/)?.[1] ?? property.itemType ?? 'double'
            : property.itemType ?? type.slice(0, -2);
        const value = Array.from(wrapper.querySelectorAll<ArrayItemControl>('[data-collection-value="true"]'))
            .map(input => parseItemValue(input, itemType, property));
        return { value };
    }
    if (type === 'bool') {
        const checkbox = wrapper.querySelector('vscode-checkbox');
        if (!checkbox) {
            throw new Error(`No editor found for property ${wrapper.dataset.propertyKey}.`);
        }
        return { value: checkbox.checked };
    }
    const input = wrapper.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        'input, select, textarea'
    );
    if (!input) {
        throw new Error(`No editor found for property ${wrapper.dataset.propertyKey}.`);
    }
    if (type === 'int' || type === 'float' || type === 'double') {
        return { value: validateNumber(input as HTMLInputElement, type, property) };
    }
    return { value: input.value };
}
