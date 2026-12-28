// The window with the properties of a block, and the plot or any other information of it
import * as path from 'path';
import * as vscode from 'vscode';
import { BlockData } from '../../shared/JsonTypes';
import { havePropertiesSameDefinition } from '../../shared/Submodels';
import { LOG_MESSAGE_TYPE, getLogger } from '../../shared/Log';
import { connectWebviewLogs } from '../logging';

const log = getLogger('document');
const serverLog = getLogger('server');

export interface PropertiesPanelOptions {
    title: string;
    block: BlockData;
    /** The selected paths are relative to its folder */
    documentPath: string;
    /** Only shows the properties, for something that is not a block of the diagram */
    onlyProperties?: boolean;
    previewLabel?: string;
    requestHtml: (block: BlockData) => Promise<string>;
    /** Saves the block, and returns it as it is after that */
    save: (block: BlockData) => Promise<BlockData | undefined>;
    openSubmodel: (block: BlockData) => Promise<void>;
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function openPropertiesPanel(extensionUri: vscode.Uri, options: PropertiesPanelOptions): Promise<void> {
    let block = options.block;
    let blockHtml = '';
    let previewError = '';
    try {
        blockHtml = await options.requestHtml(block);
    } catch (error) {
        // The panel has to open anyway, as the error can be in one of the properties
        serverLog.error('Error on python server while getting block HTML:', error);
        previewError = error instanceof Error ? error.message : String(error);
    }
    const hasPreview = !blockHtml.startsWith('No HTML for block');
    const hasBlockHtml = hasPreview && !previewError;

    const panel = vscode.window.createWebviewPanel(
        'pysyslink-plot',
        options.title,
        vscode.ViewColumn.Active,
        { enableScripts: true }
    );

    await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
    await vscode.commands.executeCommand('workbench.action.toggleCompactAuxiliaryWindow');

    const scriptUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'blockPropertiesEditor', 'blockPropertiesEditor.js'));
    const cssUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'blockPropertiesEditor', 'blockPropertiesEditor.css'));

    panel.webview.html = `<!DOCTYPE html>
<html>
<head>
<link rel="stylesheet" href="${cssUri}">
<style>
    html, body {
        background-color: var(--vscode-editor-background) !important;
        color: black;
        margin: 0;
        padding: 0;
    }
    div[id^=\"fig_el\"] {
        background-color: white !important;
    }
    .pysyslink-container {
        display: flex;
        flex-direction: column;
    }
    .plot-area {
        flex: 0 0 auto;
        overflow: auto;
        padding: 8px;
        background-color: white;
    }
    .props-area {
        border-top: 1px solid #ddd;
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
<script src="https://cdnjs.cloudflare.com/ajax/libs/d3/5.16.0/d3.min.js"></script>
<script src="https://mpld3.github.io/js/mpld3.v0.5.12.js"></script>
</head>
<body>
<div class="pysyslink-container">
  <div id="plot-area" class="plot-area" ${hasBlockHtml ? '' : 'hidden'}>${hasBlockHtml ? blockHtml : ''}</div>
  <div id="preview-toolbar" hidden>
    <vscode-button id="update-preview" secondary>${options.previewLabel ?? 'Update plot'}</vscode-button>
  </div>
  <div id="preview-status" role="status" aria-live="polite" ${previewError ? '' : 'hidden'}>${escapeHtml(previewError)}</div>
  <div id="props-area" class="props-area ${hasBlockHtml ? 'has-plot' : 'no-plot'}" data-has-preview="${hasPreview}" data-only-properties="${Boolean(options.onlyProperties)}">
    <div id="app">Loading block editor...</div>
  </div>
</div>
<script src="${scriptUri}"></script>
</body>
</html>`;

    // Wire messages from the webview
    const msgHandler = panel.webview.onDidReceiveMessage(async (msg: any) => {
        switch (msg.type) {
            case 'ready':
                // Webview ready - send selected block data
                panel.webview.postMessage({ type: 'updateBlock', block });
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
                try {
                    const html = await options.requestHtml(msg.block);
                    await panel.webview.postMessage({
                        type: 'setBlockHTML',
                        requestId: msg.requestId,
                        html,
                    });
                } catch (error) {
                    const details = error instanceof Error ? error.message : String(error);
                    serverLog.error('Could not update block HTML preview:', error);
                    await panel.webview.postMessage({
                        type: 'blockHTMLPreviewError',
                        requestId: msg.requestId,
                        error: details,
                    });
                }
                break;
            case 'update':
                try {
                    const saved = await options.save(msg.block);
                    if (msg.action === 'applyAndClose') {
                        panel.dispose();
                    } else if (saved && !havePropertiesSameDefinition(saved, msg.block)) {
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
    });

    const disposables: vscode.Disposable[] = [msgHandler, connectWebviewLogs(panel.webview)];
    panel.onDidDispose(() => {
        disposables.forEach(d => d.dispose());
    });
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
            ? path.relative(path.dirname(documentPath), selection[0].fsPath) || path.basename(selection[0].fsPath)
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
