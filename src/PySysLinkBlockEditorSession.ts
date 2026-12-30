import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { BlockData, IdType, JsonData } from '../shared/JsonTypes';
import { getBlockChanges, getBlockData } from '../shared/JsonManager';
import { PythonServerManager } from './simulation/PythonServerManager';
import { SimulationManager } from './SimulationManager';
import { HtmlBuilder } from './webview/HtmlBuilder';
import { WebviewMessageHandler } from './webview/WebviewMessageHandler';
import { DocumentManager } from './document/DocumentManager';
import { SubmodelContexts } from './document/SubmodelContexts';
import { PropertiesPanelOptions, openPropertiesPanel } from './webview/PropertiesPanel';
import { connectWebviewLogs } from './logging';
import { ConfigurationFile, RESERVED_NAMES } from '../shared/ConfigurationFiles';
import { SUBMODEL_EXTENSION, SubmodelContext, isSubmodelBlock, isSubmodelFile } from '../shared/Submodels';
import { getLogger } from '../shared/Log';
import { describeBlock } from '../shared/util';

export const EDITOR_VIEW_TYPE = 'pysyslink-editor.modelBlockEditor';

const log = getLogger('document');
const serverLog = getLogger('server');
const renderingLog = getLogger('rendering');

function isDarkTheme(): boolean {
    const { kind } = vscode.window.activeColorTheme;
    return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast; // The other one is HighContrastLight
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
    private lastUpdate: string | undefined;
    private context: vscode.ExtensionContext;

    private currentSubsystemIds: IdType[] = [];
    private updateSubmodelsTimer: NodeJS.Timeout | undefined;
    private isScriptSaved = false;
    private isToolkitConfigurationSaved = false;
    /** The files of the saved model, that are the ones that the server uses */
    private savedFiles = '';

    public get documentUri(): vscode.Uri {
        return this.documentManager.documentUri;
    }

    /** Returns false if it could not be saved */
    public save(): Promise<boolean> {
        return this.documentManager.save();
    }

    constructor(
        context: vscode.ExtensionContext,
        document: vscode.TextDocument,
        webviewPanel: vscode.WebviewPanel,
        pythonServer: PythonServerManager,
        private readonly submodelContexts: SubmodelContexts
    ) {
        this.context = context;
        this.webviewPanel = webviewPanel;
        this.pythonServer = pythonServer;


        this.simulationManager = new SimulationManager(context, document.uri.fsPath);
        this.documentManager = new DocumentManager(
            document, this.simulationManager, pythonServer, () => this.submodelContexts.get(document.uri.fsPath)
        );
        this.htmlBuilder = new HtmlBuilder(context);
        this.messageHandler = new WebviewMessageHandler({
            documentManager: this.documentManager,
            pythonServer: this.pythonServer,
            onBlockSelected: this.handleBlockSelected,
            onUpdateWebview: this.updateWebview,
            onLoadBlockLibraries: this.handleContextChanged,
            onRequestBlockHtml: this.displayBlockHTML,
            openSimulationOptionsFileSelector: this.simulationManager.openSimulationOptionsFileSelector,
            openInitializationScriptFileSelector: this.simulationManager.openInitializationScriptFileSelector,
            openToolkitConfigurationFileSelector: this.simulationManager.openToolkitConfigurationFileSelector,
            clearConfigurationFile: this.simulationManager.clearConfigurationFile,
            onDoubleClickOnSubsystem: this.handleDoubleClickOnSubsystem,
            goToSubsystem: this.goToSubsystem,
            goToRootSubsystem: this.goToRootSubsystem,
            openSubmodel: this.openSelectedSubmodel,
            editMask: this.editMask,
            goToParent: this.goToParent,
            selectSubmodelContext: () => this.submodelContexts.select(this.documentUri.fsPath)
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
            void this.handleContextChanged();
        });

        this.context.subscriptions.push(
            vscode.window.onDidChangeActiveColorTheme(this.onThemeChange, this)
        );

        this.currentSubsystemIds = this.submodelContexts.takeRequestedSystem(this.documentUri.fsPath) ?? [];
        this.savedFiles = this.getUsedFiles();
        this.renderWebview();
    }

    public renderWebview(): void {
        this.webviewPanel.webview.options = {
            enableScripts: true,
        };

        this.webviewPanel.webview.html = this.htmlBuilder.getHtmlForWebview(this.webviewPanel.webview, this.documentManager.isSubmodel);

        const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument(e => {
            if (e.document.uri.toString() === this.documentManager.documentUri.toString()) {
                log.debug(() => `Document changed, updating webview for ${this.documentManager.documentUri.toString()}`);
                this.updateWebview();
            }
        });

        const logsSubscription = connectWebviewLogs(this.webviewPanel.webview);
        const contextSubscription = this.submodelContexts.onDidChange(submodelPath => {
            if (submodelPath === this.documentUri.fsPath) {
                void this.handleContextChanged();
            }
        });
        const systemSubscription = this.submodelContexts.onDidRequestSystem(filePath => {
            const subsystemIds = filePath === this.documentUri.fsPath ? this.submodelContexts.takeRequestedSystem(filePath) : undefined;
            if (subsystemIds && JSON.stringify(subsystemIds) !== JSON.stringify(this.currentSubsystemIds)) {
                void this.showSystem(subsystemIds);
            }
        });
        const savedSubscription = this.submodelContexts.onDidSaveFile(this.handleFileSaved);

        this.webviewPanel.onDidDispose(() => {
            logsSubscription.dispose();
            contextSubscription.dispose();
            savedSubscription.dispose();
            systemSubscription.dispose();
            clearTimeout(this.updateSubmodelsTimer);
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
        if (this.documentManager.isSubmodel) {
            await this.submodelContexts.initialize(this.documentUri.fsPath);
            this.showSubmodelContext();
        }
        this.showReservedFiles();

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
                params: this.documentManager.getServerArguments()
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

    private async showSystem(subsystemIds: IdType[]): Promise<void> {
        this.currentSubsystemIds = subsystemIds;
        await this.documentManager.updateBlockRenderInformation([...subsystemIds]);
        this.updateWebview(true);
    }

    public handleDoubleClickOnSubsystem = async (subsystemId: IdType): Promise<void> => {
        await this.showSystem([...this.currentSubsystemIds, subsystemId]);
    };

    public goToRootSubsystem = async (): Promise<void> => {
        await this.showSystem([]);
    };

    public goToSubsystem = async (subsystemId: IdType): Promise<void> => {
        const index = this.currentSubsystemIds.indexOf(subsystemId);
        if (index !== -1) {
            await this.showSystem(this.currentSubsystemIds.slice(0, index + 1));
        } else {
            log.warn(`Subsystem ID ${subsystemId} not found in current subsystem path.`);
        }
    };

    /** Returns to the system that uses this submodel */
    private goToParent = async (): Promise<void> => {
        try {
            await this.submodelContexts.openParent(this.documentUri.fsPath, uri => this.openEditor(uri));
        } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            log.error('Could not go back from the submodel:', error);
            vscode.window.showErrorMessage(`Could not go back from the submodel: ${details}`);
        }
    };

    /** In this window, as the properties are in another one */
    private openEditor(uri: vscode.Uri): Thenable<unknown> {
        return vscode.commands.executeCommand('vscode.openWith', uri, EDITOR_VIEW_TYPE, { viewColumn: this.webviewPanel.viewColumn });
    }

    public displayBlockHTML = async (blockId: IdType): Promise<void> => {
        // A copy, as another subsystem can be opened while the panel is open
        const subsystemIds = [...this.currentSubsystemIds];
        const json = this.documentManager.getJson(subsystemIds);
        const block = getBlockData(json, blockId);
        if (!block) {
            vscode.window.showErrorMessage(`Block with id: ${blockId} not found on document json`);
            return;
        }

        await this.openPanel({
            key: JSON.stringify([this.documentUri.toString(), ...subsystemIds, blockId]),
            owner: this.webviewPanel,
            title: `Plot for block ${block.label}`,
            block,
            documentPath: this.documentUri.fsPath,
            requestHtml: (block, setResultsPath) => this.requestHTML('getBlockHTML', {
                block, subsystemIds, ...this.documentManager.getServerArguments(), theme: isDarkTheme() ? 'dark' : 'light'
            }, setResultsPath),
            save: async (block, original) => {
                if (!getBlockData(this.documentManager.getJson(subsystemIds), block.id)) {
                    throw new Error(`The block ${describeBlock(block)} does not exist now`);
                }
                await this.documentManager.updateBlockParameters(getBlockChanges(original, block), subsystemIds);
                this.updateWebview();
                return getBlockData(this.documentManager.getJson(subsystemIds), block.id);
            },
            openSubmodel: block => this.openSubmodel(block, subsystemIds),
        });
    };

    private editMask = async (): Promise<void> => {
        if (!this.pythonServer.isRunning()) {
            vscode.window.showWarningMessage('Python server is not running. Cannot check the mask.');
            return;
        }
        const { mask, initializationScript } = this.documentManager.getMask();
        const getValues = (block: BlockData): { mask: string, initializationScript: string } => ({
            mask: block.properties.mask.value, initializationScript: block.properties.initialization_script.value
        });
        await this.openPanel({
            key: `mask of ${this.documentUri.toString()}`,
            owner: this.webviewPanel,
            title: `Mask of ${path.basename(this.documentUri.fsPath)}`,
            // The window is the one of the blocks, so it has the mask as if it was the properties of one of them
            block: {
                id: 'mask', label: '', blockLibrary: '', blockType: 'mask', x: 0, y: 0, rotation: 0,
                inputPorts: 0, outputPorts: 0, inputPortTypes: [], outputPortTypes: [],
                properties: {
                    mask: {
                        type: 'code', value: mask,
                        metadata: { label: 'Mask', description: 'The parameters and the appearance of the block, in YAML', language: 'yaml' }
                    },
                    initialization_script: {
                        type: 'code', value: initializationScript,
                        metadata: {
                            label: 'Initialization script', language: 'python',
                            description: 'Python code that has the parameters. The blocks of the submodel can use its variables.'
                        }
                    },
                },
            },
            documentPath: this.documentUri.fsPath,
            onlyProperties: true,
            previewLabel: 'Check mask',
            requestHtml: block => {
                const { pslkPath, context } = this.documentManager.getServerArguments();
                return this.requestHTML('getMaskHTML', { pslkPath, context: { ...context, ...getValues(block) } });
            },
            save: async block => {
                const { mask, initializationScript } = getValues(block);
                await this.documentManager.changeMask(mask, initializationScript, [...this.currentSubsystemIds]);
                return undefined;
            },
            openSubmodel: async () => {},
        });
    };

    private async openPanel(options: PropertiesPanelOptions): Promise<void> {
        try {
            await openPropertiesPanel(this.context.extensionUri, options);
        } catch (error) {
            log.error(`Could not open "${options.title}":`, error);
            vscode.window.showErrorMessage(`Could not open "${options.title}": ${error}`);
        }
    }

    private openSelectedSubmodel = async (blockId: IdType): Promise<void> => {
        const subsystemIds = [...this.currentSubsystemIds];
        const block = getBlockData(this.documentManager.getJson(subsystemIds), blockId);
        if (block) {
            await this.openSubmodel(block, subsystemIds);
        }
    };

    /** Opens the file of a submodel, that will use this block as its context */
    private async openSubmodel(block: BlockData, subsystemIds: IdType[]): Promise<void> {
        try {
            if (!this.pythonServer.isRunning()) {
                throw new Error('The Python server is not running');
            }
            const result = await this.pythonServer.sendRequestAsync({
                method: 'getSubmodelPath', params: { block, ...this.documentManager.getServerArguments() }
            }, 10000);
            if (!result?.path) {
                vscode.window.showWarningMessage(`Choose the file of the submodel ${describeBlock(block)} first, in its properties.`);
                return;
            }
            const uri = vscode.Uri.file(result.path);
            if (!isSubmodelFile(uri.fsPath)) {
                throw new Error(`${uri.fsPath} is not a file with the extension ${SUBMODEL_EXTENSION}`);
            }
            if (!fs.existsSync(uri.fsPath)) {
                const create = 'Create';
                if (await vscode.window.showInformationMessage(`${uri.fsPath} does not exist.`, { modal: true }, create) !== create) {
                    return;
                }
                fs.mkdirSync(path.dirname(uri.fsPath), { recursive: true });
                fs.writeFileSync(uri.fsPath, '', { flag: 'wx' });
                void this.updateSubmodels();
            }
            await this.submodelContexts.set(uri.fsPath, this.getContextOfBlock([...subsystemIds, block.id]));
            await this.openEditor(uri);
        } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            log.error('Could not open the submodel:', error);
            vscode.window.showErrorMessage(`Could not open the submodel ${describeBlock(block)}: ${details}`);
        }
    }

    private showSubmodelContext(): void {
        this.webviewPanel.webview.postMessage({
            type: 'submodelContext', label: this.submodelContexts.describe(this.documentUri.fsPath),
            hasParent: this.submodelContexts.get(this.documentUri.fsPath) !== undefined
        });
    }

    private getContextOfBlock(blockIds: IdType[]): SubmodelContext {
        const pslkPath = this.documentUri.fsPath;
        const context = this.documentManager.isSubmodel ? this.submodelContexts.get(pslkPath) : undefined;
        if (!context) {
            return { pslkPath, blockIds };
        }
        // Without a block for this submodel, there is not one either for the submodels inside of it
        return { pslkPath: context.pslkPath, blockIds: context.blockIds.length > 0 ? [...context.blockIds, ...blockIds] : [] };
    }

    /** Draws the blocks again after a change in another file */
    private updateSubmodels = async (always = this.documentManager.isSubmodel): Promise<void> => {
        if (this.documentUri.scheme !== 'file') {
            return; // An old version of the file, that can not be modified
        }
        const subsystemIds = [...this.currentSubsystemIds];
        const hasSubmodels = () => this.documentManager.getJson(subsystemIds).blocks?.some(isSubmodelBlock);
        try {
            if (this.pythonServer.isRunning() && (always || hasSubmodels())) {
                await this.documentManager.updateBlockRenderInformation(subsystemIds, true);
            }
        } catch (error) {
            log.error('Could not update the submodels:', error);
        }
    };

    private handleContextChanged = async (): Promise<void> => {
        await this.loadBlockLibraries();
        await this.updateSubmodels();
    };

    /** The model whose variables and configuration are used */
    private getModelPath(): string | undefined {
        const documentPath = this.documentUri.fsPath;
        return this.documentManager.isSubmodel ? this.submodelContexts.get(documentPath)?.pslkPath : documentPath;
    }

    private getUsedFile(file: ConfigurationFile): string | undefined {
        const modelPath = this.getModelPath();
        return modelPath === undefined ? undefined : this.submodelContexts.getConfigurationFile(modelPath, file);
    }

    private getUsedFiles(): string {
        return JSON.stringify([this.getUsedFile('initialization_python_script_path'), this.getUsedFile('toolkit_configuration_path')]);
    }

    /** Tells the page which files with reserved names exist, as they are used if there are not other ones selected */
    private showReservedFiles(): void {
        if (this.documentManager.isSubmodel) {
            return;
        }
        const directory = path.dirname(this.documentUri.fsPath);
        this.webviewPanel.webview.postMessage({
            type: 'reservedFiles',
            files: Object.entries(RESERVED_NAMES).filter(([, name]) => fs.existsSync(path.join(directory, name))).map(([file]) => file)
        });
    }

    private handleFileSaved = (filePath: string): void => {
        const files = this.getUsedFiles();
        const hasOtherFiles = filePath === this.getModelPath() && files !== this.savedFiles;
        if (hasOtherFiles) {
            this.savedFiles = files;
        }
        const isScript = hasOtherFiles || filePath === this.getUsedFile('initialization_python_script_path');
        const isToolkitConfiguration = hasOtherFiles || filePath === this.getUsedFile('toolkit_configuration_path');
        const isOtherSystem = filePath !== this.documentUri.fsPath && (isSubmodelFile(filePath) || filePath === this.getModelPath());
        this.showReservedFiles();
        if (!(isOtherSystem || isScript || isToolkitConfiguration)) {
            return;
        }
        this.isScriptSaved ||= isScript;
        this.isToolkitConfigurationSaved ||= isToolkitConfiguration;
        // The same change can be notified several times
        clearTimeout(this.updateSubmodelsTimer);
        this.updateSubmodelsTimer = setTimeout(async () => {
            const { isScriptSaved, isToolkitConfigurationSaved } = this;
            this.isScriptSaved = this.isToolkitConfigurationSaved = false;
            if (isToolkitConfigurationSaved) {
                await this.loadBlockLibraries();
            }
            if (this.documentManager.isSubmodel) {
                this.showSubmodelContext(); // The names of the blocks can be other ones
            }
            // Any block can use the variables of the script and the plugins of the configuration
            void this.updateSubmodels(this.documentManager.isSubmodel || isScriptSaved || isToolkitConfigurationSaved);
        }, 200);
    };

    private async requestHTML(
        method: string, params: object, setResultsPath: (path: string | undefined) => void = () => {}
    ): Promise<string> {
        const result = await this.pythonServer.sendRequestAsync({ method, params }, 30000);
        setResultsPath(result?.resultsPath ?? undefined); // Also with an error, that can be because of the results
        if (result && typeof result.error === 'string') {
            throw new Error(result.error);
        }
        if (!result || typeof result.html !== 'string') {
            throw new Error('The block HTML request returned an invalid response.');
        }
        return result.html;
    }

    private updateWebview = (force: boolean = false): void => {
        // The files are the ones of the model, also inside of its subsystems
        const { simulation_configuration, initialization_python_script_path, toolkit_configuration_path } = this.documentManager.getJson([]);
        const json = {
            ...this.documentManager.getJson(this.currentSubsystemIds),
            simulation_configuration, initialization_python_script_path, toolkit_configuration_path
        };
        const subsystemLabels = this.documentManager.getSubsystemLabels(this.currentSubsystemIds);
        const update = JSON.stringify([json, subsystemLabels]);
        if (this.lastUpdate === update && !force) {
            renderingLog.debug('No changes detected, skipping webview update.');
            return;
        }

        if (this.lastUpdate) {
            renderingLog.debug('Changes detected, updating webview.');
        }

        this.lastUpdate = update;
        this.webviewPanel.webview.postMessage({
            type: 'update',
            json: json,
            subsystemIds: this.currentSubsystemIds,
            subsystemLabels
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
