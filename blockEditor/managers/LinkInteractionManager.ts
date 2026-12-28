import { BlockInteractionManager } from './BlockInteractionManager';
import { LinkVisual } from '../visualElements/LinkVisual';
import { LinkNode, LinkSegment, SourceNode, TargetNode } from '../visualElements/LinkHelpers';
import { BlockVisual } from '../visualElements/BlockVisual';
import { IdType, JsonData } from '../../shared/JsonTypes'; 
import { LinkJson, Link } from '../../shared/Link';
import { CommunicationManager } from '../editorCore/CommunicationManager';
import { SelectableManager } from '../editorCore/SelectableManager';
import { CanvasElement } from '../interfaces/CanvasElement';
import { RotationDirection } from '../interfaces/Rotatable';
import { ElementManager } from '../interfaces/ElementManager';
import { SubsystemInteractionManager } from './SubsystemInteractionManager';
import { getCanvasOrigin } from '../../shared/util';
import { getLogger } from '../../shared/Log';

const log = getLogger('links');

export class LinkInteractionManager extends ElementManager {
    public links: LinkVisual[] = [];
    public linksSvg?: SVGSVGElement;
    
    private getZoomLevelReal: () => number;

    private canvas: HTMLElement;
    private readonly canvasResizeObserver: ResizeObserver;
    private communicationManager: CommunicationManager;

    private blockInteractionManager: BlockInteractionManager;
    private subsystemInteractionManager: SubsystemInteractionManager;
    private selectableManager: SelectableManager;

    constructor (communicationManager: CommunicationManager, canvas: HTMLElement, blockInteractionManager: BlockInteractionManager,
        subsystemInteractionManager: SubsystemInteractionManager, selectableManager: SelectableManager, getZoomLevelReal: () => number
    ) {
        super();
        this.communicationManager = communicationManager;
        this.subsystemInteractionManager = subsystemInteractionManager;
        this.selectableManager = selectableManager;
        this.canvas = canvas;
        this.blockInteractionManager = blockInteractionManager;
        this.getZoomLevelReal = getZoomLevelReal;
        this.canvasResizeObserver = new ResizeObserver(this.updateLinksSvgViewport);
        this.canvasResizeObserver.observe(this.canvas);
        this.canvas.addEventListener("canvasboundschange", this.updateLinksSvgViewport);
        this.blockInteractionManager.registerOnMouseDownOnPortCallback(this.onMouseDownOnPort);
        this.subsystemInteractionManager.registerOnMouseDownOnPortCallback(this.onMouseDownOnPort);
    }

    public getAllLinkSegments(): LinkSegment[] {
        const seenIds = new Set<string>();
        const result: LinkSegment[] = [];

        this.links.forEach(link => {
            link.segments.forEach(segment => {
                if (!seenIds.has(segment.getId())) {
                    seenIds.add(segment.getId());
                    result.push(segment);
                }
                else {
                    log.debug(() => `Duplicate segment found: ${segment.getId()}`);
                }
            });
        });

        return result;
    }

    public getAllLinkNodes(): LinkNode[] {
        const seenIds = new Set<string>();
        const result: LinkNode[] = [];

        this.links.forEach(link => {
            link.junctionNodes.forEach(node => {
                if (!seenIds.has(node.getId())) {
                    seenIds.add(node.getId());
                    result.push(node);
                }
                else {
                    log.debug(() => `Duplicate node found: ${node.getId()}`);
                }
                
            });
            if (!seenIds.has(link.sourceNode.getId())) {
                seenIds.add(link.sourceNode.getId());
                result.push(link.sourceNode);
            }
            else {
                log.debug(() => `Duplicate source node found: ${link.sourceNode.getId()}`);
            }
            link.targetNodes.forEach(targetNode => {
                if (!seenIds.has(targetNode.getId())) {
                    seenIds.add(targetNode.getId());
                    result.push(targetNode);
                }
                else {
                    log.debug(() => `Duplicate target node found: ${targetNode.getId()}`);
                }
            });
        });
        return result;
    }

    public createLinkVisual(linkData: LinkJson): LinkVisual {
        log.debug(() => `Creating link visual for link: ${linkData.id}`);
        if (this.links.find(link => link.id === linkData.id)) {
            log.debug(() => `Link visual with id ${linkData.id} already exists, skipping creation.`);
            return this.links.find(link => link.id === linkData.id)!;
        }
        let newLink = new LinkVisual(
            new Link(linkData),
            this.deleteLinkFromSegment,
            this.communicationManager
        );

        this.links.push(newLink);

        if (this.linksSvg) {
            newLink.addToSvg(this.linksSvg);
        }

        return newLink;
    }

    // To be called when the mouse starts to drag the end of a new link or branch, as a click does not give it any length
    private deleteIfNotDragged(linkId: IdType, segmentId: IdType): void {
        const getEnds = () => {
            const link = this.communicationManager.getLocalJson()?.links?.find(l => l.id === linkId);
            const target = link?.targetNodes[segmentId];
            return target && JSON.stringify([link.sourceX, link.sourceY, target.x, target.y]);
        };
        const start = getEnds();
        document.addEventListener('mouseup', () => {
            if (start && getEnds() === start) {
                this.communicationManager.deleteLinkFromSegment(linkId, segmentId);
            }
        }, { once: true });
    }

    private onMouseDownOnPort = (elementId: IdType, e: any, portType: "input" | "output", portIndex: number): void => {
        if (e.button !== 0) {
            return;
        }

        let isLinkOnNode = false;
        log.debug(`[link log] Checking if block already have connection`);

        if (portType === "input") {
            this.communicationManager.getLocalJson()?.links?.forEach(link => {
                for (const segmentId in link.targetNodes) {
                    if (link.targetNodes[segmentId].targetId === elementId && link.targetNodes[segmentId].port === portIndex) {
                        log.debug(() => `Connected link found ${link.id}`);
                        isLinkOnNode = true;
                    }
                }
            });
        } else {
            this.communicationManager.getLocalJson()?.links?.forEach(link => {
                if (link.sourceId === elementId && link.sourcePort === portIndex) {
                    log.debug(() => `Connected link found ${link.id}`);
                    isLinkOnNode = true;
                }
            });
        }
        
        if (!isLinkOnNode) {
            log.debug(`Mouse down on non connected port, creating link`);

            e.stopPropagation();


            let newLinkData = this.communicationManager.createNewLinkFromPort(elementId, portType, portIndex);
            if (newLinkData) {
                log.debug(() => `Creating new link visual due to click on port id: ${newLinkData.id}`);
                let newLink = this.createLinkVisual(newLinkData);
                newLink.sourceNode.addOnDeleteCallback(() => newLink?.delete(this.communicationManager, newLinkData.segmentNode.id));
                newLink.targetNodes.forEach(targetNode => targetNode.addOnDeleteCallback(() => newLink?.delete(this.communicationManager, newLinkData.segmentNode.id)));

                this.deleteIfNotDragged(newLinkData.id, newLinkData.segmentNode.id);
                if (portType === "input") {
                    this.selectableManager.addCallbackToSelectable(newLink.sourceNode);
                    newLink.sourceNode.unselect();
                    newLink.sourceNode.triggerOnMouseDown(e.clientX, e.clientY);
                } else {
                    newLink.targetNodes.forEach(targetNode => {
                        this.selectableManager.addCallbackToSelectable(targetNode);
                        targetNode.unselect();
                        targetNode.triggerOnMouseDown(e.clientX, e.clientY);
                    });
                }
            } else { return; }
        }            
    };

    public updateFromJson(json: JsonData): void {

        for (let i = this.links.length - 1; i >= 0; i--) {
            const link = this.links[i];
            const linkData = json.links?.find(l => l.id === link.id);
            if (!linkData) {
                this.deleteLink(link);
            }
        }

        this.linksSvg = document.querySelector('.links') as SVGSVGElement;
        if (!this.linksSvg) {
            this.linksSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            this.linksSvg.classList.add('links');
        }

        this.updateLinksSvgViewport();
        this.linksSvg.style.transform = this.canvas.style.transform; // Match the canvas transform (e.g., scale)

        json.links?.forEach(linkData => {
            var link = this.links.find(l => l.id === linkData.id);
            if (!link) {
                log.debug(() => `Creating new link visual due to not found id: ${linkData.id}`);
                this.createLinkVisual(linkData);
            }
        });

        this.links.forEach((link: LinkVisual) => {
            const linkData = json.links?.find(l => l.id === link.id);
            if (!linkData) {
                this.deleteLink(link);
            }
        });

        this.links.forEach(link => link.updateFromJson(json, this.communicationManager));
        // The previous elements, and the ones of the new links, have been replaced by the update
        this.linksSvg.replaceChildren();
        this.links.forEach(link => link.addToSvg(this.linksSvg));

        this.highlightNodesNearPorts();
    }

    private updateLinksSvgViewport = (): void => {
        if (!this.linksSvg) {
            return;
        }

        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        this.linksSvg.style.width = `${width}px`;
        this.linksSvg.style.height = `${height}px`;
        const worldMinX = Number.parseFloat(this.canvas.dataset.worldMinX ?? "");
        const worldMinY = Number.parseFloat(this.canvas.dataset.worldMinY ?? "");
        this.linksSvg.setAttribute(
            "viewBox",
            `${Number.isFinite(worldMinX) ? worldMinX : -width / 2} ${Number.isFinite(worldMinY) ? worldMinY : -height / 2} ${width} ${height}`
        );
    };

    public getLinksSvg(): SVGSVGElement {
        if (!this.linksSvg) {
            this.linksSvg = document.querySelector('.links') as SVGSVGElement;
            if (!this.linksSvg) {
                this.linksSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                this.linksSvg.classList.add('links');
            }
        }
        this.updateLinksSvgViewport();
        return this.linksSvg;
    }


    public getSelectedLinkSegments(): LinkSegment[] {
        var result: LinkSegment[] = [];
        this.links.forEach(link => {
            link.segments.forEach(segment => {
                if (segment.isSelected()) {
                    result.push(segment);
                }
            });
        });
        return result;
    }

    public getSelectedLinkNodes(): LinkNode[] {
        var result: LinkNode[] = [];
        this.links.forEach(link => {
            link.junctionNodes.forEach(node => {
                if (node.isSelected()) {
                    result.push(node);
                }
            });
            if (link.sourceNode.isSelected()) {result.push(link.sourceNode);}
            link.targetNodes.forEach(targetNode => {
                if (targetNode.isSelected()) {result.push(targetNode);}
            });
        });
        return result;
    }


    public getSelectedLinks(): LinkVisual[] {
        return this.links.filter(link => link.getParts().some(part => part.isSelected()));
    }

    public deleteLink = (link: LinkVisual): void => {
        log.debug(() => `Deleting link visual: ${link.id}`);
        if (this.linksSvg) {
            link.removeFromSvg(this.linksSvg);
        }
        const index = this.links.indexOf(link);
        if (index !== -1) {
            this.links.splice(index, 1);
        }
    };

    public deleteLinkFromSegment = (linkId: IdType, segmentId: IdType): void => {
        this.communicationManager.deleteLinkFromSegment(linkId, segmentId);
    };

    public highlightNodesNearPorts = (e: MouseEvent | undefined=undefined) : void => {
        this.communicationManager.getLocalJson()?.links?.forEach(link => {
            const visualLink = this.links.find(l => l.id === link.id);

            const port1 = this.detectPort(link.sourceX, link.sourceY);
            if (port1) {
                if (port1.portType === "output") {
                    if (link.sourceId === "undefined") {
                        visualLink?.sourceNode.highlight();
                    } else {
                        visualLink?.sourceNode.unhighlight();
                    }
                } else { visualLink?.sourceNode.unhighlight(); }
            } else {
                visualLink?.sourceNode.unhighlight();
            }

            for (const segmentId in link.targetNodes) {
                const targetInfo = link.targetNodes[segmentId];
                if (!targetInfo) {continue;}
                const portI = this.detectPort(targetInfo.x, targetInfo.y);
                if (portI) {
                    if (portI.portType === "input") {
                        if (targetInfo.targetId === "undefined") {
                            visualLink?.targetNodes.find(targetNode => targetNode.id === segmentId)?.highlight();
                        }
                    } else { 
                            visualLink?.targetNodes.find(targetNode => targetNode.id === segmentId)?.unhighlight();
                    }
                } else {
                    visualLink?.targetNodes.find(targetNode => targetNode.id === segmentId)?.unhighlight();
                }
            }
            
        });
    };

    
    private detectPort(x: number, y: number): { blockId: IdType; portType: "input" | "output"; portIndex: number } | undefined {
        let localJson = this.communicationManager.getLocalJson();
        if (!localJson) {
            return undefined;
        }
        if (!localJson.blocks) {
            return undefined;
        }
        for (const block of localJson.blocks) {
            for (let i = 0; i < block.inputPorts; i++) {
                const portPosition = this.communicationManager.getPortPosition(block.id, "input", i);
                if (portPosition) {
                    if (Math.abs(x - portPosition.x) < 10 && Math.abs(y - portPosition.y) < 10) {
                        return { blockId: block.id, portIndex: i, portType: "input" };
                    }
                }
            }
            for (let i = 0; i < block.outputPorts; i++) {
                const portPosition = this.communicationManager.getPortPosition(block.id, "output", i);
                if (portPosition) {
                    if (Math.abs(x - portPosition.x) < 10 && Math.abs(y - portPosition.y) < 10) {
                        return { blockId: block.id, portIndex: i, portType: "output" };
                    }
                }
            }
        }
        return undefined;
    }

    public updateElementCallbacks(): void {
        this.links.forEach(linkVisual => {
            linkVisual.segments.forEach(segment => {
                segment.addOnMouseDownListener("link_interaction_manager", this.onMouseDownInSegment);
            });
            linkVisual.junctionNodes.forEach(node => {
                node.addOnMouseDownListener("link_interaction_manager", this.onMouseDownInNode);
            });
        });
    }

    private onMouseDownInSegment = (canvasElement: CanvasElement, e: MouseEvent): void => {
        log.debug(`[link log]: Segment clicked`);
        if (e.button === 0 && (e.ctrlKey || e.metaKey)) { // Left click + Ctrl or Meta
            const segment = canvasElement as LinkSegment;

            const canvasRect = this.canvas.getBoundingClientRect();

            const zoom = this.getZoomLevelReal();
            const adjustedX = (e.clientX - canvasRect.left) / zoom - this.canvas.clientLeft - getCanvasOrigin(this.canvas, "x");
            const adjustedY = (e.clientY - canvasRect.top) / zoom - this.canvas.clientTop - getCanvasOrigin(this.canvas, "y");

            e.stopPropagation();
            let link = this.links.find(l => l.id === segment.linkId);

            let newSegmentIds = this.communicationManager.createNewChildLinkFromSegment(segment.linkId, segment.getId(), adjustedX, adjustedY);
            if (newSegmentIds) {
                log.debug(() => `Creating new link visual due to click on segment id: ${newSegmentIds}`);
                let newJson = this.communicationManager.getLocalJson();
                if (!newJson || !link) { return; }

                link.updateFromJson(newJson, this.communicationManager);

                log.debug(() => `Trying to trigger mouse down on segment id: ${newSegmentIds}`);
                let targetNode: TargetNode | undefined = undefined;
                for (const newSegmentId of newSegmentIds) {
                    targetNode = link.targetNodes.find(tn => tn.segmentId === newSegmentId);
                    if (targetNode) { break; }
                }
                if (!targetNode) {
                    log.debug(() => `Target node for new segment id ${newSegmentIds} not found.`);
                    return;
                }
                log.debug(() => `Found target node: ${targetNode}`);
                
                this.deleteIfNotDragged(link.id, targetNode.segmentId);
                this.selectableManager.addCallbackToSelectable(targetNode);
                targetNode.unselect();
                targetNode.triggerOnMouseDown(e.clientX, e.clientY);  
                
            } else { return; }
        }
    };

    private onMouseDownInNode = (canvasElement: CanvasElement, e: MouseEvent): void => {
        log.debug(`[link log]: Node clicked`);
        if (e.button === 0 && (e.ctrlKey || e.metaKey)) { // Left click + Ctrl or Meta
            const node = canvasElement as LinkNode;
            let link = this.links.find(l => l.id === node.getLinkId());
            let segments = node.getNeighboringSegmentsToNode(node.getId());
            if (!segments) { return; }

            e.stopPropagation();
                        
            let newSegmentIds = this.communicationManager.createNewChildLinkFromNode(node.getLinkId(), segments?.before.id, segments?.after.id);
            if (newSegmentIds) {
                log.debug(() => `Creating new link visual due to click on segment id: ${newSegmentIds}`);

                let newJson = this.communicationManager.getLocalJson();
                if (!newJson || !link) { return; }

                link.updateFromJson(newJson, this.communicationManager);

                log.debug(() => `Trying to trigger mouse down on segment id: ${newSegmentIds}`);
                let targetNode: TargetNode | undefined = undefined;
                for (const newSegmentId of newSegmentIds) {
                    targetNode = link.targetNodes.find(tn => tn.segmentId === newSegmentId);
                    if (targetNode) { break; }
                }
                if (!targetNode) {
                    log.debug(() => `Target node for new segment id ${newSegmentIds} not found.`);
                    return;
                }
                log.debug(() => `Found target node: ${targetNode}`);
                
                this.deleteIfNotDragged(link.id, targetNode.segmentId);
                this.selectableManager.addCallbackToSelectable(targetNode);
                targetNode.unselect();
                targetNode.triggerOnMouseDown(e.clientX, e.clientY);  
  
            } else { return; }
        }
    };

    public rotateSelectedLinks = (rotationDirection: RotationDirection, centralX: number, centralY: number, selectedSelectableIds: IdType[]): void => {
        const selectedLinks = this.getSelectedLinks();
        selectedLinks.forEach(link => {
            this.communicationManager.rotateLink(link.id, rotationDirection, centralX, centralY, selectedSelectableIds);
        });
    };
}