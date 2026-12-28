// The part of the editor that runs in the extension, with a VS Code and a Python server that are not the real ones
import * as fs from 'fs';
import * as path from 'path';
import { JsonData } from '../../shared/JsonTypes';
import { PySysLinkBlockEditorSession } from '../../src/PySysLinkBlockEditorSession';
import { SubmodelContexts } from '../../src/document/SubmodelContexts';
import { Panel, TextDocument, Uri, workspace } from './vscodeStub';

export type Request = { method: string, params: any };

export class FakeServer {
    readonly requests: Request[] = [];
    constructor(private readonly answer: (request: Request) => unknown) {}
    isRunning = () => true;
    onDidStartServer = () => ({ dispose: () => {} });
    sendRequestAsync = async (request: Request) => {
        this.requests.push(JSON.parse(JSON.stringify(request)));
        return structuredClone(await this.answer(request));
    };
    of = (method: string): any[] => this.requests.filter(request => request.method === method).map(request => request.params);
}

/** The values that VS Code keeps for a workspace */
export function createState(): any {
    const values = new Map<string, unknown>();
    return {
        get: (key: string) => values.get(key),
        update: async (key: string, value: unknown) => { values.set(key, value); },
    };
}

/** Opens a file, that is written first if its content is given */
export function openEditor(filePath: string, server: any, contexts: SubmodelContexts) {
    const document = new TextDocument(filePath, fs.readFileSync(filePath, 'utf8'));
    workspace.textDocuments.push(document);
    const panel = new Panel();
    new PySysLinkBlockEditorSession(
        { extensionUri: '', subscriptions: [] } as any, document as any, panel as any, server, contexts
    );
    return {
        document, panel,
        json: (): JsonData => JSON.parse(document.getText()),
        /** The messages for the page */
        posted: (type: string): any[] => panel.posted.filter(message => message.type === type),
        send: (message: object) => panel.receive(message),
        save: () => {
            fs.writeFileSync(filePath, document.getText());
            workspace.save(document);
        },
        close: () => {
            panel.dispose();
            workspace.textDocuments.splice(workspace.textDocuments.indexOf(document), 1);
        },
    };
}

export function writeJson(directory: string, name: string, content: object | string): string {
    const filePath = path.join(directory, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, typeof content === 'string' ? content : JSON.stringify(content));
    return Uri.file(filePath).fsPath;
}
