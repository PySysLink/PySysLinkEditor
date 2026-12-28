var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/webview/HtmlBuilder.ts
var HtmlBuilder_exports = {};
__export(HtmlBuilder_exports, {
  HtmlBuilder: () => HtmlBuilder
});
module.exports = __toCommonJS(HtmlBuilder_exports);

// tests/support/vscodeStub.ts
var Uri = {
  joinPath: (base, ...parts) => [base, ...parts].join("/")
};

// shared/util.ts
function getNonce() {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

// src/webview/HtmlBuilder.ts
var HtmlBuilder = class {
  constructor(context) {
    this.context = context;
  }
  context;
  getHtmlForWebview(webview) {
    const scriptUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "out",
      "blockEditor",
      "blockEditor.js"
    ));
    const styleResetUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "blockEditor",
      "reset.css"
    ));
    const styleVSCodeUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "blockEditor",
      "vscode.css"
    ));
    const styleMainUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "blockEditor",
      "blockEditor.css"
    ));
    const katexStyleUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "node_modules",
      "katex",
      "dist",
      "katex.min.css"
    ));
    const codiconsUri = webview.asWebviewUri(Uri.joinPath(
      this.context.extensionUri,
      "node_modules",
      "@vscode",
      "codicons",
      "dist",
      "codicon.css"
    ));
    const nonce = getNonce();
    return (
      /* html */
      `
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
            <body>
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
            </html>`
    );
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  HtmlBuilder
});
