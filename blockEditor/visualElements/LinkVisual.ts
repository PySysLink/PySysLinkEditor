import { IdType, JsonData } from "../../shared/JsonTypes";
import { CommunicationManager } from "../editorCore/CommunicationManager";
import { Link, SegmentNode } from "../../shared/Link";
import { SourceNode, TargetNode, LinkNode, LinkSegment } from "./LinkHelpers"; // reuse your existing classes, just adapt constructors
import { getLogger } from '../../shared/Log';

const log = getLogger('links');

export class LinkVisual {
    id: IdType;
    sourceNode: SourceNode;
    targetNodes: TargetNode[] = [];
    segments: LinkSegment[] = [];
    junctionNodes: LinkNode[] = [];

    private onDelete: (linkId: IdType, segmentId: IdType) => void;

    constructor(
        link: Link,
        onDelete: (linkId: IdType, segmentId: IdType) => void,
        communicationManager: CommunicationManager
    ) {
        this.id = link.id;
        this.sourceNode = new SourceNode(this.id, this.getNeighboringSegmentsToNode, () => this.delete(communicationManager, link.segmentNode.id));
        this.onDelete = onDelete;

        this.buildSegmentsFromTree(link.segmentNode, communicationManager);
    }

    private buildSegmentsFromTree(segmentNode: SegmentNode, communicationManager: CommunicationManager, parent?: SegmentNode) {
        if (parent) {
            // create a segment between parent and this node
            const seg = new LinkSegment(segmentNode.id, segmentNode.orientation, segmentNode.xOrY, this.id, 
                                    () => this.delete(communicationManager, segmentNode.id), communicationManager);
            this.segments.push(seg);

            const nodeId = `${parent.id}-${segmentNode.id}`;
            const node = new LinkNode(this.id, nodeId, this.getNeighboringSegmentsToNode, cm => this.delete(cm, parent.id));
            // A branch has a dot, to distinguish it from two links that cross
            node.getElement().classList.toggle('branch-node', parent.children.length > 1);
            this.junctionNodes.push(node);
        }
        else {
            // no parent, first segment, use source node as start
            const seg = new LinkSegment(segmentNode.id, segmentNode.orientation, segmentNode.xOrY, this.id, 
                                    () => this.delete(communicationManager, segmentNode.id), communicationManager);
            this.segments.push(seg);
        }

        if (segmentNode.children.length === 0) {
            // leaf node, create target node
            const targetNode = new TargetNode(this.id, segmentNode.id, this.getNeighboringSegmentsToNode, () => this.delete(communicationManager, segmentNode.id));
            this.targetNodes.push(targetNode);
        } else {
            // recurse for children
            segmentNode.children.forEach(child => {
                this.buildSegmentsFromTree(child, communicationManager, segmentNode);
            });
        }
    }

    public getNeighboringSegmentsToNode = (nodeId: IdType) : { before: LinkSegment; after: LinkSegment; } | undefined => {
        const [prevId, nextId] = nodeId.split("-");
        const before = this.segments.find(s => s.id === prevId);
        const after = this.segments.find(s => s.id === nextId);
        if (before && after) {
            return { before, after };
        }
        return undefined;
    };

    public addToSvg(svg?: SVGSVGElement): void {
        if (!svg) { return; }
        this.segments.forEach(seg => svg.appendChild(seg.getElement()));
        this.junctionNodes.forEach(node => svg.appendChild(node.getElement()));
        svg.appendChild(this.sourceNode.getElement());
        this.targetNodes.forEach(tn => {
            svg.appendChild(tn.getElement());
        });
    }

    public removeFromSvg(svg: SVGSVGElement): void {
        try {
            this.segments.forEach(seg => svg.removeChild(seg.getElement()));
            this.junctionNodes.forEach(node => svg.removeChild(node.getElement()));
            svg.removeChild(this.sourceNode.getElement());
            this.targetNodes.forEach(tn => {
                svg.removeChild(tn.getElement());
            });    
        } catch (e) {
            log.warn("Tried to remove link elements from SVG, but some error happened.", e);
        }
    }

    public updateFromJson(json: JsonData, communicationManager: CommunicationManager): void {
        const linkData = json.links?.find(l => l.id === this.id);
        if (!linkData) {return;}

        const link = new Link(linkData);

        // Save selected state
        const selectedSegmentIds = new Set(this.segments.filter(s => s.isSelected()).map(s => s.id));
        const selectedJunctionIds = new Set(this.junctionNodes.filter(n => n.isSelected()).map(n => n.id));
        const selectedTargetIds = new Set(this.targetNodes.filter(t => t.isSelected()).map(t => t.getId()));
        const sourceSelected = this.sourceNode.isSelected();

        // Reset everything
        this.segments = [];
        this.junctionNodes = [];
        this.targetNodes = [];

        // Rebuild from tree
        this.buildSegmentsFromTree(link.segmentNode, communicationManager);

        // Restore selection state
        this.segments.forEach(seg => {
            if (selectedSegmentIds.has(seg.id)) {seg.select();}
        });
        this.junctionNodes.forEach(jn => {
            if (selectedJunctionIds.has(jn.id)) {jn.select();}
        });
        this.targetNodes.forEach(tn => {
            if (selectedTargetIds.has(tn.getId())) {tn.select();}
        });
        if (sourceSelected) {this.sourceNode.select();}

        // Update positions
        this.sourceNode.updateFromJson(json, communicationManager);
        this.targetNodes.forEach(tn => tn.updateFromJson(json, communicationManager));
        this.segments.forEach(seg => seg.updateFromJson(json, communicationManager));
        this.junctionNodes.forEach(node => node.updateFromJson(json, communicationManager));
    }

    public delete = (communicationManager: CommunicationManager, segmentId: IdType): void => {
        communicationManager.deleteLinkFromSegment(this.id, segmentId);
        this.onDelete(this.id, segmentId);
    };

    public getParts(): (LinkSegment | LinkNode)[] {
        return [...this.segments, ...this.junctionNodes, this.sourceNode, ...this.targetNodes];
    }

    public selectNodesAndSegments(): void {
        log.debug(() => `Selecting all elements in link ${this.id}`);
        this.segments.forEach(segment => segment.select());
        this.junctionNodes.forEach(node => node.select());
        this.sourceNode.select();
        this.targetNodes.forEach(node => node.select());
    }
}
