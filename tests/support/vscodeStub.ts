// Enough of the module "vscode" to run parts of the extension in the tests, with the documents in memory
export class Uri {
    readonly scheme = 'file';
    private constructor(readonly fsPath: string) {}
    /** In Windows, the letter of the drive is in lower case */
    static file = (path: string) => new Uri(path.replace(/^[A-Z]:/, drive => drive.toLowerCase()));
    /** The pages are created with the folder of the extension as a text */
    static joinPath = (base: string, ...parts: string[]) => [base, ...parts].join('/');
    toString = () => `file://${this.fsPath}`;
}

export class EventEmitter<T> {
    private readonly listeners = new Set<(value: T) => void>();
    readonly event = (callback: (value: T) => void, thisArgument?: unknown) => {
        const listener = callback.bind(thisArgument);
        this.listeners.add(listener);
        return { dispose: () => { this.listeners.delete(listener); } };
    };
    fire = (value: T) => { [...this.listeners].forEach(listener => listener(value)); };
    dispose = () => this.listeners.clear();
}

export const Disposable = {
    from: (...disposables: { dispose: () => void }[]) => ({ dispose: () => disposables.forEach(disposable => disposable.dispose()) }),
};

export class Range {
    constructor(..._positions: number[]) {}
}

export class RelativePattern {
    constructor(readonly base: Uri, readonly pattern: string) {}
}

export class WorkspaceEdit {
    readonly changes: { uri: Uri, text: string }[] = [];
    replace(uri: Uri, _range: Range, text: string): void { this.changes.push({ uri, text }); }
}

export class TextDocument {
    readonly uri: Uri;
    /** How many times it has been modified */
    edits = 0;
    constructor(path: string, private text = '') { this.uri = Uri.file(path); }
    getText = () => this.text;
    isDirty = false;
    save = async () => { this.isDirty = false; return true; };
    get lineCount(): number { return this.text.split('\n').length; }
    set(text: string): void {
        this.text = text;
        this.edits++;
        this.isDirty = true;
        changed.fire({ document: this });
    }
}

/** What the extension has done, and what the user answers */
export const test = {
    messages: [] as string[],
    commands: [] as unknown[][],
    /** The answer to a message with buttons, or the label of the item to choose */
    answer: undefined as string | undefined,
    files: [] as string[],
    /** The last panel that was asked to VS Code */
    panel: undefined as Panel | undefined,
};

export class Panel {
    private readonly received = new EventEmitter<any>();
    private readonly disposed = new EventEmitter<void>();
    readonly posted: any[] = [];
    viewColumn = 1;
    isDisposed = false;
    /** Called with each message for the page */
    onPost: ((message: any) => void) | undefined;
    readonly webview = {
        html: '', options: {}, cspSource: '',
        asWebviewUri: (uri: string) => uri,
        onDidReceiveMessage: this.received.event,
        postMessage: async (message: any) => {
            this.posted.push(JSON.parse(JSON.stringify(message)));
            this.onPost?.(message);
        },
    };
    constructor(readonly title = '') {}
    readonly onDidDispose = this.disposed.event;
    receive = (message: any) => this.received.fire(message);
    /** The columns where it was asked to return to it */
    readonly reveals: (number | undefined)[] = [];
    reveal = (viewColumn?: number) => { this.reveals.push(viewColumn); };
    dispose = () => { if (this.isDisposed) { return; } this.isDisposed = true; this.disposed.fire(); };
}

const changed = new EventEmitter<{ document: TextDocument }>();
const saved = new EventEmitter<TextDocument>();
const themeChanged = new EventEmitter<{ kind: number }>();
/** The changes of the files, for the watchers of one folder */
const fileChanged = new EventEmitter<Uri>();
const nothing = () => ({ dispose: () => {} });
const showMessage = async (message: string, ..._options: unknown[]) => { test.messages.push(message); return test.answer; };

export const workspace = {
    textDocuments: [] as TextDocument[],
    onDidChangeTextDocument: changed.event,
    onDidSaveTextDocument: saved.event,
    onDidChangeConfiguration: nothing,
    getConfiguration: () => ({ get: (_name: string, value: unknown) => value }),
    asRelativePath: (path: string) => path,
    findFiles: async () => test.files.map(Uri.file),
    createFileSystemWatcher: (pattern: string | RelativePattern) => ({
        dispose: () => {}, onDidCreate: nothing, onDidDelete: nothing,
        onDidChange: typeof pattern === 'string' ? nothing : (callback: (uri: Uri) => void) => fileChanged.event(uri => {
            if (uri.fsPath.startsWith(`${pattern.base.fsPath}/`)) { callback(uri); }
        }),
    }),
    applyEdit: async (edit: WorkspaceEdit) => {
        edit.changes.forEach(({ uri, text }) => workspace.textDocuments.find(document => document.uri.fsPath === uri.fsPath)!.set(text));
        return true;
    },
    /** Only in the tests */
    save: (document: TextDocument) => saved.fire(document),
    /** Only in the tests */
    changeFile: (path: string) => fileChanged.fire(Uri.file(path)),
};

export const window = {
    activeColorTheme: { kind: 1 },
    onDidChangeActiveColorTheme: themeChanged.event,
    /** Only in the tests */
    setColorTheme: (kind: ColorThemeKind) => { window.activeColorTheme = { kind }; themeChanged.fire({ kind }); },
    showErrorMessage: showMessage, showWarningMessage: showMessage, showInformationMessage: showMessage,
    showQuickPick: async (items: { label: string }[]) => items.find(item => item.label === test.answer),
    createWebviewPanel: (_type: string, title: string) => (test.panel = new Panel(title)),
};

export const commands = {
    executeCommand: async (...command: unknown[]) => { test.commands.push(command); },
};

export enum ViewColumn { Active = -1 }
export enum QuickPickItemKind { Separator = -1 }
export enum ColorThemeKind { Light = 1, Dark = 2, HighContrast = 3, HighContrastLight = 4 }
