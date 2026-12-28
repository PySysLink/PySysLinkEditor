import * as vscode from 'vscode';
import * as path from 'path';
import { BlockData, IdType, JsonData } from '../shared/JsonTypes';
import { getBlockData } from '../shared/JsonManager';
import { PythonServerManager } from './simulation/PythonServerManager';
import { SimulationManager } from './SimulationManager';
import { HtmlBuilder } from './webview/HtmlBuilder';
import { WebviewMessageHandler } from './webview/WebviewMessageHandler';
import { DocumentManager } from './document/DocumentManager';
import { connectWebviewLogs } from './logging';
import { LOG_MESSAGE_TYPE, getLogger } from '../shared/Log';

const log = getLogger('document');
const serverLog = getLogger('server');
const renderingLog = getLogger('rendering');

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export class PySysLinkBlockEditorSession {
    private webviewPanel: vscode.WebviewPanel;
    private selectedBlockId: IdType | undefined;
    private simulationManager: SimulationManager;
    private documentManager: DocumentManager;
    private htmlBuilder: HtmlBuilder;
    private messageHandler: WebviewMessageHandler;
    private pythonServer: PythonServerManager;
    private pythonServerStartSubscription: vscode.Disposable;
    private lastJson: JsonData | undefined;
    private context: vscode.ExtensionContext;

    private currentSubsystemIds: IdType[] = [];

    public get documentUri(): vscode.Uri {
        return this.documentManager.documentUri;
    }

    constructor(
        context: vscode.ExtensionContext,
        document: vscode.TextDocument,
        webviewPanel: vscode.WebviewPanel,
        pythonServer: PythonServerManager
    ) {
        this.context = context;
        this.webviewPanel = webviewPanel;
        this.pythonServer = pythonServer;


        this.simulationManager = new SimulationManager(context, document.uri.fsPath);
        this.documentManager = new DocumentManager(document, this.simulationManager, pythonServer);
        this.htmlBuilder = new HtmlBuilder(context);
        this.messageHandler = new WebviewMessageHandler({
            documentManager: this.documentManager,
            pythonServer: this.pythonServer,
            onBlockSelected: this.handleBlockSelected,
            onUpdateWebview: this.updateWebview,
            onLoadBlockLibraries: this.loadBlockLibraries,
            onRequestBlockHtml: this.displayBlockHTML,
            openSimulationOptionsFileSelector: this.simulationManager.openSimulationOptionsFileSelector,
            openInitializationScriptFileSelector: this.simulationManager.openInitializationScriptFileSelector,
            openToolkitConfigurationFileSelector: this.simulationManager.openToolkitConfigurationFileSelector,
            onDoubleClickOnSubsystem: this.handleDoubleClickOnSubsystem,
            goToSubsystem: this.goToSubsystem,
            goToRootSubsystem: this.goToRootSubsystem
        });

        this.simulationManager.registerCurrentSimulationOptionsFileChangedHandler(async (newPath) => {
            await this.documentManager.changeSimulationsOptionsFile(newPath);
        });
        this.simulationManager.registerCurrentInitializationScriptFileChangedHandler(async (newPath) => {
            await this.documentManager.changeInitializationScriptFile(newPath);
        });
        this.simulationManager.registerCurrentToolkitConfigurationFileChangedHandler(async (newPath) => {
            await this.documentManager.changeToolkitConfigurationFile(newPath);
            await this.loadBlockLibraries();
        });
        this.pythonServerStartSubscription = this.pythonServer.onDidStartServer(() => {
            void this.loadBlockLibraries();
        });

        this.context.subscriptions.push(
            vscode.window.onDidChangeActiveColorTheme(this.onThemeChange, this)
        );

        this.renderWebview();
    }

    public renderWebview(): void {
        this.webviewPanel.webview.options = {
            enableScripts: true,
        };

        this.webviewPanel.webview.html = this.htmlBuilder.getHtmlForWebview(this.webviewPanel.webview);

        const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument(e => {
            if (e.document.uri.toString() === this.documentManager.documentUri.toString()) {
                log.debug(() => `Document changed, updating webview for ${this.documentManager.documentUri.toString()}`);
                this.updateWebview();
            }
        });

        const logsSubscription = connectWebviewLogs(this.webviewPanel.webview);

        this.webviewPanel.onDidDispose(() => {
            logsSubscription.dispose();
            log.debug('Disposing webview panel and its subscriptions');
            changeDocumentSubscription.dispose();
            this.pythonServerStartSubscription.dispose();
        });

        this.messageHandler.attach(this.webviewPanel.webview);

        this.updateWebview();
        this.postColorTheme(vscode.window.activeColorTheme.kind);

        const simPath = this.getSimulationOptionsPath();
        if (simPath) {
            this.simulationManager.setCurrentSimulationOptionsPath(simPath);
        }

        const initPath = this.getInitializationScriptPath();
        if (initPath) {
            this.simulationManager.setCurrentInitializationScriptPath(initPath);
        }

        const toolkitPath = this.getToolkitConfigurationPath();
        if (toolkitPath) {
            this.simulationManager.setCurrentToolkitConfigurationFilePath(toolkitPath);
        }
    }

    private onThemeChange(e: vscode.ColorTheme) {
        this.postColorTheme(e.kind);
    }

    private postColorTheme(theme: vscode.ColorThemeKind) {
        let themeKind = 'unknown';
        if (theme === vscode.ColorThemeKind.Light) {
            themeKind = 'light';
        } else if (theme === vscode.ColorThemeKind.Dark) {
            themeKind = 'dark';
        } else {
            themeKind = 'highContrast';
        }

        this.webviewPanel.webview.postMessage({
            type: 'colorThemeKindChanged',
            kind: themeKind,
        });
    }

    private handleBlockSelected = (blockId: IdType): void => {
        this.selectedBlockId = blockId;
    };

    private loadBlockLibraries = async (): Promise<void> => {        
        if (!this.documentManager.getToolkitConfigurationPath()) {
            return;
        }

        if (!this.pythonServer.isRunning()) {
            serverLog.debug('Python server is not running, skipping block library load.');
            return;
        }

        if (!this.webviewPanel?.webview) {
            serverLog.debug('Webview not available, skipping block library load.');
            return;
        }

        try {
            const result = await this.pythonServer.sendRequestAsync({
                method: 'getLibraries',
                params: {
                    pslkPath: this.documentManager.documentUri.fsPath
                }
            }, 10000);

            const { libraries, palette, paletteError } = typeof result === 'string' ? JSON.parse(result) : result;
            this.webviewPanel.webview.postMessage({
                type: 'setBlockLibraries',
                model: libraries,
                palette: palette
            });
            if (paletteError) {
                vscode.window.showErrorMessage(
                    `Could not load the block palette, showing the blocks by library: ${paletteError}`
                );
            }
        } catch (error: any) {
            serverLog.error('Error loading block libraries:', error);
            vscode.window.showErrorMessage(`Could not load block libraries: ${error}`);
        }
    };

    public handleDoubleClickOnSubsystem = async (subsystemId: IdType): Promise<void> => {
        this.currentSubsystemIds.push(subsystemId);
        await this.documentManager.updateBlockRenderInformation(this.currentSubsystemIds);
        this.updateWebview(true);
    };

    public goToRootSubsystem = async (): Promise<void> => {
        this.currentSubsystemIds = [];
        await this.documentManager.updateBlockRenderInformation(this.currentSubsystemIds);
        this.updateWebview(true);
    };

    public goToSubsystem = async (subsystemId: IdType): Promise<void> => {
        const index = this.currentSubsystemIds.indexOf(subsystemId);
        if (index !== -1) {
            this.currentSubsystemIds = this.currentSubsystemIds.slice(0, index + 1);
            await this.documentManager.updateBlockRenderInformation(this.currentSubsystemIds);
            this.updateWebview(true);
        } else {
            log.warn(`Subsystem ID ${subsystemId} not found in current subsystem path.`);
        }
    };

    public displayBlockHTML = async (blockId: IdType): Promise<void> => {
        // A copy, as another subsystem can be opened while the panel is open
        const subsystemIds = [...this.currentSubsystemIds];
        const json = this.documentManager.getJson(subsystemIds);
        const block = getBlockData(json, blockId);
        if (!block) {
            vscode.window.showErrorMessage(`Block with id: ${blockId} not found on document json`);
            return;
        }

        try {
            let blockHtml = '';
            let previewError = '';
            try {
                blockHtml = await this.requestBlockHTML(block, subsystemIds);
            } catch (error) {
                // The panel has to open anyway, as the error can be in one of the properties
                serverLog.error('Error on python server while getting block HTML:', error);
                previewError = error instanceof Error ? error.message : String(error);
            }
            const hasPreview = !blockHtml.startsWith('No HTML for block');
            const hasBlockHtml = hasPreview && !previewError;

            const panel = vscode.window.createWebviewPanel(
                'pysyslink-plot',
                `Plot for block ${block.label}`,
                vscode.ViewColumn.Active,
                { enableScripts: true }
            );

            await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
            await vscode.commands.executeCommand('workbench.action.toggleCompactAuxiliaryWindow');

            const scriptUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'out', 'blockPropertiesEditor', 'blockPropertiesEditor.js'));
            const cssUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'blockPropertiesEditor', 'blockPropertiesEditor.css'));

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
    <vscode-button id="update-preview" secondary>Update plot</vscode-button>
  </div>
  <div id="preview-status" role="status" aria-live="polite" ${previewError ? '' : 'hidden'}>${escapeHtml(previewError)}</div>
  <div id="props-area" class="props-area ${hasBlockHtml ? 'has-plot' : 'no-plot'}" data-has-preview="${hasPreview}">
    <div id="app">Loading block editor...</div>
  </div>
</div>
<script src="${scriptUri}"></script>
</body>
</html>`;

            // Wire messages from the webview
            const disposables: vscode.Disposable[] = [];
            const msgHandler = panel.webview.onDidReceiveMessage(async (msg: any) => {
                switch (msg.type) {
                    case 'ready':
                        // Webview ready - send selected block data
                        panel.webview.postMessage({ type: 'updateBlock', block });
                        break;
                    case 'pickPropertyPath':
                        await this.handlePropertyPathSelection(panel, msg);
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
                            const html = await this.requestBlockHTML(msg.block, subsystemIds);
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
                            await this.documentManager.updateBlockParameters(msg.block, subsystemIds);
                            this.updateWebview();
                            if (msg.action === 'applyAndClose') {
                                panel.dispose();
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

            disposables.push(msgHandler, connectWebviewLogs(panel.webview));

            panel.onDidDispose(() => {
                disposables.forEach(d => d.dispose());
            });
        } catch (error: any) {
            serverLog.error(`Error on python server while getting block HTML: ${error}`);
            vscode.window.showErrorMessage(`Error on python server while getting block HTML: ${error}`);
        }
    };

    private async requestBlockHTML(block: BlockData, subsystemIds: IdType[]): Promise<string> {
        const result = await this.pythonServer.sendRequestAsync({
            method: 'getBlockHTML',
            params: {
                block,
                subsystemIds,
                pslkPath: this.documentManager.documentUri.fsPath
            }
        }, 30000);
        if (result && typeof result.error === 'string') {
            throw new Error(result.error);
        }
        if (!result || typeof result.html !== 'string') {
            throw new Error('The block HTML request returned an invalid response.');
        }
        return result.html;
    }

    private async handlePropertyPathSelection(
        panel: vscode.WebviewPanel,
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

        const documentPath = this.documentManager.documentUri.fsPath;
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

    private updateWebview = (force: boolean = false): void => {
        const json = this.documentManager.getJson(this.currentSubsystemIds);
        if (this.lastJson && JSON.stringify(this.lastJson) === JSON.stringify(json) && !force) {
            renderingLog.debug('No changes detected, skipping webview update.');
            return;
        }

        if (this.lastJson) {
            renderingLog.debug('Changes detected, updating webview.');
        }

        this.lastJson = json;
        this.webviewPanel.webview.postMessage({
            type: 'update',
            json: json,
            subsystemIds: this.currentSubsystemIds
        });
    };

    public getSimulationOptionsPath(): string | undefined {
        return this.documentManager.getSimulationOptionsPath();
    }

    public getInitializationScriptPath(): string | undefined {
        return this.documentManager.getInitializationScriptPath();
    }

    public getToolkitConfigurationPath(): string | undefined {
        return this.documentManager.getToolkitConfigurationPath();
    }

    private async sendSimulationStart(msg: any): Promise<void> {
        if (!this.pythonServer.isRunning()) {
            vscode.window.showErrorMessage('Simulation server is not running. Please start the Python server first.');
            return;
        }

        const request = {
            type: 'request',
            method: 'runSimulation',
            params: {
                pslkPath: this.documentManager.documentUri.fsPath
            }
        };

        await this.pythonServer.sendRequestAsync(request, 10000);
    }

    private async cancelSimulation(): Promise<void> {
        if (!this.pythonServer.isRunning()) {
            vscode.window.showErrorMessage('Simulation server is not running.');
            return;
        }

        await this.pythonServer.sendRequestAsync({ type: 'request', method: 'cancelSimulation', params: {} }, 10000);
    }
}
