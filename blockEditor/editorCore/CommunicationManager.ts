import { addBlockToJson, addLinkToJson, updatePortAttachment, attachLinkToPort, 
    createNewChildLinkFromNode, createNewChildLinkFromSegment, 
    deleteBlockFromJson, deleteLinkFromJson, getLimitsOfSegment, 
    checkIfPortInPosition, findElement, getPortPosition, MergeJsons, moveBlockInJson, moveLinkDelta, moveLinkNode, moveLinkSegment, moveSourceNode, 
    moveTargetNode, rotateBlock,  
    updateLinkInJson, 
    deleteLinkFromSegmentFromJson,
    rotateLink,
    updateLinksSourceTargetPosition,
    moveSubsystemInJson,
    rotateSubsystem,
    deleteSubsystemFromJson,
    addSubsystemToJson,
    addNewJsonToJson,
    resizeBlock,
    resizeSubsystem,
    updateBlockParameters,
    LinkEnd} from "../../shared/JsonManager";
import { BlockData, IdType, JsonData, Rotation, SubsystemData, SubsystemRenderInformation } from "../../shared/JsonTypes";
import { ConfigurationFile } from "../../shared/ConfigurationFiles";
import { getFreePortIndex } from "../../shared/Submodels";
import { ROUTING_LIBRARY, getNewTag } from "../../shared/GotoFrom";
import { NOTE_TEXT_PROPERTY } from "../../shared/Notes";
import { ElementFactory, createSubsystemFromElements, getMovableElements } from "../../shared/SubsystemCreation";
import { getNonce } from "../../shared/util";
import { BlockType, Library, Palette, PaletteViewState } from "../../shared/BlockPalette";
import { SegmentNode, LinkJson, LinkNamePosition, TargetNodeInfo, Link, collectIdsInLinkData, normalizeJunctions } from "../../shared/Link";
import { Selectable } from "../interfaces/Selectable";
import { Insertion, findInsertion, splitLink } from "../../shared/LinkSuggestions";
import { getLogger } from '../../shared/Log';

const log = getLogger('document');


export class CommunicationManager {
    vscode: any;
    freezed: boolean = false;
    freezedLocalJsonCallback: boolean = false;
    freezedLinkUpdates: boolean = false;
    disableSending: boolean = false;
    isDragging: boolean = false;
    /** The drag is done with the arrow keys, and not with the mouse */
    isMovingWithKeys: boolean = false;

    private localJson: JsonData | undefined;
    private serverJsonBeforeFreeze: JsonData | undefined;
    private serverJson: JsonData | undefined;

    private localJsonChangedCallbacks: ((json: JsonData, subsystemIds: string[]) => void)[] = [];

    private subsystemIds: IdType[] = [];

    libraries: Library[] = [];
    librariesChangedCallbacks: ((libraries: Library[], palette: Palette | null) => void)[] = [];

    constructor(vscode: any) {
        this.vscode = vscode;
    }

    public registerLocalJsonChangedCallback(callback: (json: JsonData, subsystemIds: string[]) => void) {
        this.localJsonChangedCallbacks.push(callback);
    }

    public registerLibrariesChangedCallback(callback: (libraries: Library[], palette: Palette | null) => void) {
        this.librariesChangedCallbacks.push(callback);
    }

    public freeze() {
        log.debug("Freeze called");
        if (!this.freezed) {
            this.freezed = true;
            // A copy, as some changes modify parts of the current one
            this.serverJsonBeforeFreeze = structuredClone(this.localJson);
        }
    }

    public freezeLocalJsonCallback() {
        log.debug("Freeze local json callbacks");
        if (!this.freezedLocalJsonCallback) {
            this.freezedLocalJsonCallback = true;
        }
    }

    public freezeLinkUpdates() {
        log.debug("Freeze link updates");
        if (!this.freezedLinkUpdates) {
            this.freezedLinkUpdates = true;
        }
    }

    public unfreeze() {
        log.debug("Unfreeze called");
        if (this.freezed) {
            this.freezed = false;
            let mergedJson: JsonData | undefined = undefined;
            if (this.serverJson && this.serverJsonBeforeFreeze && this.localJson) {
                log.debug("All ready to send freezed json");
                mergedJson = MergeJsons(this.serverJsonBeforeFreeze, this.localJson, this.serverJson);
            } else if (this.serverJsonBeforeFreeze && this.localJson) {
                mergedJson = MergeJsons(this.serverJsonBeforeFreeze, this.localJson, this.localJson);
            }
            if (mergedJson) {
                log.debug("set merged json");
                this.setLocalJson(mergedJson, true, undefined, true);
                this.serverJson = undefined;
                this.serverJsonBeforeFreeze = undefined;
            }
        }
    }

    /** Goes back to the diagram before the freeze, without sending anything */
    public discardFreezed() {
        const json = this.serverJson ?? this.serverJsonBeforeFreeze;
        this.freezed = false;
        this.serverJson = undefined;
        this.serverJsonBeforeFreeze = undefined;
        if (json) {
            this.setLocalJson(json, false);
        }
    }

    public unfreezeLocalJsonCallback() {
        log.debug("Unfreeze local json callback called");
        if (this.freezedLocalJsonCallback) {
            this.freezedLocalJsonCallback = false;
            this.localJsonChangedCallbacks.forEach(callback => {
                if (this.localJson) {
                    callback(this.localJson, this.subsystemIds);
                }
            });
        }
    }

    public unfreezeLinkUpdates(removeColinear: boolean = true) {
        log.debug("Unfreeze link updates called");
        if (this.freezedLinkUpdates) {
            this.freezedLinkUpdates = false;
        }
    }

    public setIsDragging(isDragging: boolean) {
        this.isDragging = isDragging;
    }

    private printJsonDiff(obj1: any, obj2: any, path: string = ''): void {
        if (typeof obj1 !== 'object' || typeof obj2 !== 'object') {
            if (obj1 !== obj2) {
                log.debug(() => `Value mismatch at ${path}: ${obj1} !== ${obj2}`);
            }
            return;
        }

        const keys = new Set([...Object.keys(obj1 || {}), ...Object.keys(obj2 || {})]);

        for (const key of keys) {
            const newPath = path ? `${path}.${key}` : key;
            this.printJsonDiff(obj1?.[key], obj2?.[key], newPath);
        }
    }

    public setLocalJson(json: JsonData, sendToServer: boolean = true, subsystemIds: IdType[] | undefined = undefined, forceUpdate: boolean = false) {

        log.debug(() => `Current json: ${JSON.stringify(this.localJson)}`);
        log.debug(() => `New json: ${JSON.stringify(json)}`);

        // TODO: Check calls to see if needed to send subsystemIds
        if (!forceUpdate && JSON.stringify(json) === JSON.stringify(this.localJson)) {
            return;
        } else {
            // this.printJsonDiff(this.localJson, json);
        }

        this.localJson = json;

        log.debug(() => `Subsystem IDs being set: ${subsystemIds ? subsystemIds.join(', ') : 'undefined'}`);
        
        if (subsystemIds) {
            this.vscode.setState({ ...this.vscode.getState(), text: JSON.stringify(this.localJson), subsystemIds: subsystemIds });
            this.subsystemIds = subsystemIds;
        }
        else {
            this.vscode.setState({ ...this.vscode.getState(), text: JSON.stringify(this.localJson), subsystemIds: this.subsystemIds });
        }
        if (!this.freezed && sendToServer) {
            this.sendJsonToServer(this.localJson);
        } 
        else if (this.freezed && sendToServer) {
            log.debug("JSON changed while freezed, storing for later");
        }
        if (!this.freezedLocalJsonCallback) {
            this.localJsonChangedCallbacks.forEach(callback => {
                if (this.localJson) {
                    callback(this.localJson, this.subsystemIds);
                }
            });
        }
    }                                                                                                                                                                                                                                                                    

    private sendJsonToServer(json: JsonData) {
        this.vscode.postMessage({
            type: 'updateJson',
            json: json,
            subsystemIds: this.subsystemIds
        });
    }

    public getSubsystemIds(): IdType[] {
        return this.subsystemIds;
    }

    public getLocalJson(): JsonData | undefined {
        return this.localJson;
    }

    public newJsonFromServer(json: JsonData, subsystemIds: IdType[]) {
        // TODO: handle subsystemIds 
        json = { ...json, links: json.links?.map(normalizeJunctions) };
        if (this.freezed) {
            if (this.serverJson === undefined) {
                this.serverJson = json;
            } else if (this.serverJson.version < json.version) {
                this.serverJson = json;
            }
        }
        else {
            let localJson = this.getLocalJson();
            if (localJson === undefined) {
                log.debug('No local JSON, setting new JSON from server');
                this.setLocalJson(json, false, subsystemIds);
            } else {
                log.debug('Setting local JSON with server JSON');
                this.setLocalJson(json, false, subsystemIds);
            }
        }
    }

    public notifyBlockSelected = (blockId: IdType, selected: boolean) => {
        if (selected) {
            this.vscode.postMessage({ type: 'blockSelected', blockId: blockId });
        } else {
            this.vscode.postMessage({ type: 'blockUnselected', blockId: blockId });
        }
    };

    public notifyDoubleClickOnBlock(id: string) {
        this.vscode.postMessage({ type: 'doubleClickOnBlock', blockId: id});
    }

    public openSubmodel(blockId: IdType) {
        this.vscode.postMessage({ type: 'openSubmodel', blockId: blockId });
    }

    public editMask() {
        this.vscode.postMessage({ type: 'editMask' });
    }

    public goToParent() {
        this.vscode.postMessage({ type: 'goToParent' });
    }

    public selectSubmodelContext() {
        this.vscode.postMessage({ type: 'selectSubmodelContext' });
    }

    public deleteBlock = (blockId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            log.debug(() => `Delete block: ${blockId}`);
            let newJson = deleteBlockFromJson(json, blockId);
            this.setLocalJson(newJson, true);
        }
    };

    public addBlock = (block: BlockData) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = addBlockToJson(json, block);
            this.setLocalJson(newJson, true);
        }
    };

    public addLink = (link: LinkJson) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = addLinkToJson(json, link);
            this.setLocalJson(newJson, true);
        }
    };

    public deleteLink = (linkId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = deleteLinkFromJson(json, linkId);
            this.setLocalJson(newJson, true);
        }
    };
    public deleteLinkFromSegment = (linkId: IdType, segmentId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = deleteLinkFromSegmentFromJson(json, linkId, segmentId);
            this.setLocalJson(newJson, true);
        }
    };

    public updateLink = (link: LinkJson): void => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = updateLinkInJson(json, link);
            log.debug(() => `Update link: ${link.id}`);
            this.setLocalJson(newJson, true);
        }
    };

    public createNewLinkFromPort = (blockId: IdType, portType: "input" | "output", portIndex: number) : LinkJson | undefined => {
        let json = this.getLocalJson();
        if (json) {
            const pos = this.getPortPosition(blockId, portType, portIndex) ?? { x: 0, y: 0 };

            const rootSegment: SegmentNode = {
                id: getNonce(),
                orientation: "Horizontal", // default orientation
                xOrY: pos.y,
                children: []
            };

            let sourceId: IdType = "undefined";
            let sourcePort = -1;
            let targetNodes: { [segmentId: IdType]: TargetNodeInfo } = {};

            if (portType === "output") {
                // Define source side
                sourceId = blockId;
                sourcePort = portIndex;

                // Create a placeholder target node linked to the root segment
                targetNodes[rootSegment.id] = {
                    targetId: "undefined",
                    port: -1,
                    x: pos.x,
                    y: pos.y
                };
            } else {
                // If input: keep source undefined, but target is defined
                targetNodes[rootSegment.id] = {
                    targetId: blockId,
                    port: portIndex,
                    x: pos.x,
                    y: pos.y
                };
            }

            const newLink: LinkJson = {
                id: getNonce(),
                sourceId,
                sourcePort,
                sourceX: pos.x,
                sourceY: pos.y,
                targetNodes,
                segmentNode: rootSegment
            };

            let newJson = addLinkToJson(json, newLink);
            log.debug(() => `Create new link from port: ${JSON.stringify(newLink)}`);
            this.setLocalJson(newJson, true);
            return newLink;
        }
        return undefined;
    };

    public isLinkFullySelected(linkId: string, selectedSelectables: Selectable[]) {
        let json = this.getLocalJson();
        if (json) {
            const link = json.links?.find(l => l.id === linkId);
            if (!link) {
                return false;
            }
            const segmentIds = this.getAllSegmentIds(link.segmentNode);
            return segmentIds.every(segmentId => selectedSelectables.some(sel => sel.getId() === segmentId));
        }
        return false;
    }

    public getAllSegmentIds(segmentNode: SegmentNode): IdType[] {
        let ids: IdType[] = [segmentNode.id];
        for (const child of segmentNode.children) {
            ids = ids.concat(this.getAllSegmentIds(child));
        }
        return ids;
    }

    public getLimitsOfSegment = (linkId: IdType, segmentId: IdType): {before: {x: number, y: number}, after: {x: number, y: number}} | undefined => {
        let json = this.getLocalJson();
        if (json) {
            return getLimitsOfSegment(json, linkId, segmentId);
        }
    };

    public createNewChildLinkFromNode(linkId: IdType, previousSegmentId: IdType, nextSegmentId: IdType): IdType[] | undefined {
        const json = this.getLocalJson();
        if (json) {
            const result = createNewChildLinkFromNode(json, linkId, previousSegmentId, nextSegmentId);
            if (!result) {
                return undefined;
            }
            const [newJson, newSegmentIds ] = result;
            this.setLocalJson(newJson, true);
            return newSegmentIds;
        }
        return undefined;
    }

    public createNewChildLinkFromSegment(linkId: IdType, segmentId: IdType, clickX: number, clickY: number): IdType[] | undefined {
        const json = this.getLocalJson();
        if (json) {
            const result = createNewChildLinkFromSegment(json, linkId, segmentId, clickX, clickY);
            if (!result) {
                return undefined;
            }
            const [ newJson, newSegmentIds ] = result;
            this.setLocalJson(newJson, true);
            return newSegmentIds;
        }
        return undefined;
    }

    public getPortPosition = (blockId: IdType, portType: "input" | "output", portIndex: number, ignoreRotation: boolean = false): { x: number, y: number } | undefined => {
        let json = this.getLocalJson();
        if (json) {
            return getPortPosition(json, blockId, portType, portIndex, ignoreRotation);
        }
        return undefined;
    };

    public attachLinkToPort = (linkId: IdType, segmentId: IdType, blockId: IdType, portType: "input" | "output", portIndex: number) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = attachLinkToPort(json, linkId, segmentId, blockId, portType, portIndex);
            this.setLocalJson(newJson, true);
        }
    };

    public updatePortAttachment = (selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = updatePortAttachment(json, selectedSelectableIds);
            this.setLocalJson(newJson, true);
        }
    };

    public updateLinksSourceTargetPosition = (selectedSelectableIds: IdType[], removeColinear: boolean=false) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = updateLinksSourceTargetPosition(json, selectedSelectableIds, removeColinear);
            this.setLocalJson(newJson, true);
        }
    };

    public moveBlock = (blockId: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveBlockInJson(json, blockId, x, y, selectedSelectableIds, !this.isDragging);
            log.debug(() => `Move block: ${blockId} to position (${x}, ${y})`);
            this.setLocalJson(newJson, true);
        }
    };

    public rotateBlock = (blockId: IdType, rotation: Rotation) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = rotateBlock(json, blockId, rotation, !this.freezedLinkUpdates);
            log.debug(() => `Rotate block: ${blockId} to rotation ${rotation}`);
            this.setLocalJson(newJson, true);
        }
    };

    public resizeBlock = (blockId: IdType, width: number, height: number, selectedSelectableIds: IdType[]) => {
        log.debug(() => `Resize block: ${blockId} to ${width}px × ${height}px`);
        let json = this.getLocalJson();
        if (json) {
            let newJson = resizeBlock(json, blockId, width, height);
            this.setLocalJson(newJson);
        }
    };

    public resizeSubsystem = (subsystemId: IdType, width: number, height: number, selectedSelectableIds: IdType[]) => {
        log.debug(() => `Resize subsystem: ${subsystemId} to ${width}px × ${height}px`);
        let json = this.getLocalJson();
        if (json) {
            let newJson = resizeSubsystem(json, subsystemId, width, height);
            this.setLocalJson(newJson);
        }
    };

    public updateBlockLabel = (blockId: IdType, label: string): void => {
        const json = this.getLocalJson();
        const block = json?.blocks?.find(candidate => candidate.id === blockId);
        if (json && block) {
            this.setLocalJson(updateBlockParameters(json, { ...block, label }));
        }
    };

    /** The note grows `missingHeight` pixels down in the screen, so that all its text can be seen */
    public updateNoteText = (noteId: IdType, text: string, missingHeight: number): void => {
        const json = this.getLocalJson();
        const note = json?.blocks?.find(candidate => candidate.id === noteId);
        const information = note?.blockRenderInformation;
        if (!json || !note || !information) { return; }

        const isVertical = note.rotation % 180 !== 0;
        const size = { width: information.width || information.default_width, height: information.height || information.default_height };
        const [side, maximum] = isVertical ? ["width", information.max_width] as const : ["height", information.max_height] as const;
        const growth = Math.max(0, Math.min(Math.ceil(missingHeight / 10) * 10, maximum - size[side]));
        size[side] += growth;
        // The elements are rotated around their center, so a vertical note would also grow up
        const shift = isVertical ? growth / 2 : 0;
        this.setLocalJson(updateBlockParameters(json, {
            ...note, x: note.x - shift, y: note.y + shift,
            properties: { ...note.properties, [NOTE_TEXT_PROPERTY]: { ...(note.properties?.[NOTE_TEXT_PROPERTY] ?? { type: "multiline" }), value: text } },
            // It is the same text that the toolkit gives
            blockRenderInformation: { ...information, text, ...(growth > 0 ? size : {}) }
        }));
    };

    public updateSubsystemLabel = (subsystemId: IdType, label: string): void => {
        const json = this.getLocalJson();
        if (json) {
            const subsystems = json.subsystems?.map(subsystem => subsystem.id === subsystemId ? { ...subsystem, label } : subsystem);
            this.setLocalJson({ ...json, subsystems });
        }
    };

    /** Without a name, the link does not have it anymore */
    public setLinkName(linkId: IdType, name: string, position: LinkNamePosition): void {
        const json = this.getLocalJson();
        if (json) {
            const links = json.links?.map(link => link.id === linkId ? { ...link, name, namePosition: position } : link);
            this.setLocalJson({ ...json, links });
        }
    }

    public rotateLink(linkId: string, rotationDirection: string, centralX: number, centralY: number, selectedSelectableIds: string[]) {
        let json = this.getLocalJson();
        if (json) {
            let newJson = rotateLink(json, linkId, rotationDirection, centralX, centralY, selectedSelectableIds);
            this.setLocalJson(newJson, true);
        }
    }


    public moveLinkDelta = (linkId: IdType, deltaX: number, deltaY: number) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveLinkDelta(json, linkId, deltaX, deltaY);
            this.setLocalJson(newJson, true);
        }
    };


    // The port that an end of a link would be connected to if it was dropped here
    public getPortInReach(x: number, y: number, portType: "input" | "output", end?: LinkEnd): { x: number, y: number } | undefined {
        const json = this.getLocalJson();
        const port = json && checkIfPortInPosition(json, x, y, 10, portType, end);
        return port && getPortPosition(json, port.blockId, portType, port.portIndex);
    }

    // An end that is dragged alone goes to the port in reach. With more elements it would change their shape.
    private getDraggedEndPosition(x: number, y: number, portType: "input" | "output", selectedSelectableIds: IdType[], linkEnd?: LinkEnd): { x: number, y: number } {
        const port = this.isDragging && selectedSelectableIds.length === 1 ? this.getPortInReach(x, y, portType, linkEnd) : undefined;
        return port ?? { x, y };
    }

    public moveSourceNode = (linkId: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            const end = this.getDraggedEndPosition(x, y, "output", selectedSelectableIds);
            let newJson = moveSourceNode(json, linkId, end.x, end.y, selectedSelectableIds, !this.isDragging, !this.isDragging);
            this.setLocalJson(newJson, true);
        }
    };

    public moveTargetNode = (linkId: IdType, segmentIdOfNode: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            const end = this.getDraggedEndPosition(x, y, "input", selectedSelectableIds, { linkId, segmentId: segmentIdOfNode });
            let newJson = moveTargetNode(json, linkId, segmentIdOfNode, end.x, end.y, selectedSelectableIds, !this.isDragging, !this.isDragging);
            this.setLocalJson(newJson, true);
        }
    };

    public requestUpdatePalette() {
        this.vscode.postMessage({ type: 'updateBlockPalette' });
    }

    public getPaletteViewState(): PaletteViewState {
        return this.vscode.getState()?.palette ?? {};
    }

    public setPaletteViewState(palette: PaletteViewState) {
        this.vscode.setState({ ...this.vscode.getState(), palette: palette });
    }

    public setBlockLibraries(libraries: Library[], palette: Palette | null) {
        log.debug(() => `Libraries are: ${JSON.stringify(libraries)}`);
        this.libraries = libraries;
        this.librariesChangedCallbacks.forEach(callback => callback(this.libraries, palette));
    }

    /** Adds a block of the palette with its center in this position, and returns its id */
    public createFromPalette(
        library: Library, blockType: BlockType, centerX: number, centerY: number, snap = (value: number) => value
    ): IdType | undefined {
        // It is the same information that the extension will add, so the block is drawn as it will be
        const blockRenderInformation = blockType.previewRenderInformation;
        const position = {
            x: snap(centerX - blockRenderInformation.default_width / 2),
            y: snap(centerY - blockRenderInformation.default_height / 2)
        };
        if (library.pluginType === 'systemLibrary' && blockType.name === 'subsystem') {
            return this.createSubsystem(position, blockRenderInformation);
        }
        if (library.pluginType === 'systemLibrary' && !['input_port', 'output_port', 'submodel'].includes(blockType.name)) {
            return undefined;
        }
        return this.createBlock(library, blockType, position);
    }

    private createSubsystem(position: { x: number, y: number }, information: SubsystemRenderInformation): IdType | undefined {
        const json = this.getLocalJson();
        if (!json) { return undefined; }
        const subsystem = this.buildSubsystem(position, information);
        this.setLocalJson(addSubsystemToJson(json, subsystem), true);
        return subsystem.id;
    }

    private buildSubsystem(position: { x: number, y: number }, information: SubsystemRenderInformation): SubsystemData {
        return {
            id: getNonce(),
            label: "New Subsystem",
            ...position,
            rotation: 0,
            inputPorts: 0,
            outputPorts: 0,
            inputPortTypes: [],
            outputPortTypes: [],
            jsonData: {
                version: 1,
                simulation_configuration: "",
                initialization_python_script_path: "",
                toolkit_configuration_path: "",
                blocks: [],
                links: [],
                subsystems: []
            },
            subsystemRenderInformation: structuredClone(information)
        };
    }

    /** Undefined if the blocks of the subsystems are not available, for example because the libraries are not loaded yet */
    private getElementFactory(): ElementFactory | undefined {
        const find = (name: string) => this.libraries
            .flatMap(library => library.blockTypes.map(blockType => ({ library, blockType })))
            .find(({ library, blockType }) => ["subsystems_library", ROUTING_LIBRARY].includes(library.name) && blockType.name === name);
        const subsystem = find("subsystem");
        if (!subsystem || !find("input_port") || !find("output_port")) { return undefined; }
        const position = { x: 0, y: 0 };
        return {
            createSubsystem: () => this.buildSubsystem(position, subsystem.blockType.previewRenderInformation),
            createBlock: name => {
                const { library, blockType } = find(name)!;
                return this.buildBlock(library, blockType, position);
            }
        };
    }

    public canCreateSubsystemFrom(selectedIds: IdType[]): boolean {
        const json = this.getLocalJson();
        return json !== undefined && getMovableElements(json, selectedIds).length > 0 && this.getElementFactory() !== undefined;
    }

    /** Moves the elements to a new subsystem, and returns its id */
    public createSubsystemFrom(selectedIds: IdType[], selectedLinkIds: IdType[], snap: (value: number) => number): IdType | undefined {
        const json = this.getLocalJson();
        const factory = this.getElementFactory();
        const result = json && factory && createSubsystemFromElements(json, selectedIds, selectedLinkIds, factory, snap);
        if (!result) { return undefined; }
        this.setLocalJson(result.json, true);
        return result.subsystemId;
    }

    public getIdsOfSubsystem(id: string, selectedSelectables: Selectable[]): [JsonData, IdType[]] {
        const json = this.getLocalJson();
        const emptyJson: JsonData = {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: []
        };

        if (!json) {
            return [emptyJson, []];
        }

        const subsystem = json.subsystems?.find((s) => s.id === id);
        if (!subsystem) {
            return [emptyJson, []];
        }

        const idsToReplace: IdType[] = [];

        const collectIds = (subsystemData: SubsystemData): void => {
            idsToReplace.push(subsystemData.id);

            subsystemData.jsonData.blocks?.forEach(block => {
                idsToReplace.push(block.id);
            });

            subsystemData.jsonData.links?.forEach(link => {
                idsToReplace.push(...collectIdsInLinkData(link));
            });

            subsystemData.jsonData.subsystems?.forEach(child => {
                collectIds(child);
            });
        };

        collectIds(subsystem);

        return [
        {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: [subsystem]
        }, idsToReplace];
    }

    private createBlock(library: Library, blockDef: BlockType, position: { x: number, y: number }): IdType {
        const block = this.buildBlock(library, blockDef, position);
        this.addBlock(block);
        return block.id;
    }

    private buildBlock(library: Library, blockDef: BlockType, position: { x: number, y: number }): BlockData {
        let properties: BlockData['properties'] = {};
        if (blockDef.configurationValues) {
            for (const key in blockDef.configurationValues) {
                const conf = blockDef.configurationValues[key];
                properties[conf.name] = {
                    type: conf.type,
                    value: conf.defaultValue,
                    ...(conf.metadata && Object.keys(conf.metadata).length > 0
                        ? { metadata: conf.metadata }
                        : {}),
                };
            }
        }

        if (library.pluginType === 'systemLibrary' && properties.PortIndex) {
            properties.PortIndex.value = getFreePortIndex(this.getLocalJson(), blockDef.name);
        }
        const blockRenderInformation = structuredClone(blockDef.previewRenderInformation);
        if (library.name === ROUTING_LIBRARY && properties.Tag) {
            properties.Tag.value = getNewTag(this.getLocalJson(), blockDef.name) ?? properties.Tag.value;
            blockRenderInformation.text = properties.Tag.value;
        }

        log.debug(() => `Properties are: ${JSON.stringify(properties)}, from configuration values: ${JSON.stringify(blockDef.configurationValues)}`);

        // Create the BlockData object
        return {
            id: getNonce(),
            blockLibrary: library.name,
            blockType: blockDef.name,
            label: blockDef.name,
            ...position,
            rotation: 0,
            // The ones of the definition can be expressions
            inputPorts: blockRenderInformation.input_ports,
            outputPorts: blockRenderInformation.output_ports,
            inputPortTypes: blockRenderInformation.input_port_types,
            outputPortTypes: blockRenderInformation.output_port_types,
            properties: properties,
            blockRenderInformation
        };
    }

    pasteJson(pastedJson: JsonData) {
        let json = this.getLocalJson();
        if (json) {
            log.debug(() => `Json before pasting: ${JSON.stringify(json)}`);
            log.debug(() => `Json to paste: ${JSON.stringify(pastedJson)}`);
            let newJson = addNewJsonToJson(json, pastedJson);
            log.debug(() => `Json after pasting: ${JSON.stringify(newJson)}`);

            this.setLocalJson(newJson, true);
        }
    }

    public moveLinkSegment(linkId: IdType, segmentId: IdType,
        targetPositionX: number,
        targetPositionY: number,
        selectedSelectableIds: IdType[]
    ) {
        
        let json = this.getLocalJson();
        if (json) {
            log.debug(() => `Move link segment ${segmentId} at position (${targetPositionX}, ${targetPositionY})`);
            let newJson = moveLinkSegment(json, linkId, segmentId, targetPositionX, targetPositionY, selectedSelectableIds, !this.isDragging);
            this.setLocalJson(newJson, true);
        }
    }

    public moveLinkNode(linkId: IdType,
        beforeId: IdType,
        afterId: IdType,
        targetPositionX: number,
        targetPositionY: number,
        selectedSelectableIds: IdType[]
    ) {
        let json = this.getLocalJson();
        if (json) {
            log.debug(() => `Move link node ${beforeId}-${afterId} at position (${targetPositionX}, ${targetPositionY})`);
            let newJson = moveLinkNode(json, linkId, beforeId, afterId, targetPositionX, targetPositionY, selectedSelectableIds, !this.isDragging);
            this.setLocalJson(newJson, true);
        }
    }

    /** The link where a block that is dragged alone would be inserted. With the keys it goes over the links in small steps, and
     * would be inserted in all of them. */
    public findInsertion(json: JsonData, elementId: IdType): Insertion | undefined {
        return this.isMovingWithKeys ? undefined : findInsertion(json, elementId);
    }

    /** Moves the block to the link where it would be inserted, if there is one in reach */
    public snapElementToLink(elementId: IdType): void {
        const json = this.getLocalJson();
        const insertion = json && this.findInsertion(json, elementId);
        const element = json && findElement(json, elementId);
        if (insertion && element) {
            const move = "jsonData" in element ? this.moveSubsystem : this.moveBlock;
            move(elementId, element.x + insertion.deltaX, element.y + insertion.deltaY, [elementId]);
        }
    }

    /** Inserts the block in the link that is under it, if there is one */
    public insertElementInLink(elementId: IdType): void {
        const json = this.getLocalJson();
        const insertion = json && this.findInsertion(json, elementId);
        const parts = insertion && splitLink(json, elementId, insertion);
        if (parts) {
            this.setLocalJson({ ...json, links: json.links?.flatMap(link => link.id === insertion.linkId ? parts : [link]) }, true);
        }
    }

    // public updateLinksAfterBatchMove() {
    //     let json = this.getLocalJson();
    //     if (json) {
    //         let newJson = updateLinksAfterBatchMove(json);
    //         this.setLocalJson(newJson, true);
    //     }
    // }

    findParentSegmentNode(linkId: string, id: string): SegmentNode | undefined {
        const linkData = this.localJson?.links?.find(l => l.id === linkId);
        if (!linkData) {return undefined;}

        const link = new Link(linkData);
        return link.findParentSegmentNode(id);
    }
    
    findSegmentNodeById(linkId: string, id: string): SegmentNode | undefined {
        const linkData = this.localJson?.links?.find(l => l.id === linkId);
        if (!linkData) {return undefined;}

        const link = new Link(linkData);
        return link.findSegmentNodeById(id);
    }


    public openSimulationOptionsFileSelector(): void {
        this.vscode.postMessage({
            type: 'openSimulationOptionsFileSelector'
        });
    }

    public openInitializationScriptFileSelector(): void {
        this.vscode.postMessage({
            type: 'openInitializationScriptFileSelector'
        });
    }

    public openToolkitConfigurationFileSelector(): void {
        this.vscode.postMessage({
            type: 'openToolkitConfigurationFileSelector'
        });
    }

    public clearConfigurationFile(file: ConfigurationFile): void {
        this.vscode.postMessage({ type: 'clearConfigurationFile', file });
    }


    public notifySubsystemSelected = (subsystemId: IdType, selected: boolean) => {
        if (selected) {
            this.vscode.postMessage({ type: 'subsystemSelected', subsystemId: subsystemId });
        } else {
            this.vscode.postMessage({ type: 'subsystemUnselected', subsystemId: subsystemId });
        }
    };

    public notifyDoubleClickOnSubsystem(id: string) {
        this.vscode.postMessage({ type: 'doubleClickOnSubsystem', subsystemId: id});
    }

    public goToSubsystem(subsystemId: string) {
        this.vscode.postMessage({ type: 'goToSubsystem', subsystemId: subsystemId });
    }

    public goToRootSubsystem() {
        this.vscode.postMessage({ type: 'goToRootSubsystem' });
    }

    public rotateSubsystem = (subsystemId: IdType, rotation: Rotation) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = rotateSubsystem(json, subsystemId, rotation, !this.freezedLinkUpdates);
            log.debug(() => `Rotate subsystem: ${subsystemId} to rotation ${rotation}`);
            this.setLocalJson(newJson, true);
        }
    };

    public moveSubsystem = (subsystemId: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveSubsystemInJson(json, subsystemId, x, y, selectedSelectableIds, !this.isDragging);
            log.debug(() => `Move subsystem: ${subsystemId} to position (${x}, ${y})`);
            this.setLocalJson(newJson, true);
        }
    };

    public deleteSubsystem = (subsystemId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            log.debug(() => `Delete subsystem: ${subsystemId}`);
            let newJson = deleteSubsystemFromJson(json, subsystemId);
            this.setLocalJson(newJson, true);
        }
    };
}