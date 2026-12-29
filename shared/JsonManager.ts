import { IdType, JsonData, BlockData, Rotation, SubsystemData, BlockRenderInformation } from "./JsonTypes";
// import { updateLinksAfterBlockMove, updateLinksAfterBlockUpdate, updateLinksAfterMerge, updateLinksAfterNodesConsolidation, updateLinksAfterNodesUpdated } from "./LInkOrganization";
import { getNonce } from "./util";
import { Bounds, Link, LinkJson, SegmentNode, TargetNodeInfo } from "./Link";
import { getLogger } from './Log';

const log = getLogger('links');

export function MergeJsons(
    jsonBase: JsonData,
    jsonChildPriority: JsonData,
    jsonChild2: JsonData,
    updateLinks: boolean = true
): JsonData {
    let mergedJson: JsonData = {
        version: Math.max(jsonBase.version, jsonChildPriority.version, jsonChild2.version),
        simulation_configuration: "",
        initialization_python_script_path: "",
        toolkit_configuration_path: "",
        blocks: [],
        links: [],
        subsystems: []
    };

    // Helper function to merge individual objects (blocks or links) property by property
    function mergeObject<T extends { id: IdType }>(
        base: T | undefined,
        priority: T | undefined,
        secondary: T | undefined
    ): T {
        const merged: T = { ...base } as T;

        // Merge properties from the secondary JSON
        if (secondary) {
            for (const key in secondary) {
                if (secondary[key] !== undefined) {
                    merged[key] = secondary[key];
                }
            }
        }

        // Merge properties from the priority JSON (overwrites secondary)
        if (priority) {
            for (const key in priority) {
                if (priority[key] !== undefined) {
                    merged[key] = priority[key];
                }
            }
        }

        return merged;
    }

    // Helper function to merge arrays of blocks or links
    function mergeArray<T extends { id: IdType }>(
        baseArray: T[] | undefined,
        priorityArray: T[] | undefined,
        secondaryArray: T[] | undefined
    ): T[] {
        const result: T[] = [];
        const seenIds = new Set<IdType>();

        // Add or merge items from the base array
        baseArray?.forEach(baseItem => {
            const priorityItem = priorityArray?.find(item => item.id === baseItem.id);
            const secondaryItem = secondaryArray?.find(item => item.id === baseItem.id);
            if (priorityItem || secondaryItem) {
                result.push(mergeObject(baseItem, priorityItem, secondaryItem));
                seenIds.add(baseItem.id);
            }
        });

        // Add or merge items from the priority array that are not in the base array
        priorityArray?.forEach(priorityItem => {
            if (!seenIds.has(priorityItem.id)) {
                const secondaryItem = secondaryArray?.find(item => item.id === priorityItem.id);
                result.push(mergeObject(undefined, priorityItem, secondaryItem));
                seenIds.add(priorityItem.id);
            }
        });

        // Add items from the secondary array that are not in the base or priority arrays
        secondaryArray?.forEach(secondaryItem => {
            if (!seenIds.has(secondaryItem.id)) {
                result.push(mergeObject(undefined, undefined, secondaryItem));
                seenIds.add(secondaryItem.id);
            }
        });

        return result;
    }

    // Merge blocks
    mergedJson.blocks = mergeArray(
        jsonBase.blocks,
        jsonChildPriority.blocks,
        jsonChild2.blocks
    );

    // Merge links
    mergedJson.links = mergeArray(
        jsonBase.links,
        jsonChildPriority.links,
        jsonChild2.links
    );

    // Merge subsystems
    mergedJson.subsystems = mergeArray(
        jsonBase.subsystems,
        jsonChildPriority.subsystems,
        jsonChild2.subsystems
    );

    function addId(value: any) {
        return {id: "dummy", value: value};
    }
    mergedJson.simulation_configuration = mergeObject(addId(jsonBase.simulation_configuration),
                                                    addId(jsonChildPriority.simulation_configuration),
                                                    addId(jsonChild2.simulation_configuration)).value;
                                                    
    mergedJson.initialization_python_script_path = mergeObject(addId(jsonBase.initialization_python_script_path),
                                                    addId(jsonChildPriority.initialization_python_script_path),
                                                    addId(jsonChild2.initialization_python_script_path)).value;

    // mergedJson = updateLinksSourceTargetPosition(mergedJson);

    return mergedJson;
}

export function deleteBlockFromJson(json: JsonData, blockId: IdType): JsonData {
    let updatedLinks = json.links;
    if (updatedLinks) {
        updatedLinks.forEach(link => {
            if (link.sourceId === blockId) {
                link.sourceId = "undefined";
                link.sourcePort = -1;
            }
            for (const segmentId in link.targetNodes) {
                const targetInfo = link.targetNodes[segmentId];
                if (targetInfo.targetId === blockId) {
                    targetInfo.targetId = "undefined";
                    targetInfo.port = -1;
                }
            }
        });
    }
    const updatedJson: JsonData = {
        ...json,
        blocks: json.blocks?.filter(block => block.id !== blockId),
        links: updatedLinks
    };
    log.debug(() => `Removed block: ${blockId}`, json, updatedJson);
    return updatedJson;
}

export function deleteSubsystemFromJson(json: JsonData, subsystemId: IdType): JsonData {
    let updatedLinks = json.links;
    if (updatedLinks) {
        updatedLinks.forEach(link => {
            if (link.sourceId === subsystemId) {
                link.sourceId = "undefined";
                link.sourcePort = -1;
            }
            for (const segmentId in link.targetNodes) {
                const targetInfo = link.targetNodes[segmentId];
                if (targetInfo.targetId === subsystemId) {
                    targetInfo.targetId = "undefined";
                    targetInfo.port = -1;
                }
            }
        });
    }
    const updatedJson: JsonData = {
        ...json,
        subsystems: json.subsystems?.filter(subsystem => subsystem.id !== subsystemId),
        links: updatedLinks
    };
    log.debug(() => `Removed subsystem: ${subsystemId}`, json, updatedJson);
    return updatedJson;
}

export function addBlockToJson(json: JsonData, block: BlockData): JsonData {
    const updatedJson: JsonData = {
        ...json,
        blocks: [...(json.blocks || []), block]
    };
    return updatedJson;
}

export function addSubsystemToJson(json: JsonData, subsystem: SubsystemData): JsonData {
    const updatedJson: JsonData = {
        ...json,
        subsystems: [...(json.subsystems || []), subsystem]
    };
    return updatedJson;
}

export function addNewJsonToJson(json: JsonData, jsonToPaste: JsonData): JsonData {
    const updatedJson: JsonData = {
        ...json,
        links: [...(json.links || []), ...(jsonToPaste.links || [])],
        blocks: [...(json.blocks || []), ...(jsonToPaste.blocks || [])],
        subsystems: [...(json.subsystems || []), ...(jsonToPaste.subsystems || [])]
    };
    return updatedJson;
}

export function addLinkToJson(json: JsonData, link: LinkJson): JsonData {
    const updatedJson: JsonData = {
        ...json,
        links: [...(json.links || []), link]
    };
    return updatedJson;
}

export function deleteLinkFromJson(json: JsonData, linkId: IdType): JsonData {
  if (!json.links) {
    return json;
  }

  return {
    ...json,
    links: json.links.filter(link => link.id !== linkId)
  };
}

export function deleteLinkFromSegmentFromJson(json: JsonData, linkId: IdType, segmentId: IdType): JsonData {
    const linkJson = json.links?.find(l => l.id === linkId);
    if (!linkJson) {
        return json;
    }
    const link = new Link(linkJson);
    const possibleToDelete = link.deleteFromSegment(segmentId);
    log.debug(() => `Possible to delete segment ${segmentId} from link ${linkId}: ${possibleToDelete}`);
    if (possibleToDelete === false) {
        log.debug(() => `Cannot delete link segment ${segmentId} from link ${linkId}: no parent with multiple children found.`);
        return deleteLinkFromJson(json, linkId);
    }

    const updatedLinkJson = link.toJson();
    const updatedJson = updateLinkInJson(json, updatedLinkJson);
    return updatedJson;
}

export function updateLinkInJson(json: JsonData, updatedLink: LinkJson): JsonData {
    // console.log(`Updating link in JSON: ${JSON.stringify(updatedLink)}`);
    const updatedJson: JsonData = {
        ...json,
        links: json.links?.map(link => (link.id === updatedLink.id ? updatedLink : link))
    };
    // console.log(`Updated JSON links: ${JSON.stringify(updatedJson.links)}`);
    return updatedJson;
}


export function moveBlockInJson(json: JsonData, blockId: IdType, x: number, y: number, selectedSelectableIds: IdType[], removeColinear: boolean = true): JsonData {
    const previousX = json.blocks?.find(b => b.id === blockId)?.x;
    const previousY = json.blocks?.find(b => b.id === blockId)?.y;

    let updatedJson: JsonData = {
        ...json,
        blocks: json.blocks?.map(block => {
            if (block.id === blockId) {
                return {
                    ...block,
                    x: x,  
                    y: y
                };
            }
            return block;
        })
    };

    if (previousX !== undefined && previousY !== undefined && (previousX !== x || previousY !== y)) {
        log.debug(() => `Calling updateLinksSourceTargetPosition after moving block ${blockId}`);
        log.debug(() => `Previous position: (${previousX}, ${previousY}), New position: (${x}, ${y})`);
        updatedJson = updateLinksSourceTargetPosition(updatedJson, selectedSelectableIds, removeColinear);
    }

    return updatedJson;
}

export function moveSubsystemInJson(json: JsonData, subsystemId: IdType, x: number, y: number, selectedSelectableIds: IdType[], removeColinear: boolean = true): JsonData {
    const previousX = json.subsystems?.find(s => s.id === subsystemId)?.x;
    const previousY = json.subsystems?.find(s => s.id === subsystemId)?.y;

    let updatedJson: JsonData = {
        ...json,
        subsystems: json.subsystems?.map(subsystem => {
            if (subsystem.id === subsystemId) {
                return {
                    ...subsystem,
                    x: x,
                    y: y
                };
            }
            return subsystem;
        })
    };

    if (previousX !== undefined && previousY !== undefined && (previousX !== x || previousY !== y)) {
        log.debug(() => `Calling updateLinksSourceTargetPosition after moving subsystem ${subsystemId}`);
        log.debug(() => `Previous position: (${previousX}, ${previousY}), New position: (${x}, ${y})`);
        updatedJson = updateLinksSourceTargetPosition(updatedJson, selectedSelectableIds, removeColinear);
    }

    return updatedJson;
}

export function resizeBlock(json: JsonData, blockId: IdType, width: number, height: number): JsonData {
    let updatedJson: JsonData = {
        ...json, 
        blocks: json.blocks?.map(block => {
            if (block.id === blockId) {
                return {
                    ...block, 
                    blockRenderInformation: block.blockRenderInformation
                    ? {
                          ...block.blockRenderInformation,
                          width,
                          height,
                      }
                    : undefined,
                };
            } else {
                return block;
            }
            
        }),
    };
    updatedJson = updateLinksSourceTargetPosition(updatedJson, []);

    return updatedJson;
}

export function resizeSubsystem(json: JsonData, subsystemId: IdType, width: number, height: number): JsonData {
    let updatedJson: JsonData = {
        ...json, 
        subsystems: json.subsystems?.map(subsystem => {
            if (subsystem.id === subsystemId) {
                return {
                    ...subsystem, 
                    subsystemRenderInformation: subsystem.subsystemRenderInformation
                    ? {
                          ...subsystem.subsystemRenderInformation,
                          width,
                          height,
                      }
                    : undefined,
                };
            } else {
                return subsystem;
            }
            
        }),
    };
    updatedJson = updateLinksSourceTargetPosition(updatedJson, []);

    return updatedJson;
}

export function rotateBlock(json: JsonData, blockId: IdType, rotation: Rotation, updateLinks: boolean = true): JsonData {
    let updatedJson: JsonData = {
        ...json,
        blocks: json.blocks?.map(block => {
            if (block.id === blockId) {
                return {
                    ...block,
                    rotation: rotation
                };
            }
            return block;
        })
    };

    log.debug(() => `Calling updateLinksSourceTargetPosition after rotating block ${blockId}`);
    updatedJson = updateLinksSourceTargetPosition(updatedJson, []);

    return updatedJson;
}


export function rotateSubsystem(json: JsonData, subsystemId: IdType, rotation: Rotation, updateLinks: boolean = true): JsonData {
    let updatedJson: JsonData = {  
        ...json,
        subsystems: json.subsystems?.map(subsystem => {
            if (subsystem.id === subsystemId) {
                return {
                    ...subsystem,
                    rotation: rotation
                };
            }
            return subsystem;
        })
    };

    log.debug(() => `Calling updateLinksSourceTargetPosition after rotating subsystem ${subsystemId}`);
    updatedJson = updateLinksSourceTargetPosition(updatedJson, []);

    return updatedJson;
}

export function rotateLink(json: JsonData, linkId: string, rotationDirection: string, centralX: number, centralY: number, selectedSelectableIds: string[]): JsonData {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);
        link.rotateLink(rotationDirection, centralX, centralY, selectedSelectableIds);
        linkJson = link.toJson();
        let newJson = updateLinkInJson(json, linkJson);
        return newJson;
    }
    return json;
}


// The segment of a target can change when the link is updated for the previous one
function* currentTargets(link: LinkJson): Generator<[IdType, TargetNodeInfo]> {
    for (const targetInfo of Object.values(link.targetNodes)) {
        const segmentId = Object.keys(link.targetNodes).find(id => link.targetNodes[id] === targetInfo);
        if (segmentId) {
            yield [segmentId, targetInfo];
        }
    }
}

export function updatePortAttachment(json: JsonData, selectedSelectableIds: IdType[]): JsonData {
    log.debug("Attaching all links to ports...");
    let updatedJson = json;
    for (let link of json.links || []) {
        // The targets go first, as with its source the link can become part of another one
        log.debug(() => `Processing link targets for link: ${link.id}`);
        for (const [segmentId, targetInfo] of currentTargets(link)) {
            log.debug(() => `Processing link target: ${link.id}, segmentId: ${segmentId}, x: ${targetInfo.x}, y: ${targetInfo.y}`);
            const targetPosition = getPortPosition(updatedJson, targetInfo.targetId, "input", targetInfo.port);
            if (targetPosition) {
                if (!isWithinDistance(targetPosition, link.targetNodes[segmentId].x, link.targetNodes[segmentId].y, 10)) {
                    log.debug(`Target position differs from link target position. Moving target node.`);
                    updatedJson = moveTargetNode(updatedJson, link.id, segmentId, link.targetNodes[segmentId].x, link.targetNodes[segmentId].y, [], true);
                }
                else {
                    updatedJson = moveTargetNode(updatedJson, link.id, segmentId, targetPosition.x, targetPosition.y, selectedSelectableIds, true);
                }
            }
            else {
                log.debug(() => `No target position found for link target: ${link.id}, segmentId: ${segmentId}`);
                let port = checkIfPortInPosition(json, link.targetNodes[segmentId].x, link.targetNodes[segmentId].y, 10, 'input', { linkId: link.id, segmentId });

                if (port && port.portType === "input") {
                    let portPosition = getPortPosition(json, port.blockId, port.portType, port.portIndex);
                    if (portPosition) {
                        updatedJson = moveTargetNode(updatedJson, link.id, segmentId, portPosition.x, portPosition.y, selectedSelectableIds, true);
                    }
                }
            }
        }
        log.debug(() => `Processing link source: ${link.id}, x: ${link.sourceX}, y: ${link.sourceY}`);
        const sourcePosition = getPortPosition(updatedJson, link.sourceId, "output", link.sourcePort);
        if (sourcePosition) {
            if (!isWithinDistance(sourcePosition, link.sourceX, link.sourceY, 10)) {
                log.debug(`Source position differs from link source position. Moving source node.`);
                updatedJson = moveSourceNode(updatedJson, link.id, link.sourceX, link.sourceY, selectedSelectableIds, true);
            }
            else {
                log.debug(`Source position matches link source position. Moving source node to port position.`);
                updatedJson = moveSourceNode(updatedJson, link.id, sourcePosition.x, sourcePosition.y, selectedSelectableIds, true);
            }
        } else {
            log.debug(() => `No source position found for link source: ${link.id}`);
            let port = checkIfPortInPosition(json, link.sourceX, link.sourceY, 10, 'output');

            if (port && port.portType === "output") {
                let portPosition = getPortPosition(json, port.blockId, port.portType, port.portIndex);
                if (portPosition) {
                    log.debug(() => `Found port at position for link source: ${link.id}, moving source node to port.`);
                    updatedJson = moveSourceNode(updatedJson, link.id, portPosition.x, portPosition.y, selectedSelectableIds, true);
                }
            }

            let linkPositionData = checkIfLinkInPosition(json, link.id, link.sourceX, link.sourceY, 10);
            if (linkPositionData && linkPositionData.linkId !== link.id) {
                log.debug(() => `Link position data found for link source: ${link.id}, segmentId: ${linkPositionData.segmentId}. Moving source node to segment.`);
                updatedJson = moveSourceNode(updatedJson, link.id, link.sourceX, link.sourceY, selectedSelectableIds, true);
            }
        }
    }
    // The links of the selection keep their shape while they are edited. Their corrections are shown, and applied when it changes.
    for (const link of updatedJson.links ?? []) {
        const straightLink = isLinkInvolved(link, selectedSelectableIds) ? undefined : correctPortEntries(updatedJson, link, false);
        if (straightLink) {
            updatedJson = updateLinkInJson(updatedJson, straightLink);
        }
    }
    return updatedJson;
}

/** If any part of the link, or a block at its ends, is one of these elements */
export function isLinkInvolved(link: LinkJson, elementIds: IdType[]): boolean {
    const hasSegment = (node: SegmentNode): boolean => elementIds.some(id => id === node.id || id.split("-").includes(node.id)) || node.children.some(hasSegment);
    return elementIds.includes(link.sourceId)
        || elementIds.includes(link.id + "SourceNode")
        || Object.entries(link.targetNodes).some(([segmentId, target]) => elementIds.includes(target.targetId) || elementIds.includes(segmentId + "TargetNode"))
        || hasSegment(link.segmentNode);
}

export function findElement(json: JsonData, id: IdType): BlockData | SubsystemData | undefined {
    return json.blocks?.find(block => block.id === id) ?? json.subsystems?.find(subsystem => subsystem.id === id);
}

export function getElementBounds(element: BlockData | SubsystemData): Bounds {
    const information = "jsonData" in element ? element.subsystemRenderInformation : element.blockRenderInformation;
    const width = information?.width ?? information?.default_width ?? 120;
    const height = information?.height ?? information?.default_height ?? 60;
    const [centerX, centerY] = [element.x + width / 2, element.y + height / 2];
    // It rotates around its center
    const [halfWidth, halfHeight] = (element.rotation ?? 0) % 180 === 0 ? [width / 2, height / 2] : [height / 2, width / 2];
    return { minX: centerX - halfWidth, maxX: centerX + halfWidth, minY: centerY - halfHeight, maxY: centerY + halfHeight };
}

/**
 * The link entering straight all the input ports it is connected to, or undefined if it already does.
 * With `goAround` also the links that come from the back of the block are changed.
 */
export function correctPortEntries(json: JsonData, linkJson: LinkJson, goAround: boolean = true): LinkJson | undefined {
    const source = findElement(json, linkJson.sourceId);
    let corrected: LinkJson | undefined;
    for (const target of Object.values(linkJson.targetNodes)) {
        const element = findElement(json, target.targetId);
        const port = element && getPortPosition(json, element.id, "input", target.port);
        if (element && port?.x === target.x && port?.y === target.y) {
            const enter = (previous: LinkJson): LinkJson | undefined => {
                const link = new Link(structuredClone(previous));
                // Its segment can be another one after cleaning the link
                const segmentId = Object.keys(link.targetNodes).find(id => link.targetNodes[id].targetId === target.targetId && link.targetNodes[id].port === target.port);
                return segmentId && link.enterInputPort(
                    segmentId, element.rotation ?? 0, goAround ? getElementBounds(element) : undefined,
                    source && { rotation: source.rotation ?? 0, bounds: getElementBounds(source) }
                ) ? link.toJson() : undefined;
            };
            const result = enter(corrected ?? linkJson);
            // Steps of a few pixels are removed when the link is cleaned, so they can not be corrected
            if (result && !enter(result)) {
                corrected = result;
            }
        }
    }
    return corrected;
}


export function attachLinkToPort(json: JsonData, linkId: IdType, segmentId: IdType, blockId: IdType, portType: "input" | "output", portIndex: number): JsonData {
    let link = json.links?.find(l => l.id === linkId);
    if (link) {
        if (portType === "input") {
            link.targetNodes[segmentId].targetId = blockId;
            link.targetNodes[segmentId].port = portIndex;
            link.targetNodes[segmentId].x = getPortPosition(json, blockId, portType, portIndex)?.x || 0;
            link.targetNodes[segmentId].y = getPortPosition(json, blockId, portType, portIndex)?.y || 0;
        } else {
            link.sourceId = blockId;
            link.sourcePort = portIndex;
            link.sourceX = getPortPosition(json, blockId, portType, portIndex)?.x || 0;
            link.sourceY = getPortPosition(json, blockId, portType, portIndex)?.y || 0;
        }
        let newJson = updateLinkInJson(json, link);
        return newJson;
    }
    return json;
}

export function createNewChildLinkFromNode(json: JsonData, linkId: IdType, previousSegmentId: IdType, nextSegmentId: IdType): [JsonData, IdType[] | undefined] {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);
        let segmentNodes = link.createNewChildLinkFromNode(previousSegmentId, nextSegmentId);
        if (!segmentNodes) {return [json, undefined];}
        linkJson = link.toJson(false); // The new branch does not have length yet, and it would be removed
        let newJson = updateLinkInJson(json, linkJson);
        return [newJson, segmentNodes.map(sn => sn.id)];
    }
    return [json, undefined];
}

export function createNewChildLinkFromSegment(json: JsonData, linkId: IdType, segmentId: IdType, clickX: number, clickY: number): [JsonData, IdType[] | undefined] {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);
        let segmentNodes = link.createNewChildLinkFromSegment(linkId, segmentId, clickX, clickY);
        if (!segmentNodes) {return [json, undefined];}
        linkJson = link.toJson(false); // The new branch does not have length yet, and it would be removed
        let newJson = updateLinkInJson(json, linkJson);
        return [newJson, segmentNodes.map(sn => sn.id)];
    }
    return [json, undefined];
}

export function getLimitsOfSegment(json: JsonData, linkId: IdType, segmentId: IdType): {before: {x: number, y: number}, after: {x: number, y: number}} | undefined {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);
        return link.getLimitsOfSegment(segmentId);
    }
    return undefined;
}

export function getPortPosition(
    json: JsonData,
    blockId: IdType,
    portType: "input" | "output",
    portIndex: number,
    ignoreRotation: boolean = false
): { x: number; y: number } | undefined {
    const portSpacing = 20;  // vertical spacing between ports
    const blockWidth = json.blocks?.find(b => b.id === blockId)?.blockRenderInformation?.width ?? json.blocks?.find(b => b.id === blockId)?.blockRenderInformation?.default_width ?? 
                        json.subsystems?.find(s => s.id === blockId)?.subsystemRenderInformation?.width ?? json.subsystems?.find(s => s.id === blockId)?.subsystemRenderInformation?.default_width ?? 120;
    const blockHeight = json.blocks?.find(b => b.id === blockId)?.blockRenderInformation?.height ?? json.blocks?.find(b => b.id === blockId)?.blockRenderInformation?.default_height ?? 
                        json.subsystems?.find(s => s.id === blockId)?.subsystemRenderInformation?.height ?? json.subsystems?.find(s => s.id === blockId)?.subsystemRenderInformation?.default_height ?? 60;


    if (!json) {return undefined;}

    let blockOrSubsystem: BlockData | SubsystemData | undefined = json.blocks?.find(b => b.id === blockId);
    if (!blockOrSubsystem) {
        const subsystem = json.subsystems?.find(s => s.id === blockId);
        if (!subsystem) {
            return undefined;
        }
        blockOrSubsystem = subsystem;
    }

    const totalPorts = portType === "input" ? blockOrSubsystem.inputPorts : blockOrSubsystem.outputPorts;

    // Calculate center-based y-offset
    const totalSpan = (totalPorts - 1) * portSpacing;
    const yOffset = portIndex * portSpacing - totalSpan / 2;

    // Unrotated position
    const localX = portType === "input" ? 0 : blockWidth;
    const localY = blockHeight / 2 + yOffset;

    let rotation = blockOrSubsystem.rotation ?? 0;
    if (ignoreRotation) {
        rotation = 0; 
    }

    // Rotate point around the center of the block
    const cx = blockOrSubsystem.x + blockWidth / 2;
    const cy = blockOrSubsystem.y + blockHeight / 2;

    let dx = localX - blockWidth / 2;
    let dy = localY - blockHeight / 2;

    let rotatedX: number, rotatedY: number;

    switch (rotation) {
        case 0:
            rotatedX = dx;
            rotatedY = dy;
            break;
        case 90:
            rotatedX = -dy;
            rotatedY = dx;
            break;
        case 180:
            rotatedX = -dx;
            rotatedY = -dy;
            break;
        case 270:
            rotatedX = dy;
            rotatedY = -dx;
            break;
        default:
            rotatedX = dx;
            rotatedY = dy;
    }

    return {
        x: cx + rotatedX,
        y: cy + rotatedY
    };
}

export function updateLinksSourceTargetPosition(json: JsonData, selectedSelectableIds: IdType[], removeColinear: boolean=true): JsonData {
    let updatedJson = json;
    for (let link of json.links || []) {
        const sourcePosition = getPortPosition(updatedJson, link.sourceId, "output", link.sourcePort);
        if (sourcePosition) {
            updatedJson = moveSourceNode(updatedJson, link.id, sourcePosition.x, sourcePosition.y, selectedSelectableIds, false, removeColinear, true);
        }
        for (const [segmentId, targetInfo] of currentTargets(link)) {
            const targetPosition = getPortPosition(updatedJson, targetInfo.targetId, "input", targetInfo.port);
            if (targetPosition) {
                updatedJson = moveTargetNode(updatedJson, link.id, segmentId, targetPosition.x, targetPosition.y, selectedSelectableIds, false, removeColinear, true);
            }
        }
    }
    return updatedJson;
}


export function moveLinkSegment(json: JsonData, linkId: IdType, segmentId: IdType,
                                targetPositionX: number,
                                targetPositionY: number,
                                selectedSelectableIds: IdType[], removeColinear: boolean=true): JsonData {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);      
        link.moveLinkSegment(segmentId, targetPositionX, targetPositionY, selectedSelectableIds); 
        linkJson = link.toJson(removeColinear);
        let newJson = updateLinkInJson(json, linkJson);
        return newJson;
    }                  
    return json;
}

export function moveLinkNode(json: JsonData, linkId: IdType, beforeId: IdType, afterId: IdType,
                             targetPositionX: number,
                             targetPositionY: number,
                             selectedSelectableIds: IdType[], removeColinear: boolean=true): JsonData {
    let linkJson = json.links?.find(l => l.id === linkId);
    if (linkJson) {
        let link = new Link(linkJson);      
        link.moveLinkNode(beforeId, afterId, targetPositionX, targetPositionY, selectedSelectableIds); 
        linkJson = link.toJson(removeColinear);
        let newJson = updateLinkInJson(json, linkJson);
        return newJson;
    }                  
    return json;
}

function moveFullSegmentNode(node: SegmentNode, deltaX: number, deltaY: number): SegmentNode {
    return {
        ...node,
        xOrY: node.orientation === "Horizontal"
            ? node.xOrY + deltaY
            : node.xOrY + deltaX,
        children: node.children.map(child => moveFullSegmentNode(child, deltaX, deltaY))
    };
}

export function moveLink(link: LinkJson, deltaX: number, deltaY: number): LinkJson {
    const targetNodes: LinkJson["targetNodes"] = {};
    for (const [segmentId, target] of Object.entries(link.targetNodes)) {
        targetNodes[segmentId] = { ...target, x: target.x + deltaX, y: target.y + deltaY };
    }
    return {
        ...link,
        sourceX: link.sourceX + deltaX,
        sourceY: link.sourceY + deltaY,
        targetNodes,
        segmentNode: moveFullSegmentNode(link.segmentNode, deltaX, deltaY)
    };
}

export function moveLinkDelta(json: JsonData, linkId: IdType, deltaX: number, deltaY: number): JsonData {
    return {
        ...json,
        links: json.links?.map(link => link.id === linkId ? moveLink(link, deltaX, deltaY) : link)
    };
}

export interface LinkEnd { linkId: IdType, segmentId: IdType }

/** An input port can only have one link. An end that is already connected to it can stay there. */
function isInputPortTaken(json: JsonData, blockId: IdType, port: number, end?: LinkEnd): boolean {
    const connected = (json.links ?? []).flatMap(link => Object.entries(link.targetNodes)
        .filter(([, target]) => target.targetId === blockId && target.port === port)
        .map(([segmentId]) => ({ linkId: link.id, segmentId })));
    return connected.length > 0 && !connected.some(({ linkId, segmentId }) => linkId === end?.linkId && segmentId === end.segmentId);
}

export function checkIfPortInPosition(json: JsonData, x: number, y: number, maxDistance: number, portType: 'input' | 'output', end?: LinkEnd): { blockId: IdType, portType: 'input' | 'output', portIndex: number } | undefined {
    let nearest: { blockId: IdType, portType: 'input' | 'output', portIndex: number } | undefined;
    let nearestDistance = maxDistance;
    for (const block of [...(json.blocks ?? []), ...(json.subsystems ?? [])]) {
        const portCount = portType === 'input' ? block.inputPorts : block.outputPorts;
        for (let portIndex = 0; portIndex < portCount; portIndex++) {
            if (portType === 'input' && isInputPortTaken(json, block.id, portIndex, end)) { continue; }
            const position = getPortPosition(json, block.id, portType, portIndex);
            const distance = position ? Math.hypot(position.x - x, position.y - y) : Infinity;
            if (distance < nearestDistance || (!nearest && distance <= maxDistance)) {
                nearest = { blockId: block.id, portType, portIndex };
                nearestDistance = distance;
            }
        }
    }
    return nearest;
}

export function checkIfLinkInPosition(json: JsonData, excludeLinkId: IdType, x: number, y: number, maxDistance: number): { linkId: IdType, segmentId: IdType } | undefined {
    if (!json.links) { return undefined; }

    log.debug(() => `Checking for link segments near position (${x}, ${y}) with max distance ${maxDistance}`);

    function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
        const vx = bx - ax;
        const vy = by - ay;
        const wx = px - ax;
        const wy = py - ay;
        const vlen2 = vx * vx + vy * vy;
        if (vlen2 === 0) {
            // a and b are the same point
            const dx = px - ax;
            const dy = py - ay;
            return Math.sqrt(dx * dx + dy * dy);
        }
        const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / vlen2));
        const projx = ax + t * vx;
        const projy = ay + t * vy;
        const dx = px - projx;
        const dy = py - projy;
        return Math.sqrt(dx * dx + dy * dy);
    }

    let best: { linkId: IdType, segmentId: IdType, dist: number } | undefined;

    for (const link of json.links) {
        if (link.id === excludeLinkId) { continue; }
        if (!link.segmentNode) { continue; }

        // traverse tree of segments (use the raw JSON segmentNode structure)
        const stack: SegmentNode[] = [link.segmentNode];
        while (stack.length > 0) {
            const node = stack.pop()!;
            // compute limits for this node using the existing helper
            const limits = getLimitsOfSegment(json, link.id, node.id);
            if (limits) {
                const d = pointToSegmentDistance(x, y, limits.before.x, limits.before.y, limits.after.x, limits.after.y);
                if (d <= maxDistance) {
                    if (!best || d < best.dist) {
                        best = { linkId: link.id, segmentId: node.id, dist: d };
                    }
                }
            }
            for (const child of node.children || []) {
                stack.push(child);
            }
        }
    }

    log.debug(() => `Best link segment found: ${best ? JSON.stringify(best) : 'none'}`);

    if (!best) { return undefined; }
    return { linkId: best.linkId, segmentId: best.segmentId };
}

function isWithinDistance(
    portPosition: { x: number, y: number },
    x: number,
    y: number,
    maxDistance: number
): boolean {
    const dx = portPosition.x - x;
    const dy = portPosition.y - y;
    return Math.sqrt(dx * dx + dy * dy) <= maxDistance;
}

export function moveSourceNode(json: JsonData, linkId: IdType, x: number, y: number, 
    selectedSelectableIds: IdType[], attachLinkToPort: boolean=false, 
    removeColinear:boolean=true, skipBlockCheck: boolean=false): JsonData {
    let attachedBlock = json.links?.find(link => link.id === linkId)?.sourceId;
    if (attachedBlock) {
        if (selectedSelectableIds.includes(attachedBlock) && !skipBlockCheck) {
            return json; // Do not move if the source node is selected
        }
    }

    let finalX = x;
    let finalY = y;
    let finalId = "undefined";
    let finalPort = -1;
    let finalLinkPositionData: { linkId: string; segmentId: string; } | undefined = undefined;

    log.debug(() => `Link position data attachLinkToPort: ${attachLinkToPort}`);
    if (attachLinkToPort) {
        let port = checkIfPortInPosition(json, x, y, 10, 'output');
        log.debug(() => `Port found when moving source node: ${JSON.stringify(port)}`);
        if (port && port.portType === "output") {
            let portPosition = getPortPosition(json, port.blockId, port.portType, port.portIndex);
            if (portPosition) {
                finalX = portPosition.x;
                finalY = portPosition.y;
                finalId = port.blockId;
                finalPort = port.portIndex;
            }
        }

        if (!port) {
            log.debug(`No port found when moving source node, checking for link position data...`);
            let linkPositionData = checkIfLinkInPosition(json, linkId, x, y, 10);
            log.debug(() => `Link position data when moving source node: ${JSON.stringify(linkPositionData)}`);
            if (linkPositionData && linkPositionData.linkId !== linkId) {
                finalLinkPositionData = linkPositionData;
            }
        }
    }

    const linkData = json.links?.find(l => l.id === linkId);
    if (!linkData) {
        return json;
    }

    // console.log(`Link json before moving source node: ${JSON.stringify(linkData)}`);

    let link = new Link(linkData);
    link.moveSourceNode(finalX, finalY, selectedSelectableIds);

    let linkJson = link.toJson(removeColinear);

    // console.log(`Resulting link json after moving source node: ${JSON.stringify(linkJson)}`);

    // console.log(`MoveSourceNode - attachLinkToPort: ${attachLinkToPort}, finalId: ${finalId}, finalPort: ${finalPort}, x: ${finalX}, y: ${finalY}`);

    if (attachLinkToPort) {
        if (finalLinkPositionData) {
            let mergedLink = new Link(linkJson);
            let receivingLinkData = json.links?.find(l => l.id === finalLinkPositionData.linkId);
            if (!receivingLinkData) {
                return json;
            }
            let receivingLink = new Link(receivingLinkData);
            const segment = receivingLink.findSegmentNodeById(finalLinkPositionData.segmentId) ?? receivingLink.segmentNode;
            let mergeX = segment.orientation === "Horizontal" ? x : segment.xOrY;
            let mergeY = segment.orientation === "Horizontal" ? segment.xOrY : y;
            receivingLink.insertLinkBranch(mergedLink, finalLinkPositionData.segmentId, mergeX, mergeY);

            json = deleteLinkFromJson(json, mergedLink.id);

            linkJson = receivingLink.toJson(removeColinear);
        }
        else {
            linkJson.sourceId = finalId;
            linkJson.sourcePort = finalPort;
        }
    }

    let updatedJson = updateLinkInJson(json, linkJson);
    return updatedJson;
}

export function moveTargetNode(
    json: JsonData,
    linkId: IdType,
    segmentIdOfNode: IdType,
    x: number,
    y: number,
    selectedSelectableIds: IdType[],
    attachLinkToPort: boolean = false,
    removeColinear:boolean=true,
    skipBlockCheck: boolean = false
): JsonData {
    // --- 1. Get link and attached target block ---
    const linkData = json.links?.find(link => link.id === linkId);
    if (!linkData) {return json;}

    const attachedBlock = linkData.targetNodes?.[segmentIdOfNode]?.targetId;
    if (attachedBlock && selectedSelectableIds.includes(attachedBlock) && !skipBlockCheck) {
        return json; // Do not move if the target block is selected
    }

    let finalX = x;
    let finalY = y;
    let finalId: IdType = "undefined";
    let finalPort = -1;

    if (attachLinkToPort) {
        const port = checkIfPortInPosition(json, x, y, 10, 'input', { linkId, segmentId: segmentIdOfNode });
        if (port && port.portType === "input") {
            const portPosition = getPortPosition(json, port.blockId, port.portType, port.portIndex);
            if (portPosition) {
                finalX = portPosition.x;
                finalY = portPosition.y;
                finalId = port.blockId;
                finalPort = port.portIndex;
            }
        }
    }

    // console.log(`Link json before moving target node: ${JSON.stringify(linkData)}`);

    let link = new Link(linkData);
    link.moveTargetNode(segmentIdOfNode, finalX, finalY, selectedSelectableIds);

    const movedTarget = link.targetNodes[segmentIdOfNode];
    let linkJson = link.toJson(removeColinear);
    // It has another id if its last segment was removed
    segmentIdOfNode = Object.keys(linkJson.targetNodes).find(id => linkJson.targetNodes[id] === movedTarget) ?? segmentIdOfNode;

    // console.log(`Resulting link json after moving target node: ${JSON.stringify(linkJson)}`);

    // console.log(`MoveTargetNode - attachLinkToPort: ${attachLinkToPort}, finalId: ${finalId}, finalPort: ${finalPort}, x: ${finalX}, y: ${finalY}`);

    if (attachLinkToPort && linkJson.targetNodes[segmentIdOfNode]) {
        linkJson.targetNodes[segmentIdOfNode].targetId = finalId;
        linkJson.targetNodes[segmentIdOfNode].port = finalPort;
    }
    
    let updatedJson = updateLinkInJson(json, linkJson);
    return updatedJson;
}



export type BlockChanges = Partial<BlockData> & Pick<BlockData, 'id'>;

/** Only what was edited, as the rest of the block can change in the diagram while its properties are being edited */
export function getBlockChanges(original: BlockData, edited: BlockData): BlockChanges {
    const changes = Object.entries(edited).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(original[key as keyof BlockData])
    );
    return { ...Object.fromEntries(changes), id: edited.id };
}

export function updateBlockParameters(json: JsonData, updatedBlock: BlockChanges): JsonData {
    const updatedJson: JsonData = {
        ...json,
        blocks: json.blocks?.map(block =>
            block.id === updatedBlock.id
                ? { ...block, ...updatedBlock }
                : block
        )
    };
    return updatedJson;
}

export function getBlockData(json: JsonData, blockId: IdType): BlockData | undefined {
    return json.blocks?.find(block => block.id === blockId);
}
