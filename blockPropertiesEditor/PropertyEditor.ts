import type * as monaco from 'monaco-editor/editor/editor.api.js';
import type { VscodeCheckbox } from '@vscode-elements/elements/dist/vscode-checkbox/vscode-checkbox.js';

import {
    EnumOption,
    getEnumOptions,
    getPropertyMetadata,
    PathPicker,
    PathKind,
    PropertyDefinition,
} from './propertyTypes';
import { getLogger } from '../shared/Log';

const log = getLogger('rendering');

const codeEditors = new Map<string, monaco.editor.IStandaloneCodeEditor>();
const codeLanguages = ['python', 'javascript', 'typescript', 'json', 'html', 'css', 'yaml', 'sql', 'shell', 'cpp', 'plaintext'];

type ArrayItemControl = HTMLInputElement | HTMLSelectElement | VscodeCheckbox;

function isVscodeCheckbox(element: Element): element is VscodeCheckbox {
    return element.localName === 'vscode-checkbox';
}

const numericTypes = ['int', 'float', 'double'];

function isMatrixType(type: string): boolean {
    return /^matrix(?:<.+>)?$/.test(type);
}

function isArrayType(type: string): boolean {
    return type.endsWith('[]') || /^vector(?:<.+>)?$/.test(type);
}

function getItemType(property: PropertyDefinition): string {
    const type = property.type;
    if (type.endsWith('[]')) {
        return property.itemType ?? type.slice(0, -2);
    }
    return type.match(/^(?:matrix|vector)<(.+)>$/)?.[1] ?? property.itemType ?? 'double';
}

// The ones whose expressions are evaluated by the toolkit
function canBeExpression(itemType: string): boolean {
    return numericTypes.includes(itemType) || itemType === 'complex_double' || itemType.endsWith('DataType');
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

function markAsExpression(input: HTMLInputElement, type: string): void {
    if (!canBeExpression(type)) {
        return;
    }
    input.spellcheck = false;
    const help = 'A number, or an expression such as 2*pi*f, that can use the variables of the initialization script';
    input.title = input.title ? `${input.title}\n${help}` : help;
}

const EXPRESSION_OPTION = 'Expression…';

/** Text input for the values that can not be written in the normal editor, that is hidden meanwhile */
function createExpressionInput(property: PropertyDefinition, value: string | undefined, help: string): HTMLInputElement {
    const input = createInput('text', value, Boolean(getPropertyMetadata(property).readonly), help);
    input.dataset.scalarExpression = 'true';
    input.spellcheck = false;
    input.hidden = value === undefined;
    return input;
}

/** A dropdown, whose last option is to write an expression, for example with a parameter of a submodel */
function renderEnum(property: PropertyDefinition): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const expression = typeof property.value === 'string' && property.value.includes('${') ? property.value : undefined;
    const select = document.createElement('select');
    select.className = 'property-input';
    select.disabled = Boolean(metadata.readonly);
    select.title = metadata.description ?? '';
    addOptions(select, getEnumOptions(metadata.options), expression === undefined ? property.value : undefined);
    select.add(new Option(EXPRESSION_OPTION, EXPRESSION_OPTION));

    const input = createExpressionInput(property, expression, 'The name of an option, where ${name} is the value of a variable');
    if (expression !== undefined) {
        select.value = EXPRESSION_OPTION;
    }
    select.addEventListener('change', () => {
        input.hidden = select.value !== EXPRESSION_OPTION;
        if (!input.hidden) {
            input.value ||= '${}';
            input.focus();
            input.setSelectionRange(input.value.length - 1, input.value.length - 1);
        }
    });

    const host = document.createElement('div');
    host.className = 'expression-host';
    host.append(select, input);
    return host;
}

function renderBool(property: PropertyDefinition): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const text = String(property.value ?? '');
    const expression = typeof property.value === 'string' && !/^(true|false|)$/i.test(text.trim()) ? text : undefined;
    const checkbox = document.createElement('vscode-checkbox');
    checkbox.checked = text.trim().toLowerCase() === 'true';
    checkbox.disabled = Boolean(metadata.readonly);
    checkbox.title = metadata.description ?? '';
    const input = createExpressionInput(property, expression, 'An expression, that can use the variables of the initialization script');

    const modeButton = document.createElement('vscode-button');
    modeButton.setAttribute('type', 'button');
    modeButton.setAttribute('secondary', '');
    modeButton.dataset.previewChange = 'true';
    setDisabled(modeButton, Boolean(metadata.readonly));
    const update = (): void => {
        checkbox.hidden = !input.hidden;
        modeButton.textContent = input.hidden ? 'Edit as expression' : 'Edit as checkbox';
    };
    modeButton.addEventListener('click', () => {
        input.hidden = !input.hidden;
        input.value ||= checkbox.checked ? 'True' : 'False';
        update();
    });
    update();

    const host = document.createElement('div');
    host.className = 'expression-host';
    host.append(checkbox, input, modeButton);
    return host;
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
    description?: string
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
        const field = createInput('text', value, readonly, description);
        markAsExpression(field, itemType);
        input = field;
    }
    return input;
}

function renderArray(property: PropertyDefinition, values: unknown[], pathPicker: PathPicker): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const itemType = getItemType(property);
    const options = getEnumOptions(metadata.options);
    const container = document.createElement('div');
    container.className = 'collection-editor';
    container.dataset.collectionKind = 'array';
    container.dataset.itemType = itemType;

    const addRow = (value: unknown = ''): void => {
        const row = document.createElement('div');
        row.className = 'collection-row';
        const input = makeArrayItem(itemType, value, options, Boolean(metadata.readonly), metadata.description);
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
    const itemType = getItemType(property);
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
                metadata.description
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
                metadata.description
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

// Text of an array or matrix, as it would be written on an expression. The items can be expressions too.
function formatCollection(value: unknown): string {
    return Array.isArray(value) ? `[${value.map(formatCollection).join(', ')}]` : String(value);
}

function readRawItems(list: HTMLElement): unknown[] {
    const readText = (input: Element): string => (input as HTMLInputElement).value.trim();
    if (list.dataset.collectionKind === 'matrix') {
        return Array.from(list.querySelectorAll('.matrix-row'))
            .map(row => Array.from(row.querySelectorAll('[data-matrix-cell="true"]')).map(readText))
            .filter(row => row.some(text => text));
    }
    return Array.from(list.querySelectorAll('[data-collection-value="true"]')).map(readText).filter(text => text);
}

// Values of a collection written only with numbers, or undefined if it can not be shown as a list
function parseCollection(text: string, isMatrix: boolean): unknown[] | undefined {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return undefined;
    }
    const isListOfNumbers = (list: unknown): boolean => Array.isArray(list) && list.every(item => typeof item === 'number');
    const isValid = isMatrix ? Array.isArray(value) && value.every(isListOfNumbers) : isListOfNumbers(value);
    return isValid ? value as unknown[] : undefined;
}

/**
 * Editor of an array or matrix item by item, that can be changed to a single expression for all of it.
 */
function renderCollection(property: PropertyDefinition, pathPicker: PathPicker): HTMLElement {
    const metadata = getPropertyMetadata(property);
    const isMatrix = isMatrixType(property.type);
    const renderList = (values: unknown[]): HTMLElement => isMatrix
        ? renderMatrix(property, values as unknown[][])
        : renderArray(property, values, pathPicker);

    const savedExpression = typeof property.value === 'string' ? property.value : undefined;
    const savedValues = savedExpression === undefined ? property.value : parseCollection(savedExpression, isMatrix);
    let list = renderList(Array.isArray(savedValues) ? savedValues : []);
    if (savedExpression === undefined && !canBeExpression(getItemType(property))) {
        return list;
    }

    const host = document.createElement('div');
    host.className = 'collection-host';
    const expression = createInput('text', savedExpression, Boolean(metadata.readonly), metadata.description);
    expression.dataset.collectionExpression = 'true';
    expression.placeholder = isMatrix ? 'np.eye(2)' : 'np.linspace(0, 1, 11)';
    markAsExpression(expression, 'double');

    const modeButton = document.createElement('vscode-button');
    modeButton.setAttribute('type', 'button');
    modeButton.setAttribute('secondary', '');
    modeButton.dataset.previewChange = 'true';
    setDisabled(modeButton, Boolean(metadata.readonly));

    const setExpressionMode = (isExpression: boolean): void => {
        host.dataset.expressionMode = String(isExpression);
        expression.hidden = !isExpression;
        list.hidden = isExpression;
        modeButton.textContent = isExpression ? 'Edit item by item' : 'Edit as expression';
    };
    modeButton.addEventListener('click', () => {
        const isExpression = host.dataset.expressionMode !== 'true';
        if (isExpression) {
            const items = canBeExpression(getItemType(property)) ? readRawItems(list) : [];
            if (items.length > 0) {
                expression.value = formatCollection(items);
            }
        } else {
            const values = parseCollection(expression.value, isMatrix);
            if (values) {
                const newList = renderList(values);
                list.replaceWith(newList);
                list = newList;
            }
        }
        setExpressionMode(isExpression);
    });

    host.append(list, expression, modeButton);
    setExpressionMode(savedExpression !== undefined && !savedValues);
    return host;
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
    } else if (isMatrixType(type) || isArrayType(type)) {
        control = renderCollection(property, pathPicker);
    } else if (type === 'bool') {
        control = renderBool(property);
    } else if (type === 'enum' && metadata.options?.length) {
        control = renderEnum(property);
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
        const input = createInput('text', property.value, Boolean(metadata.readonly), metadata.description);
        input.dataset.scalarValue = 'true';
        markAsExpression(input, type);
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

/** Creates the editors of the code. Until then, the properties have the value that they had. */
export async function mountCodeEditors(root: HTMLElement, onBlur?: () => void): Promise<void> {
    const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-code-property]'));
    if (elements.length === 0) {
        return;
    }
    // It is much bigger than the rest of the page, and most of the blocks do not have code
    const monaco = await import('monaco-editor/editor/editor.api.js');

    for (const element of elements) {
        const key = element.dataset.codeProperty!;
        const host = element.querySelector<HTMLElement>('.monaco-editor-host');
        const languageSelect = element.querySelector<HTMLSelectElement>('.code-language');
        if (!host || !languageSelect || !element.isConnected) {
            continue; // The form can be another one now
        }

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

        log.debug(() => `Monaco editor initialized: ${key}`);
    }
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
    if (numericTypes.includes(itemType)) {
        return parseNumberOrExpression(input.value, itemType, property, 'Array values');
    }
    return input.value;
}

/**
 * The number, or the text of the expression if it is not a number. The toolkit evaluates and validates the expressions.
 */
function parseNumberOrExpression(text: string, type: string, property: PropertyDefinition, name: string): number | string {
    const expression = text.trim();
    if (!expression) {
        throw new Error(`${name} must be a number or an expression.`);
    }
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(expression)) {
        return expression;
    }
    const metadata = getPropertyMetadata(property);
    const value = Number(expression);
    if (!Number.isFinite(value) || (type === 'int' && !Number.isInteger(value))) {
        throw new Error(`${name} must be a valid ${type} value.`);
    }
    if (metadata.min !== undefined && value < metadata.min) {
        throw new Error(`${name} must be at least ${metadata.min}.`);
    }
    if (metadata.max !== undefined && value > metadata.max) {
        throw new Error(`${name} must be at most ${metadata.max}.`);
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
        return {
            value: editor ? editor.getValue() : wrapper.querySelector<HTMLElement>('.code-editor')!.dataset.codeValue,
            language: wrapper.querySelector<HTMLSelectElement>('.code-language')!.value,
        };
    }
    if (wrapper.dataset.readonlyObject === 'true') {
        return { value: property.value };
    }
    const scalarExpression = wrapper.querySelector<HTMLInputElement>('[data-scalar-expression="true"]:not([hidden])');
    if (scalarExpression) {
        const expression = scalarExpression.value.trim();
        if (!expression) {
            throw new Error(`${getPropertyMetadata(property).label ?? wrapper.dataset.propertyKey} must have an expression.`);
        }
        return { value: expression };
    }
    const collectionExpression = wrapper.querySelector<HTMLInputElement>(
        '[data-expression-mode="true"] > [data-collection-expression="true"]'
    );
    if (collectionExpression) {
        const expression = collectionExpression.value.trim();
        if (!expression) {
            throw new Error(`${getPropertyMetadata(property).label ?? wrapper.dataset.propertyKey} must have an expression.`);
        }
        return { value: expression };
    }
    if (isMatrixType(type)) {
        const cells = Array.from(wrapper.querySelectorAll<HTMLElement>('.matrix-row'));
        const itemType = getItemType(property);
        const value = cells.map(row => Array.from(row.querySelectorAll<ArrayItemControl>('[data-matrix-cell="true"]'))
            .map(input => parseItemValue(input, itemType, property)));
        return { value };
    }
    if (isArrayType(type)) {
        const itemType = getItemType(property);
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
    if (numericTypes.includes(type)) {
        const name = getPropertyMetadata(property).label ?? wrapper.dataset.propertyKey ?? type;
        return { value: parseNumberOrExpression(input.value, type, property, name) };
    }
    return { value: input.value };
}
