// The window with the properties of a block, and the plot or any other information of it
import * as path from 'path';
import * as vscode from 'vscode';
import { BlockData } from '../../shared/JsonTypes';
import { havePropertiesSameDefinition } from '../../shared/Submodels';
import { LOG_MESSAGE_TYPE, getLogger } from '../../shared/Log';
import { connectWebviewLogs } from '../logging';
import { getPathFromFolder } from '../paths';
import { ResultsWatcher } from '../simulation/ResultsWatcher';

const log = getLogger('document');
const serverLog = getLogger('server');

export interface PropertiesPanelOptions {
    /** Of what is edited, that only has one window */
    key: string;
    /** The editor of the document. The window is closed with it. */
    owner: vscode.WebviewPanel;
    title: string;
    block: BlockData;
    /** The selected paths are relative to its folder */
    documentPath: string;
    /** Only shows the properties, for something that is not a block of the diagram */
    onlyProperties?: boolean;
    previewLabel?: string;
    /** The html is requested again when the file of the results changes, if it has one */
    requestHtml: (block: BlockData, setResultsPath: (path: string | undefined) => void) => Promise<string>;
    /** Saves the block, that was the original one before the user edited it. Returns it as it is after that. */
    save: (block: BlockData, original: BlockData) => Promise<BlockData | undefined>;
    openSubmodel: (block: BlockData) => Promise<void>;
}

// The windows that are open, by their key
const openPanels = new Map<string, vscode.WebviewPanel>();

/** Opens the window, or returns to it if it was already open */
export async function openPropertiesPanel(extensionUri: vscode.Uri, options: PropertiesPanelOptions): Promise<void> {
    const openPanel = openPanels.get(options.key);
    if (openPanel) {
        openPanel.reveal(openPanel.viewColumn); // Without the column it would be moved to the active one
        return;
    }

    let block = options.block;
    let isOpen = true;
    const results = new ResultsWatcher(() => refreshHtml());
    const setResultsPath = (path: string | undefined): void => {
        if (isOpen) { results.watch(path); }
    };
    const getHtmlMessage = async (requestId: string, block: BlockData): Promise<object> => {
        try {
            return { type: 'setBlockHTML', requestId, html: await options.requestHtml(block, setResultsPath) };
        } catch (error) {
            // It is shown in the window, as the error can be in one of the properties
            serverLog.error('Error on python server while getting block HTML:', error);
            return { type: 'blockHTMLPreviewError', requestId, error: error instanceof Error ? error.message : String(error) };
        }
    };
    // The window does not wait for it to be opened
    let firstHtml: Promise<object> | undefined = getHtmlMessage('initial', block);

    const panel = vscode.window.createWebviewPanel(
        'pysyslink-plot',
        options.title,
        // Not in the active column, that can be the window of another block
        options.owner.viewColumn ?? vscode.ViewColumn.Active,
        // The changes that are not applied would be lost
        { enableScripts: true, retainContextWhenHidden: true }
    );
    openPanels.set(options.key, panel);
    // The page requests it, with what is written in the form
    const refreshHtml = (): void => { void panel.webview.postMessage({ type: 'refreshBlockHTML' }); };
    const disposables: vscode.Disposable[] = [
        // It could not be saved without the editor
        options.owner.onDidDispose(() => panel.dispose()),
        // The page changes its own colors, but not the ones of the plot
        vscode.window.onDidChangeActiveColorTheme(refreshHtml),
        results
    ];
    panel.onDidDispose(() => {
        isOpen = false;
        openPanels.delete(options.key);
        disposables.forEach(d => d.dispose());
    });
    const postHtml = async (message: Promise<object>): Promise<void> => {
        const html = await message;
        if (isOpen) {
            await panel.webview.postMessage(html);
        }
    };

    await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
    await vscode.commands.executeCommand('workbench.action.toggleCompactAuxiliaryWindow');
    if (!isOpen) {
        return;
    }
    disposables.push(connectWebviewLogs(panel.webview));

    const scriptUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'blockPropertiesEditor', 'blockPropertiesEditor.js'));
    const cssUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'blockPropertiesEditor', 'blockPropertiesEditor.css'));

    // Wire messages from the webview
    disposables.push(panel.webview.onDidReceiveMessage(async (msg: any) => {
        switch (msg.type) {
            case 'ready':
                // Webview ready - send selected block data
                panel.webview.postMessage({ type: 'updateBlock', block, htmlRequestId: 'initial' });
                void postHtml(firstHtml ?? getHtmlMessage('initial', block));
                firstHtml = undefined; // If VS Code loads the page again, it is another one
                break;
            case 'pickPropertyPath':
                await handlePropertyPathSelection(panel, options.documentPath, msg);
                break;
            case 'openSubmodel':
                await options.openSubmodel(msg.block);
                break;
            case 'previewBlockHTML':
                if (
                    typeof msg.requestId !== 'string' ||
                    !msg.block ||
                    typeof msg.block !== 'object' ||
                    msg.block.id !== block.id
                ) {
                    log.warn('Invalid block HTML preview request:', msg);
                    break;
                }
                await postHtml(getHtmlMessage(msg.requestId, msg.block));
                break;
            case 'update':
                try {
                    const saved = await options.save(msg.block, block);
                    block = msg.block;
                    if (msg.action === 'applyAndClose') {
                        panel.dispose();
                    } else if (isOpen && saved && !havePropertiesSameDefinition(saved, msg.block)) {
                        // The new value of a property, like the file of a submodel, can add other ones
                        block = saved;
                        panel.webview.postMessage({ type: 'updateBlock', block });
                    }
                } catch (e: any) {
                    log.error('Error applying block update from popup:', e);
                    vscode.window.showErrorMessage(`Could not apply block changes: ${e}`);
                }
                break;
            case 'cancel':
                panel.dispose();
                break;
            case LOG_MESSAGE_TYPE:
                break; // Handled by connectWebviewLogs
            default:
                log.warn('Unknown message from popup webview:', msg);
        }
    }));

    panel.webview.html = `<!DOCTYPE html>
<html>
<head>
<link rel="stylesheet" href="${cssUri}">
<style>
    html, body {
        background-color: var(--vscode-editor-background) !important;
        color: var(--vscode-foreground);
        margin: 0;
        padding: 0;
    }
    .pysyslink-container {
        display: flex;
        flex-direction: column;
    }
    .plot-area {
        flex: 0 0 auto;
        overflow: auto;
        padding: 8px;
    }
    /* The figures have the colors of a white page: the first ones are of mpld3, and the others are static */
    #plot-area div[id^="fig_el"],
    #plot-area svg {
        max-width: 100%;
        color: black;
        background-color: white;
    }
    #plot-area div[id^="fig_el"] {
        width: fit-content;
    }
    /* The tables of the blocks can have fixed colors, that are for a light theme */
    #plot-area th,
    #plot-area td {
        border-color: color-mix(in srgb, var(--vscode-foreground) 30%, transparent);
    }
    #plot-area th {
        background-color: color-mix(in srgb, var(--vscode-foreground) 10%, transparent);
    }
    .props-area {
        border-top: 1px solid var(--vscode-panel-border);
        padding: 8px;
        background: var(--vscode-editor-background);
    }
    .props-area.no-plot {
        border-top: 0;
    }
    #preview-status {
        color: var(--vscode-errorForeground);
        padding: 8px;
        white-space: pre-wrap;
    }
    #preview-toolbar {
        padding: 8px 8px 0;
    }
    #preview-toolbar[hidden] {
        display: none;
    }
    #preview-status[hidden] {
        display: none;
    }
</style>
</head>
<body>
<div class="pysyslink-container">
  <div id="plot-area" class="plot-area" hidden></div>
  <div id="preview-toolbar" hidden>
    <vscode-button id="update-preview" secondary>${options.previewLabel ?? 'Update plot'}</vscode-button>
  </div>
  <div id="preview-status" role="status" aria-live="polite" hidden></div>
  <div id="props-area" class="props-area no-plot" data-only-properties="${Boolean(options.onlyProperties)}">
    <div id="app">Loading block editor...</div>
  </div>
</div>
<script src="${scriptUri}"></script>
</body>
</html>`;
}

async function handlePropertyPathSelection(
    panel: vscode.WebviewPanel,
    documentPath: string,
    message: { requestId?: unknown; kind?: unknown; filters?: unknown; currentValue?: unknown }
): Promise<void> {
    const requestId = typeof message.requestId === 'string' ? message.requestId : '';
    if (!requestId || (message.kind !== 'file' && message.kind !== 'directory')) {
        return;
    }

    const isDirectory = message.kind === 'directory';
    const filters: { [name: string]: string[] } = {};
    if (message.filters && typeof message.filters === 'object' && !Array.isArray(message.filters)) {
        for (const [name, extensions] of Object.entries(message.filters)) {
            if (Array.isArray(extensions) && extensions.every(extension => typeof extension === 'string')) {
                filters[name] = extensions;
            }
        }
    }

    const currentValue = typeof message.currentValue === 'string' ? message.currentValue : '';
    const defaultPath = currentValue
        ? path.isAbsolute(currentValue)
            ? currentValue
            : path.resolve(path.dirname(documentPath), currentValue)
        : path.dirname(documentPath);

    try {
        const selection = await vscode.window.showOpenDialog({
            canSelectMany: false,
            canSelectFiles: !isDirectory,
            canSelectFolders: isDirectory,
            openLabel: isDirectory ? 'Select Folder' : 'Select File',
            filters: Object.keys(filters).length > 0 ? filters : undefined,
            defaultUri: vscode.Uri.file(defaultPath),
        });
        const selectedPath = selection?.[0]
            ? getPathFromFolder(path.dirname(documentPath), selection[0].fsPath) || path.basename(selection[0].fsPath)
            : undefined;
        await panel.webview.postMessage({
            type: 'pathSelected',
            requestId,
            path: selectedPath,
        });
    } catch (error) {
        const details = error instanceof Error ? error.message : String(error);
        log.error('Could not open property path picker:', error);
        vscode.window.showErrorMessage(`Could not select property path: ${details}`);
        await panel.webview.postMessage({
            type: 'pathPickerError',
            requestId,
            error: details,
        });
    }
}
