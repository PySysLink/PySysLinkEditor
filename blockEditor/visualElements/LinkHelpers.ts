// import { debug, timeStamp } from 'console';
import { Selectable } from '../interfaces/Selectable';
import { IdType, JsonData } from '../../shared/JsonTypes';
import { isMovable, Movable } from '../interfaces/Movable';
import { CommunicationManager } from '../editorCore/CommunicationManager';
import { Copiable } from '../interfaces/Copiable';
import { collectIdsInLinkData } from '../../shared/Link';
import { getLogger } from '../../shared/Log';

const log = getLogger('links');

const CONNECTED_SOURCE_GRAB_DISTANCE = 9;

export class LinkNode extends Copiable implements Movable {
    id: string;
    getNeighboringSegmentsToNode: (nodeId: IdType) => { before: LinkSegment; after: LinkSegment; } | undefined;

    protected linkId: IdType;
    public getLinkId(): IdType {
        return this.linkId;    
    }
    public getId(): IdType {
        return this.id;    
    }
    nodeElement: SVGElement;
    isHighlighted: boolean = false;

    private onDeleteCallbacks: ((communicationManager: CommunicationManager) => void)[] = [];


    public getElement(): HTMLElement | SVGElement {
        return this.nodeElement;
    }

    constructor (linkId: IdType, id: string, 
                getNeighboringSegmentsToNode: (nodeId: IdType) => { before: LinkSegment; after: LinkSegment; } | undefined,
                onDelete: ((communicationManager: CommunicationManager) => void) | undefined = undefined) {
        super();
        this.linkId = linkId;
        this.id = id;
        this.getNeighboringSegmentsToNode = getNeighboringSegmentsToNode;
        if (onDelete) {
            this.onDeleteCallbacks.push(onDelete);
        }

        this.nodeElement = this.createNodeElement();
        
        this.nodeElement.classList.add('link-node');
        if (this._isSelected) {
            this.nodeElement.classList.add('selected');
        }
        if (this.isHighlighted) {
            this.nodeElement.classList.add('highlighted');
        }
    }

    public copy(selectedSelectables: Selectable[], communicationManager: CommunicationManager): [JsonData, IdType[]] {
        return [
        {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: []
        }, []];
    }

    protected createNodeElement(): SVGElement {
        // console.log("Creating a link node element");
        return document.createElementNS("http://www.w3.org/2000/svg", "circle");
    }
    
    getPosition(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        let beforeAndAfterSegments = this.getNeighboringSegmentsToNode(this.id);
        if (beforeAndAfterSegments) {
            return communicationManager.getLimitsOfSegment(this.linkId, beforeAndAfterSegments?.before.id)?.after;
        }
        return undefined;
    }

    getPositionForRotation(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        return this.getPosition(communicationManager);
    }

    moveTo(x: number, y: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        const selectedSelectableIds: IdType[] = selectables.filter(selectable => selectable.isSelected()).map(selectable => selectable.getId());
        const neighboringSegments = this.getNeighboringSegmentsToNode(this.id);
        if (neighboringSegments === undefined) {
            log.error(`Cannot move link node ${this.id} because neighboring segments are undefined.`);
            return;
        }
        communicationManager.moveLinkNode(this.linkId, neighboringSegments.before.id, neighboringSegments.after.id, x, y, selectedSelectableIds);
    }

    moveDelta(deltaX: number, deltaY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let position = this.getPosition(communicationManager);
        if (position) {
            const newX = position.x + deltaX;
            const newY = position.y + deltaY;
            this.moveTo(newX, newY, communicationManager, selectables);
        }
    }

    moveClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    moveCounterClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {
        const position = this.getPosition(communicationManager);
        if (position) {
            this.getElement().setAttribute("cx", String(position.x));
            this.getElement().setAttribute("cy", String(position.y));
        }
    }

    /** If it is the end of a link and it is not at the port that it is connected to */
    public isFree(): boolean {
        return this.nodeElement.classList.contains('free');
    }

    public highlight(): void {
        this.isHighlighted = true;
        log.debug("Highlighted!");
        if (this.nodeElement) {
            this.nodeElement.classList.add('highlighted');
        }
    }
    
    public unhighlight(): void {
        this.isHighlighted = false;
        if (this.nodeElement) {
            this.nodeElement.classList.remove('highlighted');
        }
    }

    public delete = (communicationManager: CommunicationManager): void => {
        this.onDeleteCallbacks.forEach(callback => callback(communicationManager));
    };

    public addOnDeleteCallback(callback: (communicationManager: CommunicationManager) => void) {
        this.onDeleteCallbacks.push(callback);
    }
}

export class SourceNode extends LinkNode implements Movable {
    public getId(): IdType {
        return this.linkId + "SourceNode";    
    }
    constructor(linkId: IdType, 
        getNeighboringSegmentsToNode: (nodeId: IdType) => { before: LinkSegment; after: LinkSegment; } | undefined,
        onDelete: ((communicationManager: CommunicationManager) => void) | undefined = undefined) {
        super(linkId, linkId + "SourceNode", getNeighboringSegmentsToNode, onDelete);
        this.nodeElement.classList.add('source-node');
    }

    // The dot is at the end of the link, and an invisible circle is what the mouse finds
    protected createNodeElement(): SVGElement {
        const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
        for (const name of ["source-dot", "source-grab"]) {
            const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            circle.classList.add(name);
            group.appendChild(circle);
        }
        return group;
    }

    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {
        const linkData = json.links?.find(link => link.id === this.linkId);

        if (linkData) {
            // At a port it is grabbed from outside of the block, as its border is for resizing
            const block = [...(json.blocks ?? []), ...(json.subsystems ?? [])].find(candidate => candidate.id === linkData.sourceId);
            const angle = (block?.rotation ?? 0) * Math.PI / 180;
            // While it is dragged away it still has its block, but it is not at the port
            const port = communicationManager.getPortPosition(linkData.sourceId, "output", linkData.sourcePort);
            const isAtPort = port?.x === linkData.sourceX && port?.y === linkData.sourceY;
            const distance = isAtPort ? CONNECTED_SOURCE_GRAB_DISTANCE : 0;
            this.nodeElement.classList.toggle('free', !isAtPort);
            const [dot, grab] = Array.from(this.getElement().children);
            dot.setAttribute("cx", String(linkData.sourceX));
            dot.setAttribute("cy", String(linkData.sourceY));
            grab.setAttribute("cx", String(linkData.sourceX + Math.round(Math.cos(angle)) * distance));
            grab.setAttribute("cy", String(linkData.sourceY + Math.round(Math.sin(angle)) * distance));
            this.nodeElement.classList.toggle(
                "port-connected",
                linkData.sourceId !== "undefined" && linkData.sourcePort >= 0
            );
        }
    }

    public copy(selectedSelectables: Selectable[], communicationManager: CommunicationManager): [JsonData, IdType[]] {
        const isFullySelected = communicationManager.isLinkFullySelected(this.linkId, selectedSelectables);
        if (isFullySelected) {
            const linkData = communicationManager.getLocalJson()?.links?.find(link => link.id === this.linkId);
            if (linkData) {
                const linkDataNewId = collectIdsInLinkData(linkData); 
                return [
                {
                    version: 1,
                    simulation_configuration: "",
                    initialization_python_script_path: "",
                    toolkit_configuration_path: "",
                    blocks: [],
                    links: [linkData],
                    subsystems: []
                }, linkDataNewId];
            }
        }
        return [
        {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: []
        }, []];
    }

    moveTo(x: number, y: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        log.debug(() => `Source node with id: ${this.getId()} moving to ${x}, ${y}`);

        const selectedSelectableIds: IdType[] = selectables.filter(selectable => selectable.isSelected()).map(selectable => selectable.getId());
        communicationManager.moveSourceNode(this.linkId, x, y, selectedSelectableIds);
    }

    moveDelta(deltaX: number, deltaY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let position = this.getPosition(communicationManager);
        if (position) {
            const newX = position.x + deltaX;
            const newY = position.y + deltaY;
            this.moveTo(newX, newY, communicationManager, selectables);
        }
    }

    getPosition(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        let linkData = communicationManager.getLocalJson()?.links?.find(link => link.id === this.linkId);
        if (linkData) {
            return { x: linkData.sourceX, y: linkData.sourceY };
        }
        return undefined;
    }

    moveClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    moveCounterClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }
}

export class TargetNode extends LinkNode implements Movable {
    segmentId: IdType;
    private setArrowDirection(direction: string): void {
        const poly = this.nodeElement as SVGPolygonElement;
        if (!poly || poly.tagName !== 'polygon') {
            log.warn("Not a polygon, can't set arrow");
            return;
        }
        log.debug(() => `Setting arrow direction to: ${direction} on arrow polygon: ${poly}`);
        switch (direction) {
            case 'up':
                poly.setAttribute("points", "0,1 4,13 -4,13");
                break;
            case 'down':
                poly.setAttribute("points", "0,-1 4,-13 -4,-13");
                break;
            case 'left':
                poly.setAttribute("points", "1,0 13,4 13,-4");
                break;
            case 'right':
                poly.setAttribute("points", "-1,0 -13,4 -13,-4");
                break;
            default:
                log.warn(`Unknown direction: ${direction}. Using default right-pointing arrow.`);
                poly.setAttribute("points", "-1,0 -13,4 -13,-4");
                break;
        }
    }

    public getId(): IdType {
        return this.segmentId + "TargetNode";    
    }
    constructor(linkId: IdType, segmentId: IdType, 
        getNeighboringSegmentsToNode: (nodeId: IdType) => { before: LinkSegment; after: LinkSegment; } | undefined,
        onDelete: ((communicationManager: CommunicationManager) => void) | undefined = undefined) {
        super(linkId, segmentId + "TargetNode", getNeighboringSegmentsToNode, onDelete);
        this.segmentId = segmentId;
        this.nodeElement.classList.add('target-node');
    }

    public copy(selectedSelectables: Selectable[], communicationManager: CommunicationManager): [JsonData, IdType[]] {
        return [
        {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: []
        }, []];
    }

    protected createNodeElement(): SVGElement {
        // console.log("Creating a target node element with arrow");
        const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        return poly;
    }

    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {
        // Find the segment node that corresponds to this target
        log.debug(() => `Updating target node ${this.getId()} from JSON`);
        const segmentNode = communicationManager.findSegmentNodeById(this.linkId, this.segmentId);
        log.debug(() => `Found segment node: ${JSON.stringify(segmentNode)}`);
        if (!segmentNode) {return;}

        const position = this.getPosition(communicationManager);
        if (!position) {return;}
        // Place target node at its position
        this.getElement().setAttribute(
            "transform",
            `translate(${position.x}, ${position.y})`
        );
        const target = json.links?.find(link => link.id === this.linkId)?.targetNodes[this.segmentId];
        const port = target && communicationManager.getPortPosition(target.targetId, "input", target.port);
        this.nodeElement.classList.toggle('free', port?.x !== position.x || port?.y !== position.y);

        // Find parent (the segment leading into this target)
        let parent = communicationManager.findParentSegmentNode(this.linkId, segmentNode.id);

        while (parent && parent.orientation === segmentNode.orientation) {
            parent = communicationManager.findParentSegmentNode(this.linkId, parent.id);
        }

        // Without another segment before, it comes from the source
        const linkData = json.links?.find(link => link.id === this.linkId);
        if (!linkData) {return;}
        if (segmentNode.orientation === "Horizontal") {
            this.setArrowDirection(position.x < (parent?.xOrY ?? linkData.sourceX) ? "left" : "right");
        } else {
            this.setArrowDirection(position.y < (parent?.xOrY ?? linkData.sourceY) ? "up" : "down");
        }
    }

    moveTo(x: number, y: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        log.debug(() => `Target node with id: ${this.getId()} moving to ${x}, ${y}`);
        
        const selectedSelectableIds: IdType[] = selectables.filter(selectable => selectable.isSelected()).map(selectable => selectable.getId());
        communicationManager.moveTargetNode(this.linkId, this.segmentId, x, y, selectedSelectableIds);
    }

    moveDelta(deltaX: number, deltaY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let position = this.getPosition(communicationManager);
        if (position) {
            const newX = position.x + deltaX;
            const newY = position.y + deltaY;
            this.moveTo(newX, newY, communicationManager, selectables);
        }
    }

    getPosition(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        let linkData = communicationManager.getLocalJson()?.links?.find(link => link.id === this.linkId);
        if (linkData && linkData.targetNodes[this.segmentId]) {
            log.debug(() => `Getting position for target node ${this.id}: ${JSON.stringify(linkData.targetNodes[this.segmentId])}`);
            log.debug(() => `X: ${linkData.targetNodes[this.segmentId].x}, Y: ${linkData.targetNodes[this.segmentId].y}`);
            return { x: linkData.targetNodes[this.segmentId].x, y: linkData.targetNodes[this.segmentId].y };
        }
        return undefined;
    }

    moveClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    moveCounterClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }
}


export class LinkSegment extends Copiable implements Movable {
    id: IdType;
    orientation: "Horizontal" | "Vertical";
    xOrY: number;
    linkId: IdType;

    segmentElement: SVGGElement;
    public getId(): IdType {
        return this.id;    
    }

    private onDelete: (communicationManager: CommunicationManager) => void;

    public getElement(): HTMLElement | SVGElement {
        return this.segmentElement;
    }

    constructor (id: IdType, orientation: "Horizontal" | "Vertical",
                xOrY: number,
                linkId: IdType,
                onDelete: (communicationManager: CommunicationManager) => void, communicationManager: CommunicationManager) {
        super();
        this.onDelete = onDelete;
        this.id = id;
        this.orientation = orientation;
        this.xOrY = xOrY;
        this.linkId = linkId;
        
        // The mouse finds an invisible line, as the one that is drawn has gaps when it is selected
        this.segmentElement = document.createElementNS("http://www.w3.org/2000/svg", "g");
        this.segmentElement.classList.add('link-line');
        for (const name of ["link-line-drawn", "link-line-grab"]) {
            const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
            line.classList.add(name);
            this.segmentElement.appendChild(line);
        }

        if (this._isSelected) {
            this.segmentElement.classList.add('selected');
        }

        this.updatePoints(communicationManager);
    }

    private updatePoints(communicationManager: CommunicationManager): void {
        const limits = communicationManager.getLimitsOfSegment(this.linkId, this.id);
        if (limits) {
            const points = `${limits.before.x},${limits.before.y} ${limits.after.x},${limits.after.y}`;
            Array.from(this.segmentElement.children).forEach(line => line.setAttribute("points", points));
        }
    }

    public copy(selectedSelectables: Selectable[], communicationManager: CommunicationManager): [JsonData, IdType[]] {
        return [
        {
            version: 1,
            simulation_configuration: "",
            initialization_python_script_path: "",
            toolkit_configuration_path: "",
            blocks: [],
            links: [],
            subsystems: []
        }, []];
    }

    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {

        const segmentNode = communicationManager.findSegmentNodeById(this.linkId, this.id);
        if (!segmentNode) {return;}

        this.orientation = segmentNode.orientation;
        this.xOrY = segmentNode.xOrY;

        this.updatePoints(communicationManager);
    }

    public delete = (communicationManager: CommunicationManager): void => {
        this.onDelete(communicationManager);
    };

    moveTo(x: number, y: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {        
        const selectedSelectableIds: IdType[] = selectables.filter(selectable => selectable.isSelected()).map(selectable => selectable.getId());
        communicationManager.moveLinkSegment(this.linkId, this.id, x, y, selectedSelectableIds);
    }

    moveDelta(deltaX: number, deltaY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        let position = this.getPosition(communicationManager);
        if (position) {
            const newX = position.x + deltaX;
            const newY = position.y + deltaY;
            this.moveTo(newX, newY, communicationManager, selectables);
        }
    }

    moveClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    moveCounterClockwiseAround(centerX: number, centerY: number, communicationManager: CommunicationManager, selectables: Selectable[]): void {
        ;
    }

    getPosition(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        let limits = communicationManager.getLimitsOfSegment(this.linkId, this.id);
        if (limits) {
            return { x: (limits.before.x + limits.after.x) / 2, y: (limits.before.y + limits.after.y) / 2 };
        }
        return undefined;
    }

    getPositionForRotation(communicationManager: CommunicationManager): { x: number; y: number; } | undefined {
        return this.getPosition(communicationManager);
    }

    public selectCondition(): "Intersect" | "FullyWithing" {
        return "FullyWithing";
    }
}
