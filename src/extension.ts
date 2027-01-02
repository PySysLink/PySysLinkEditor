// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import { PySysLinkBlockEditorProvider } from './PySysLinkBlockEditorProvider';
import { EDITOR_VIEW_TYPE } from './PySysLinkBlockEditorSession';
import { SimulationManager } from './SimulationManager';
import { PythonServerManager } from './simulation/PythonServerManager';
import { SimulationTerminalManager, getSimulationCommand } from './SimulationTerminalManager';
import { isSubmodelFile } from '../shared/Submodels';
import { getLogSettings, getToolkitLogArguments, startLogging } from './logging';

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export function activate(context: vscode.ExtensionContext) {

	startLogging(context);
	let pythonServer = new PythonServerManager(context);

    (async () => {
        await pythonServer.init();
        await pythonServer.startServer();
    })();          
	
    const simulationTerminal = new SimulationTerminalManager();
    
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "pysyslink-editor.runSimulation",
            async () => {

                const session = pySysLinkBlockEditorProvider.activeSession;

                if (!session) {
                    vscode.window.showErrorMessage(
                        "No active PySysLink editor session."
                    );
                    return;
                }

                const pslkPath = session.documentUri.fsPath;
                if (isSubmodelFile(pslkPath)) {
                    vscode.window.showErrorMessage('A submodel can not be simulated on its own. Run a model that uses it.');
                    return;
                }

                // The simulation reads the file
                if (!await session.save()) {
                    vscode.window.showErrorMessage('The model could not be saved, so it was not simulated.');
                    return;
                }

                const environment = await pythonServer.getSelectedEnvironment();
                if (environment) {
                    simulationTerminal.runCommand(getSimulationCommand(environment, pslkPath, getToolkitLogArguments(getLogSettings()), vscode.env.shell));
                }
            }
        )
    );


	let pySysLinkBlockEditorProvider = new PySysLinkBlockEditorProvider(
        context,
        pythonServer
    );
    const disposable = vscode.window.registerCustomEditorProvider(
        EDITOR_VIEW_TYPE,
        pySysLinkBlockEditorProvider,
        {
            webviewOptions: {
                retainContextWhenHidden: true
            },
            supportsMultipleEditorsPerDocument: true
        }
    );
    context.subscriptions.push(disposable);

    vscode.window.onDidChangeActiveTextEditor(editor => {
        if (
            editor &&
            editor.document.uri &&
            pySysLinkBlockEditorProvider['sessions']?.has(editor.document.uri.toString())
        ) {
            pySysLinkBlockEditorProvider.setActiveSession(pySysLinkBlockEditorProvider['sessions'].get(editor.document.uri.toString()));
        }
    });
}

// This method is called when your extension is deactivated
export function deactivate() {}




