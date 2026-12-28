import * as vscode from 'vscode';
import { getNonce } from '../../shared/util';

export class HtmlBuilder {
    constructor(private readonly context: vscode.ExtensionContext) {}

    public getHtmlForWebview(webview: vscode.Webview, isSubmodel = false): string {
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'out',
            'blockEditor',
            'blockEditor.js'
        ));

        const styleResetUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'blockEditor',
            'reset.css'
        ));

        const styleVSCodeUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'blockEditor',
            'vscode.css'
        ));

        const styleMainUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'blockEditor',
            'blockEditor.css'
        ));

        const katexStyleUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'node_modules',
            'katex',
            'dist',
            'katex.min.css'
        ));

        const codiconsUri = webview.asWebviewUri(vscode.Uri.joinPath(
            this.context.extensionUri,
            'node_modules',
            '@vscode',
            'codicons',
            'dist',
            'codicon.css'
        ));

        const nonce = getNonce();

        return /* html */ `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <link href="${styleResetUri}" rel="stylesheet" />
                <link href="${styleVSCodeUri}" rel="stylesheet" />
                <link href="${styleMainUri}" rel="stylesheet" />
                <link href="${katexStyleUri}" rel="stylesheet" />
                <link id="vscode-codicon-stylesheet" href="${codiconsUri}" rel="stylesheet" />
                <title>PySysLink</title>
            </head>
            <body data-document-kind="${isSubmodel ? 'submodel' : 'model'}">
                <div class="main">
                    <div class="top-controls"></div>
                    <div class="subsystem-navigation"></div>
                    <div class="editor-layout">
                        <div class="canvas-area">
                            <div class="canvas-container">
                                <div class="zoom-container">
                                    <div class="canvas"></div>
                                </div>
                            </div>
                            <div class="canvas-controls" role="group" aria-label="Canvas zoom controls"></div>
                        </div>
                        <div class="sidebar-resizer"></div>
                        <div class="block-palette-sidebar" id="block-palette-sidebar">
                            <div id="block-palette-content"></div>
                        </div>
                    </div>
                </div>
                <script nonce="${nonce}" src="${scriptUri}"></script>
            </body>
            </html>`;
    }
}
