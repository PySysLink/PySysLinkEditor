import { addBlockToJson, addLinkToJson, updatePortAttachment, attachLinkToPort, 
    createNewChildLinkFromNode, createNewChildLinkFromSegment, 
    deleteBlockFromJson, deleteLinkFromJson, getLimitsOfSegment, 
    getPortPosition, MergeJsons, moveBlockInJson, moveLinkDelta, moveLinkNode, moveLinkSegment, moveSourceNode, 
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
    updateBlockParameters} from "../../shared/JsonManager";
import { BlockData, IdType, JsonData, Rotation, SubsystemData } from "../../shared/JsonTypes";
import { getNonce } from "../../shared/util";
import { Library, Palette, PaletteViewState } from "../../shared/BlockPalette";
import { SegmentNode, LinkJson, TargetNodeInfo, Link, collectIdsInLinkData } from "../../shared/Link";
import { Selectable } from "../interfaces/Selectable";


export class CommunicationManager {
    vscode: any;
    freezed: boolean = false;
    freezedLocalJsonCallback: boolean = false;
    freezedLinkUpdates: boolean = false;
    disableSending: boolean = false;
    isDragging: boolean = false;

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

    print(text: string) {
        console.log(text);
        // this.vscode.postMessage({
        //     type: 'print',
        //     text: text
        // });
    }

    public registerLocalJsonChangedCallback(callback: (json: JsonData, subsystemIds: string[]) => void) {
        this.localJsonChangedCallbacks.push(callback);
    }

    public registerLibrariesChangedCallback(callback: (libraries: Library[], palette: Palette | null) => void) {
        this.librariesChangedCallbacks.push(callback);
    }

    public freeze() {
        this.print("Freeze called");
        if (!this.freezed) {
            this.freezed = true;
            this.serverJsonBeforeFreeze = this.localJson;
        }
    }

    public freezeLocalJsonCallback() {
        this.print("Freeze local json callbacks");
        if (!this.freezedLocalJsonCallback) {
            this.freezedLocalJsonCallback = true;
        }
    }

    public freezeLinkUpdates() {
        this.print("Freeze link updates");
        if (!this.freezedLinkUpdates) {
            this.freezedLinkUpdates = true;
        }
    }

    public unfreeze() {
        this.print("Unfreeze called");
        if (this.freezed) {
            this.freezed = false;
            let mergedJson: JsonData | undefined = undefined;
            if (this.serverJson && this.serverJsonBeforeFreeze && this.localJson) {
                this.print("All ready to send freezed json");
                mergedJson = MergeJsons(this.serverJsonBeforeFreeze, this.localJson, this.serverJson);
            } else if (this.serverJsonBeforeFreeze && this.localJson) {
                mergedJson = MergeJsons(this.serverJsonBeforeFreeze, this.localJson, this.localJson);
            }
            if (mergedJson) {
                this.print("set merged json");
                this.setLocalJson(mergedJson, true, undefined, true);
                this.serverJson = undefined;
                this.serverJsonBeforeFreeze = undefined;
            }
        }
    }

    public unfreezeLocalJsonCallback() {
        this.print("Unfreeze local json callback called");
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
        this.print("Unfreeze link updates called");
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
                this.print(`Value mismatch at ${path}: ${obj1} !== ${obj2}`);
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

        console.log(`Current json: ${JSON.stringify(this.localJson)}`);
        console.log(`New json: ${JSON.stringify(json)}`);

        // TODO: Check calls to see if needed to send subsystemIds
        if (!forceUpdate && JSON.stringify(json) === JSON.stringify(this.localJson)) {
            return;
        } else {
            // this.print('JSON changed:');
            // this.printJsonDiff(this.localJson, json);
        }

        this.localJson = json;

        console.log(`Subsystem IDs being set: ${subsystemIds ? subsystemIds.join(', ') : 'undefined'}`);
        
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
            this.print("JSON changed while freezed, storing for later");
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

    public getLocalJson(): JsonData | undefined {
        return this.localJson;
    }

    public newJsonFromServer(json: JsonData, subsystemIds: IdType[]) {
        // TODO: handle subsystemIds 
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
                this.print('No local JSON, setting new JSON from server');
                this.setLocalJson(json, false, subsystemIds);
            } else {
                this.print('Setting local JSON with server JSON');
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

    public deleteBlock = (blockId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            this.print(`Delete block: ${blockId}`);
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
            this.print(`Update link: ${link.id}`);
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
            this.print(`Create new link from port: ${JSON.stringify(newLink)}`);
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
            this.print(`Move block: ${blockId} to position (${x}, ${y})`);
            this.setLocalJson(newJson, true);
        }
    };

    public rotateBlock = (blockId: IdType, rotation: Rotation) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = rotateBlock(json, blockId, rotation, !this.freezedLinkUpdates);
            this.print(`Rotate block: ${blockId} to rotation ${rotation}`);
            this.setLocalJson(newJson, true);
        }
    };

    public resizeBlock = (blockId: IdType, width: number, height: number, selectedSelectableIds: IdType[]) => {
        this.print(`Resize block: ${blockId} to ${width}px × ${height}px`);
        let json = this.getLocalJson();
        if (json) {
            let newJson = resizeBlock(json, blockId, width, height);
            this.setLocalJson(newJson);
        }
    };

    public resizeSubsystem = (subsystemId: IdType, width: number, height: number, selectedSelectableIds: IdType[]) => {
        this.print(`Resize subsystem: ${subsystemId} to ${width}px × ${height}px`);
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
            // this.print(`Move link: ${linkId} by delta (${deltaX}, ${deltaY})`);
            this.setLocalJson(newJson, true);
        }
    };


    public moveSourceNode = (linkId: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveSourceNode(json, linkId, x, y, selectedSelectableIds, !this.isDragging, !this.isDragging);
            // this.print(`Move source node of link: ${linkId} to position (${x}, ${y})`);
            this.setLocalJson(newJson, true);
        }
    };

    public moveTargetNode = (linkId: IdType, segmentIdOfNode: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveTargetNode(json, linkId, segmentIdOfNode, x, y, selectedSelectableIds, !this.isDragging, !this.isDragging);
            // this.print(`Move target node of link: ${linkId} to position (${x}, ${y})`);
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
        this.print(`Libraries are: ${JSON.stringify(libraries)}`);
        this.libraries = libraries;
        this.librariesChangedCallbacks.forEach(callback => callback(this.libraries, palette));
    }

    public createSubsystem = (x: number, y: number) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = addSubsystemToJson(json, {
                id: getNonce(),
                label: "New Subsystem",
                x,
                y,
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
                }
            });
            this.setLocalJson(newJson, true);
        }
    };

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

    public createBlockOfType(library: string, blockType: string, x: number, y: number) {
        // Find the block definition from the libraries
        const lib = this.libraries.find(l => l.name === library && l.blockTypes.some(b => b.name === blockType));
        const blockDef = lib?.blockTypes.find(b => b.name === blockType);

        if (!lib || !blockDef) {
            this.print(`Block type ${blockType} not found in library ${library}`);
            return;
        }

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

        this.print(`Properties are: ${JSON.stringify(properties)}, from configuration values: ${JSON.stringify(blockDef.configurationValues)}`);

        // Create the BlockData object
        const newBlock: BlockData = {
            id: getNonce(),
            blockLibrary: library,
            blockType: blockType,
            label: blockType,
            x,
            y,
            rotation: 0,
            inputPorts: blockDef.inputPortNumber,
            outputPorts: blockDef.outputPortNumber,
            inputPortTypes: blockDef.inputPortTypes,
            outputPortTypes: blockDef.outputPortTypes,
            properties: properties
        };

        this.addBlock(newBlock);
    }

    pasteJson(pastedJson: JsonData) {
        let json = this.getLocalJson();
        if (json) {
            console.log(`Json before pasting: ${JSON.stringify(json)}`);
            console.log(`Json to paste: ${JSON.stringify(pastedJson)}`);
            let newJson = addNewJsonToJson(json, pastedJson);
            console.log(`Json after pasting: ${JSON.stringify(newJson)}`);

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
            this.print(`Move link segment ${segmentId} at position (${targetPositionX}, ${targetPositionY})`);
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
            this.print(`Move link node ${beforeId}-${afterId} at position (${targetPositionX}, ${targetPositionY})`);
            let newJson = moveLinkNode(json, linkId, beforeId, afterId, targetPositionX, targetPositionY, selectedSelectableIds, !this.isDragging);
            this.setLocalJson(newJson, true);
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
            this.print(`Rotate subsystem: ${subsystemId} to rotation ${rotation}`);
            this.setLocalJson(newJson, true);
        }
    };

    public moveSubsystem = (subsystemId: IdType, x: number, y: number, selectedSelectableIds: IdType[]) => {
        let json = this.getLocalJson();
        if (json) {
            let newJson = moveSubsystemInJson(json, subsystemId, x, y, selectedSelectableIds, !this.isDragging);
            this.print(`Move subsystem: ${subsystemId} to position (${x}, ${y})`);
            this.setLocalJson(newJson, true);
        }
    };

    public deleteSubsystem = (subsystemId: IdType) => {
        let json = this.getLocalJson();
        if (json) {
            this.print(`Delete subsystem: ${subsystemId}`);
            let newJson = deleteSubsystemFromJson(json, subsystemId);
            this.setLocalJson(newJson, true);
        }
    };
}