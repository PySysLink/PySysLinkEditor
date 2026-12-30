import * as path from 'path';
import * as vscode from 'vscode';

// The file is written in several parts
const WRITING_TIME = 300;

/** Tells when a simulation has written its results, also if it was started out of VS Code */
export class ResultsWatcher implements vscode.Disposable {
    private filePath: string | undefined;
    private disposables: vscode.Disposable[] = [];
    private timer: NodeJS.Timeout | undefined;

    constructor(private readonly onChange: () => void) {}

    /** Only the last file is watched. It may not exist yet, or be out of the workspace. */
    public watch(filePath: string | undefined): void {
        if (filePath === this.filePath) {
            return;
        }
        this.dispose();
        this.filePath = filePath;
        if (filePath === undefined) {
            return;
        }
        // All the files of the folder, as the name could have characters that are special in a pattern
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.file(path.dirname(filePath)), '*'), false, false, true
        );
        const notify = (uri: vscode.Uri): void => {
            if (path.basename(uri.fsPath) === path.basename(filePath)) {
                clearTimeout(this.timer);
                this.timer = setTimeout(this.onChange, WRITING_TIME);
            }
        };
        this.disposables = [watcher, watcher.onDidCreate(notify), watcher.onDidChange(notify)];
    }

    public dispose(): void {
        clearTimeout(this.timer);
        this.filePath = undefined;
        this.disposables.forEach(disposable => disposable.dispose());
        this.disposables = [];
    }
}
