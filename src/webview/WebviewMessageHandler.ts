import * as vscode from 'vscode';
import { DocumentManager } from '../document/DocumentManager';
import { PythonServerManager } from '../simulation/PythonServerManager';
import { IdType, JsonData } from '../../shared/JsonTypes';
import { ConfigurationFile } from '../../shared/ConfigurationFiles';
import { LOG_MESSAGE_TYPE, getLogger } from '../../shared/Log';

const log = getLogger('document');

export interface WebviewMessageHandlerOptions {
    documentManager: DocumentManager;
    pythonServer: PythonServerManager;
    onBlockSelected: (blockId: IdType) => void;
    onUpdateWebview: () => void;
    onLoadBlockLibraries: () => Promise<void> | void;
    onRequestBlockHtml: (blockId: IdType) => Promise<void>;
    onDoubleClickOnSubsystem: (subsystemId: IdType) => Promise<void>;
    goToSubsystem: (subsystemId: IdType) => Promise<void>;
    openSimulationOptionsFileSelector: () => Promise<void>;
    openInitializationScriptFileSelector: () => Promise<void>;
    openToolkitConfigurationFileSelector: () => Promise<void>;
    clearConfigurationFile: (file: ConfigurationFile) => void;
    goToRootSubsystem: () => Promise<void>;
    openSubmodel: (blockId: IdType) => Promise<void>;
    editMask: () => Promise<void>;
    selectSubmodelContext: () => Promise<void>;
    goToParent: () => Promise<void>;
}

export class WebviewMessageHandler {
    constructor(private readonly options: WebviewMessageHandlerOptions) {}

    public attach(webview: vscode.Webview): void {
        webview.onDidReceiveMessage((message) => {
            void this.handleMessage(message);
        });
    }

    public async handleMessage(message: any): Promise<void> {
        if (!message || typeof message.type !== 'string') {
            log.warn('[WebviewMessageHandler] Received invalid message', message);
            return;
        }

        switch (message.type) {
            case 'updateJson':
                log.debug('update json called');
                await this.handleUpdateJson(message.json, message.subsystemIds);
                return;
            case 'blockSelected':
                log.debug(() => `Block selected: ${message.blockId}`);
                this.options.onBlockSelected(message.blockId);
                return;
            case 'updateBlockPalette':
                await this.options.onLoadBlockLibraries();
                return;
            case 'doubleClickOnBlock':
                if (this.options.pythonServer.isRunning()) {
                    await this.options.onRequestBlockHtml(message.blockId);
                } else {
                    vscode.window.showWarningMessage('Python server is not running. Cannot display block preview.');
                }
                return;
            case 'doubleClickOnSubsystem':
                await this.options.onDoubleClickOnSubsystem(message.subsystemId);
                return;
            case 'goToSubsystem':
                await this.options.goToSubsystem(message.subsystemId);
                return;
            case 'goToRootSubsystem':
                await this.options.goToRootSubsystem();
                return;
            case 'openSubmodel':
                await this.options.openSubmodel(message.blockId);
                return;
            case 'editMask':
                await this.options.editMask();
                return;
            case 'goToParent':
                await this.options.goToParent();
                return;
            case 'selectSubmodelContext':
                await this.options.selectSubmodelContext();
                return;
            case 'openSimulationOptionsFileSelector': {
                this.options.openSimulationOptionsFileSelector();
                return;
            }

            case 'openInitializationScriptFileSelector': {
                this.options.openInitializationScriptFileSelector();
                return;
            }

            case 'openToolkitConfigurationFileSelector': {
                this.options.openToolkitConfigurationFileSelector();
                return;
            }
            case 'clearConfigurationFile':
                this.options.clearConfigurationFile(message.file);
                return;
            case LOG_MESSAGE_TYPE:
                return; // Handled by connectWebviewLogs
            default:
                log.warn(`Type of message not recognized: ${message.type}`);
                return;
        }
    }

    private async handleUpdateJson(json: JsonData, subsystemIds: IdType[]): Promise<void> {
        await this.options.documentManager.writeDiagram(json, subsystemIds);
        this.options.onUpdateWebview();
    }
}
