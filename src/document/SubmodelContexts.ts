import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ConfigurationFile, RESERVED_NAMES } from '../../shared/ConfigurationFiles';
import { IdType, JsonData } from '../../shared/JsonTypes';
import { SubmodelContext } from '../../shared/Submodels';
import { describeContext, findSubmodelUses, findSystemOfContext, findUseOfContext, sortByProximity } from './submodelUses';
import { getLogger } from '../../shared/Log';

const log = getLogger('document');

const NO_CONTEXT = 'None';

/** As it is in the editor, also if it is not saved */
function readModel(filePath: string): Partial<JsonData> | undefined {
    try {
        const document = vscode.workspace.textDocuments.find(candidate => candidate.uri.scheme === 'file' && candidate.uri.fsPath === filePath);
        const text = document ? document.getText() : fs.readFileSync(filePath, 'utf8');
        return text.trim() ? JSON.parse(text) : {};
    } catch (error) {
        log.debug(() => `Could not read ${filePath}: ${error}`);
        return undefined;
    }
}

/**
 * Where each submodel is used while it is edited. It gives the variables, the configuration and the results that are not in its
 * file. It is remembered in the workspace, and never saved in the file.
 */
export class SubmodelContexts implements vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<string>();
    /** With the path of the submodel */
    public readonly onDidChange = this.changed.event;
    /** The ones in use. It is null if there is not any, or if the user does not want it. */
    private readonly contexts = new Map<string, SubmodelContext | null>();

    private readonly saved = new vscode.EventEmitter<string>();
    /** With the path of any file. The models and submodels can also have been changed out of VS Code. */
    public readonly onDidSaveFile = this.saved.event;

    private readonly systemRequested = new vscode.EventEmitter<string>();
    /** With the path of a file, whose editor has to show another system */
    public readonly onDidRequestSystem = this.systemRequested.event;
    private readonly requestedSystems = new Map<string, IdType[]>();

    private readonly disposables: vscode.Disposable[] = [this.changed, this.saved, this.systemRequested];

    constructor(private readonly state: vscode.Memento) {
        const watcher = vscode.workspace.createFileSystemWatcher(`**/{*.pslk,*.spslk,${Object.values(RESERVED_NAMES).join(',')}}`);
        const notify = (uri: vscode.Uri): void => this.saved.fire(uri.fsPath);
        this.disposables.push(
            watcher, watcher.onDidChange(notify), watcher.onDidCreate(notify), watcher.onDidDelete(notify),
            // The watcher only has the files of the workspace
            vscode.workspace.onDidSaveTextDocument(({ uri }) => notify(uri))
        );
    }

    public dispose(): void {
        this.disposables.forEach(disposable => disposable.dispose());
    }

    public get(submodelPath: string): SubmodelContext | undefined {
        return this.contexts.get(submodelPath) ?? undefined;
    }

    public async set(submodelPath: string, context: SubmodelContext | null): Promise<void> {
        this.contexts.set(submodelPath, context);
        await this.state.update(this.getKey(submodelPath), context);
        this.changed.fire(submodelPath);
    }

    /** Chooses a context when a submodel is opened, if there is not one yet */
    public async initialize(submodelPath: string): Promise<void> {
        if (this.contexts.has(submodelPath)) {
            return;
        }
        const saved = this.state.get<SubmodelContext | null>(this.getKey(submodelPath));
        let context: SubmodelContext | null | undefined = saved;
        if (saved === undefined || (saved && !this.isValid(submodelPath, saved))) {
            const models = await this.findModels(submodelPath);
            const use = findSubmodelUses(models, submodelPath, readModel)[0];
            context = use ? { pslkPath: use.pslkPath, blockIds: use.blockIds } : models[0] ? { pslkPath: models[0], blockIds: [] } : null;
        }
        // It could have been opened from a model in the meantime
        if (!this.contexts.has(submodelPath)) {
            this.contexts.set(submodelPath, context ?? null);
        }
    }

    /** The path of a file of a model. It is the reserved one if the model does not select another. It may not exist. */
    public getConfigurationFile(pslkPath: string, file: ConfigurationFile): string {
        return vscode.Uri.file(path.resolve(path.dirname(pslkPath), readModel(pslkPath)?.[file] || RESERVED_NAMES[file])).fsPath;
    }

    public describe(submodelPath: string): string {
        const context = this.get(submodelPath);
        return context ? describeContext(context, findUseOfContext(context, submodelPath, readModel)?.labels ?? []) : NO_CONTEXT;
    }

    /** Opens the system where a submodel is used, with its editor */
    public async openParent(submodelPath: string, openEditor: (uri: vscode.Uri) => Thenable<unknown>): Promise<void> {
        const context = this.get(submodelPath);
        const system = context && findSystemOfContext(context, readModel);
        if (!system) {
            throw new Error('The system that uses it was not found. Choose another context for the submodel.');
        }
        const uri = vscode.Uri.file(system.filePath);
        if (system.context && JSON.stringify(system.context) !== JSON.stringify(this.get(uri.fsPath))) {
            await this.set(uri.fsPath, system.context);
        }
        this.requestedSystems.set(uri.fsPath, system.subsystemIds);
        await openEditor(uri);
        if (this.requestedSystems.has(uri.fsPath)) {
            this.systemRequested.fire(uri.fsPath); // It was already open
        }
    }

    /** The subsystem that an editor has to show, if it was requested */
    public takeRequestedSystem(filePath: string): IdType[] | undefined {
        const subsystemIds = this.requestedSystems.get(filePath);
        this.requestedSystems.delete(filePath);
        return subsystemIds;
    }

    /** Lets the user choose between all the blocks that use the submodel, and all the models */
    public async select(submodelPath: string): Promise<void> {
        const models = await this.findModels(submodelPath);
        const items: (vscode.QuickPickItem & { context?: SubmodelContext | null })[] = [
            { label: 'Blocks with this submodel', kind: vscode.QuickPickItemKind.Separator },
            ...findSubmodelUses(models, submodelPath, readModel).map(use => ({
                label: describeContext(use, use.labels),
                description: vscode.workspace.asRelativePath(use.pslkPath),
                context: { pslkPath: use.pslkPath, blockIds: use.blockIds },
            })),
            { label: 'Only the variables and configuration of a model', kind: vscode.QuickPickItemKind.Separator },
            ...models.map(pslkPath => ({
                label: describeContext({ pslkPath, blockIds: [] }, []),
                description: vscode.workspace.asRelativePath(pslkPath),
                context: { pslkPath, blockIds: [] },
            })),
            { label: '', kind: vscode.QuickPickItemKind.Separator },
            { label: NO_CONTEXT, description: 'Only the default plugins, without the variables of a model', context: null },
        ];
        const selected = await vscode.window.showQuickPick(items, {
            title: 'Context of the submodel',
            placeHolder: 'Where the variables, the toolkit configuration and the results of the scopes come from',
        });
        if (selected?.context !== undefined) {
            await this.set(submodelPath, selected.context);
        }
    }

    private isValid(submodelPath: string, context: SubmodelContext): boolean {
        return context.blockIds.length === 0
            ? fs.existsSync(context.pslkPath)
            : findUseOfContext(context, submodelPath, readModel) !== undefined;
    }

    private async findModels(submodelPath: string): Promise<string[]> {
        const paths = (await vscode.workspace.findFiles('**/*.pslk', '**/node_modules/**')).map(uri => uri.fsPath);
        // It may not be in the workspace
        const directory = path.dirname(submodelPath);
        const names = fs.existsSync(directory) ? fs.readdirSync(directory) : [];
        const neighbors = names.filter(name => name.toLowerCase().endsWith('.pslk')).map(name => path.join(directory, name));
        return sortByProximity([...new Set([...paths, ...neighbors])], submodelPath);
    }

    private getKey(submodelPath: string): string {
        return `submodelContext:${submodelPath}`;
    }
}
