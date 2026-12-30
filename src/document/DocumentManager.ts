import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { BlockData, BlockRenderInformation, IdType, JsonData, SubsystemData, SubsystemRenderInformation } from '../../shared/JsonTypes';
import { BlockChanges, updateBlockParameters } from '../../shared/JsonManager';
import { PythonServerManager } from '../simulation/PythonServerManager';
import { SimulationManager } from '../SimulationManager';
import { SubmodelContext, isSubmodelBlock, isSubmodelFile, serializeContent, updateSubmodelProperties } from '../../shared/Submodels';
import { getLogger } from '../../shared/Log';
import { describeBlock } from '../../shared/util';

const log = getLogger('document');
const serverLog = getLogger('server');

export class DocumentManager {
    private documentLock: Promise<void> = Promise.resolve();
    private document: vscode.TextDocument;
    public get documentUri(): vscode.Uri {
        return this.document.uri;
    }

    public async save(): Promise<boolean> {
        await this.documentLock; // The changes that are being written
        return !this.document.isDirty || this.document.save();
    }

    private lastVersion: number = 0;
    private renderInfoCache: Map<string, BlockRenderInformation> = new Map();
    private subsystemRenderInfoCache: Map<string, SubsystemRenderInformation> = new Map();

    /** The ones of the last update, to not show them again each time that something is moved */
    private shownErrors = new Set<string>();

    constructor(
        document: vscode.TextDocument,
        private readonly simulationManager: SimulationManager,
        private readonly pythonServer: PythonServerManager,
        private readonly getSubmodelContext: () => SubmodelContext | undefined
    ) {
        this.document = document;
    }

    /** If the document is a submodel, that is edited as a model but it is not simulated on its own */
    public get isSubmodel(): boolean {
        return isSubmodelFile(this.document.uri.fsPath);
    }

    /** What the server needs to know about the document that is edited */
    public getServerArguments(): { pslkPath: string, context?: object } {
        const pslkPath = this.document.uri.fsPath;
        if (!this.isSubmodel) {
            return { pslkPath };
        }
        // The mask of the document, as it may not be saved
        return { pslkPath, context: { ...this.getSubmodelContext(), ...this.getMask() } };
    }

    public getJson(subsystemIds: IdType[]): JsonData {
        const root = this.getDocumentAsJson(this.document);
        return this.getSubsystemJson(root, subsystemIds);
    }

    /** The names of the subsystems of a path, that are shown to the user in place of their ids */
    public getSubsystemLabels(subsystemIds: IdType[]): Record<IdType, string> {
        const root = this.getDocumentAsJson(this.document);
        return Object.fromEntries(subsystemIds.map((id, index) =>
            [id, this.getSubsystemJson(root, subsystemIds.slice(0, index)).subsystems?.find(subsystem => subsystem.id === id)?.label ?? '']
        ));
    }

    private getSubsystemJson(
        root: JsonData,
        subsystemIds: IdType[]
    ): JsonData {

        let current = root;

        for (const id of subsystemIds) {

            const subsystem =
                current.subsystems?.find(s => s.id === id);

            if (!subsystem) {
                throw new Error(
                    `Subsystem '${id}' not found.`
                );
            }

            current = subsystem.jsonData;
        }

        return current;
    }

    private replaceSubsystemJson(
        root: JsonData,
        subsystemIds: IdType[],
        newJson: JsonData
    ): JsonData {

        if (subsystemIds.length === 0) {
            return newJson;
        }

        let current = root;

        for (let i = 0; i < subsystemIds.length - 1; i++) {

            const subsystem =
                current.subsystems?.find(
                    s => s.id === subsystemIds[i]
                );

            if (!subsystem) {
                throw new Error(
                    `Subsystem '${subsystemIds[i]}' not found.`
                );
            }

            current = subsystem.jsonData;
        }

        const target =
            current.subsystems?.find(
                s => s.id === subsystemIds[subsystemIds.length - 1]
            );

        if (!target) {
            throw new Error(
                `Subsystem '${subsystemIds[subsystemIds.length - 1]}' not found.`
            );
        }

        target.jsonData = newJson;

        return root;
    }

    public async updateBlockParameters(block: BlockChanges, subsystemIds: IdType[]): Promise<void> {
        await this.withDocumentLock(async () => {
            const json = this.getJson(subsystemIds);
            const updated = updateBlockParameters(json, block);
            const rendered = await this._updateBlockRenderInformation(updated);
            await this.updateTextDocument(this.document, rendered, subsystemIds);
        });
    }

    /** Saves what can be changed in the diagram. The rest of the document is not modified. */
    public async writeDiagram({ blocks, links, subsystems }: JsonData, subsystemIds: IdType[]): Promise<void> {
        log.debug(() => "Writing JSON to document for subsystem path: " + subsystemIds.join(" > "));
        await this.withDocumentLock(async () => {
            const json = { ...this.getJson(subsystemIds), blocks, links, subsystems };
            const rendered = await this._updateBlockRenderInformation(json);
            await this.updateTextDocument(this.document, rendered, subsystemIds);
        });
    }

    private async withDocumentLock<T>(callback: () => Promise<T>): Promise<T> {
        log.debug('Acquiring lock...');

        const releaseLock = this.documentLock.then(() => callback());
        this.documentLock = releaseLock.then(() => undefined).catch(() => {});
        log.debug('Lock released.');

        return releaseLock;
    }

    private getDocumentAsJson = (document: vscode.TextDocument): JsonData => {
        const text = document.getText();
        if (text.trim().length === 0) {
            this.lastVersion += 1;
            return {
                version: this.lastVersion,
                blocks: [],
                links: [],
                subsystems: [],
                simulation_configuration: '',
                initialization_python_script_path: '',
                toolkit_configuration_path: ''
            };
        }

        try {
            const json = JSON.parse(text);
            this.lastVersion += 1;
            json.blocks = Array.isArray(json.blocks) ? json.blocks : [];
            json.links = Array.isArray(json.links) ? json.links : [];
            json.simulation_configuration = json.simulation_configuration ?? '';
            json.initialization_python_script_path = json.initialization_python_script_path ?? '';
            json.toolkit_configuration_path = json.toolkit_configuration_path ?? '';
            json.subsystems = Array.isArray(json.subsystems) ? json.subsystems : [];

            this.updateJsonVersions(json, this.lastVersion);

            return json;
        } catch (error) {
            log.error('Error parsing document JSON:', error);
            throw new Error('Could not get document as json. Content is not valid json');
        }
    };

    private updateJsonVersions(json: JsonData, version: number): void {
        json.version = version;

        for (const subsystem of json.subsystems ?? []) {
            this.updateJsonVersions(subsystem.jsonData, version);
        }
    }

    private updateTextDocument = async (document: vscode.TextDocument, json: JsonData, subsystemIds: IdType[]) => {

        log.debug(() => "Updating text document with new JSON data on subsystem path: " + subsystemIds.join(" > "));

        const root = this.getDocumentAsJson(document);
        const previousContent = serializeContent(root);

        const updatedRoot: Partial<JsonData> =
            this.replaceSubsystemJson(
                root,
                subsystemIds,
                json
            );

        if (serializeContent(updatedRoot) === previousContent) {
            log.debug("Nothing changed, so the document is not modified");
            return;
        }

        if (this.isSubmodel) {
            // They are the ones of the model where it is used
            delete updatedRoot.simulation_configuration;
            delete updatedRoot.initialization_python_script_path;
            delete updatedRoot.toolkit_configuration_path;
        }

        const edit = new vscode.WorkspaceEdit();

        edit.replace(
            document.uri,
            new vscode.Range(0, 0, document.lineCount, 0),
            JSON.stringify(updatedRoot, null, 2)
        );

        return vscode.workspace.applyEdit(edit);
    };

    public getSimulationOptionsPath(): string | undefined {
        const json = this.getJson([]);
        return json.simulation_configuration;
    }

    public getInitializationScriptPath(): string | undefined {
        const json = this.getJson([]);
        return json.initialization_python_script_path;
    }

    public getToolkitConfigurationPath(): string | undefined {
        const json = this.getJson([]);
        return json.toolkit_configuration_path;
    }

    public async changeSimulationsOptionsFile(newPath: string): Promise<void> {
        await this.withDocumentLock(async () => {
            const json = this.getJson([]);
            json.simulation_configuration = newPath;
            await this.updateTextDocument(this.document, json, []);
        });

        this.simulationManager.setCurrentSimulationOptionsPath(newPath);
    }

    public async changeInitializationScriptFile(newPath: string): Promise<void> {
        await this.withDocumentLock(async () => {
            const json = this.getJson([]);
            json.initialization_python_script_path = newPath;
            const rendered = await this._updateBlockRenderInformation(json);
            await this.updateTextDocument(this.document, rendered, []);
        });

        this.simulationManager.setCurrentInitializationScriptPath(newPath);
    }

    public async changeToolkitConfigurationFile(newPath: string): Promise<void> {
        await this.withDocumentLock(async () => {
            const json = this.getJson([]);
            json.toolkit_configuration_path = newPath;
            const rendered = await this._updateBlockRenderInformation(json);
            await this.updateTextDocument(this.document, rendered, []);
        });

        this.simulationManager.setCurrentToolkitConfigurationFilePath(newPath);
    }

    public getMask(): { mask: string, initializationScript: string } {
        const { mask = '', initialization_script: initializationScript = '' } = this.getJson([]);
        return { mask, initializationScript };
    }

    public async changeMask(mask: string, initializationScript: string, subsystemIds: IdType[]): Promise<void> {
        await this.withDocumentLock(async () => {
            const json = { ...this.getJson([]), mask, initialization_script: initializationScript };
            await this.updateTextDocument(this.document, json, []);
        });
        await this.updateBlockRenderInformation(subsystemIds);
    }

    /** `forget` is needed if another file has changed, as the information that is kept only depends on the document. */
    public async updateBlockRenderInformation(subsystemIds: IdType[], forget = false): Promise<void> {
        await this.withDocumentLock(async () => {
            if (forget) {
                this.renderInfoCache.clear();
                this.subsystemRenderInfoCache.clear();
            }
            const currentJson = this.getJson(subsystemIds);
            const updatedJson = await this._updateBlockRenderInformation(currentJson);
            await this.updateTextDocument(this.document, updatedJson, subsystemIds);
        });
    }


    private async _updateBlockRenderInformation(json: JsonData): Promise<JsonData> {
        if (!this.pythonServer.isRunning()) {
            serverLog.debug('Python server is not running, skipping block render information update.');
            return json;
        }

        const serverArguments = this.getServerArguments();
        const errors = new Set<string>();
        const blocks = json.blocks ?? [];
        const blockPromises = blocks.map(async block => {
            try {
                const renderInfo = await this.getBlockRenderInformation(block, serverArguments, errors);
                if (renderInfo) {
                    renderInfo.width = block.blockRenderInformation?.width;
                    renderInfo.height = block.blockRenderInformation?.height;
                    block.blockRenderInformation = renderInfo;
                    block.inputPorts = renderInfo.input_ports;
                    block.outputPorts = renderInfo.output_ports;
                    block.inputPortTypes = renderInfo.input_port_types;
                    block.outputPortTypes = renderInfo.output_port_types;
                    if (isSubmodelBlock(block)) {
                        block.properties = updateSubmodelProperties(block.properties ?? {}, renderInfo.additional_properties);
                        return;
                    }
                    for (const [key, val] of Object.entries(renderInfo.additional_properties)) {
                        log.debug(() => `Ensuring property '${key}' exists for block ${block.id}`);
                        if (!block.properties) {
                            block.properties = {};
                        }
                        if (!block.properties[key]) {
                            block.properties[key] = {
                                type: val.type,
                                value: val.defaultValue,
                                ...(val.metadata && Object.keys(val.metadata).length > 0
                                    ? { metadata: val.metadata }
                                    : {}),
                            };
                        }
                    }
                }
            } catch (err) {
                serverLog.error(`Error getting block render information for block ${describeBlock(block)}:`, err);
            }
        });

        const subsystemPromises = (json.subsystems ?? []).map(async subsystem => {
            try {
                const subsystemRenderInfo = await this.getSubsystemRenderInformation(subsystem, serverArguments, errors);
                if (subsystemRenderInfo) {
                    subsystemRenderInfo.width = subsystem.subsystemRenderInformation?.width;
                    subsystemRenderInfo.height = subsystem.subsystemRenderInformation?.height;
                    subsystem.subsystemRenderInformation = subsystemRenderInfo;
                    subsystem.inputPorts = subsystemRenderInfo.input_ports;
                    subsystem.outputPorts = subsystemRenderInfo.output_ports;
                    subsystem.inputPortTypes = subsystemRenderInfo.input_port_types;
                    subsystem.outputPortTypes = subsystemRenderInfo.output_port_types;
                }
            } catch (err) {
                serverLog.error(`Error getting subsystem render information for block ${describeBlock(subsystem)}:`, err);
            }
        });

        await Promise.all([...blockPromises, ...subsystemPromises]);
        for (const error of errors) {
            if (!this.shownErrors.has(error)) {
                vscode.window.showErrorMessage(error);
            }
        }
        this.shownErrors = errors;

        return json;
    }

    private async getBlockRenderInformation(block: BlockData, serverArguments: object, errors: Set<string>): Promise<BlockRenderInformation | undefined> {
        const cacheKey = this.hashKey(block, serverArguments);
        const cached = this.renderInfoCache.get(cacheKey);
        if (cached) {
            return cached;
        }

        try {
            const result = await this.pythonServer.sendRequestAsync({
                method: 'getBlockRenderInformation',
                params: {
                    block,
                    ...serverArguments
                }
            }, 10000);

            const renderInfo = typeof result === 'string' ? JSON.parse(result) : result;
            if (renderInfo) {
                this.renderInfoCache.set(cacheKey, renderInfo);
            }
            return renderInfo;
        } catch (error) {
            serverLog.error(`Error on python server while getting block render information for block ${describeBlock(block)}: ${error}`);
            errors.add(`Error on python server while getting block render information: ${error}`);
        }
    }

    private async getSubsystemRenderInformation(subsystem: SubsystemData, serverArguments: object, errors: Set<string>): Promise<SubsystemRenderInformation | undefined> {
        const cacheKey = this.hashKey(subsystem, serverArguments);
        const cached = this.subsystemRenderInfoCache.get(cacheKey);
        if (cached) {
            return cached;
        }

        try {
            const result = await this.pythonServer.sendRequestAsync({
                method: 'getSubsystemRenderInformation',
                params: {
                    subsystem,
                    ...serverArguments
                }
            }, 10000);

            const renderInfo = typeof result === 'string' ? JSON.parse(result) : result;
            if (renderInfo) {
                this.subsystemRenderInfoCache.set(cacheKey, renderInfo);
            }
            return renderInfo;
        } catch (error) {
            serverLog.error(`Error on python server while getting subsystem render information for block ${describeBlock(subsystem)}: ${error}`);
            errors.add(`Error on python server while getting subsystem render information: ${error}`);
        }
    }

    private hashKey(element: BlockData | SubsystemData, serverArguments: object): string {
        const ignoredFields = new Set([
            "x",
            "y",
            "rotation",
        ]);

        const relevant = Object.fromEntries(
            Object.entries(element).filter(([key]) => !ignoredFields.has(key))
        );

        return crypto
            .createHash("sha256")
            .update(JSON.stringify([relevant, serverArguments]))
            .digest("hex");
    }
}
