import { IdType, JsonData } from "../../shared/JsonTypes";
import { Link, LinkJson, SegmentNode } from "../../shared/Link";
import { correctPortEntries, isLinkInvolved } from "../../shared/JsonManager";
import { createLinkBetween, FacingPorts, findFacingPorts, splitLink } from "../../shared/LinkSuggestions";
import { CommunicationManager } from "../editorCore/CommunicationManager";
import { LinkNode, LinkSegment } from "../visualElements/LinkHelpers";
import { LinkVisual } from "../visualElements/LinkVisual";

// Distance from the ports to the arrow that links them, so the ports can still be clicked
const CONNECT_ARROW_MARGIN = 16;

/** The links that are shown in place of others */
interface Replacements { replacedIds: Set<IdType>, links: LinkJson[] }

function createSvgElement(name: string, attributes: Record<string, string>): SVGElement {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
}

/**
 * Draws the links that the diagram does not have yet: the corrections of the edited ones, the ones that will replace the link
 * where a block is going to be inserted, and the arrows that link two ports when they are clicked.
 */
export class LinkPreviews {
    /** Links edited since they were selected. They are corrected when they are not selected anymore. */
    private editedLinkIds = new Set<IdType>();

    constructor(
        private readonly communicationManager: CommunicationManager,
        private readonly getSelectedIds: () => IdType[]
    ) {}

    /** To be called after an edition of the selected elements */
    public markSelectedAsEdited(): void {
        const json = this.communicationManager.getLocalJson();
        const selectedIds = this.getSelectedIds();
        json?.links?.filter(link => isLinkInvolved(link, selectedIds)).forEach(link => this.editedLinkIds.add(link.id));
    }

    /** Corrects the edited links that are not selected anymore */
    public applyCorrections(): void {
        const json = this.communicationManager.getLocalJson();
        if (!json || this.editedLinkIds.size === 0) { return; }
        const selectedIds = this.getSelectedIds();
        const finished = new Set([...this.editedLinkIds].filter(id => {
            const link = json.links?.find(candidate => candidate.id === id);
            return !link || !isLinkInvolved(link, selectedIds);
        }));
        finished.forEach(id => this.editedLinkIds.delete(id));
        this.communicationManager.setLocalJson({
            ...json,
            links: json.links?.map(link => finished.has(link.id) ? correctPortEntries(json, link) ?? link : link)
        });
    }

    /** The links that will replace others: corrected, or split by the block that is dragged over them */
    public getReplacements(json: JsonData): Replacements {
        const selectedIds = this.getSelectedIds();
        const isDragging = this.communicationManager.isDragging;
        const insertion = isDragging && selectedIds.length === 1 ? this.communicationManager.findInsertion(json, selectedIds[0]) : undefined;
        const parts = insertion && splitLink(json, selectedIds[0], insertion);
        const corrections = (json.links ?? [])
            .filter(link => this.editedLinkIds.has(link.id) || (isDragging && isLinkInvolved(link, selectedIds)))
            .filter(link => !parts || link.id !== insertion.linkId)
            .map(link => correctPortEntries(json, link))
            .filter(link => link !== undefined);
        return {
            replacedIds: new Set([...corrections.map(link => link.id), ...(parts ? [insertion.linkId] : [])]),
            links: [...corrections, ...(parts ?? [])]
        };
    }

    /** The diagram as it will be with the previewed links */
    public applyTo(json: JsonData): JsonData {
        const replacements = this.getReplacements(json);
        return replacements.links.length === 0 ? json : { ...json, links: this.getShownLinks(json, replacements) };
    }

    public getShownLinks(json: JsonData, { replacedIds, links }: Replacements): LinkJson[] {
        return [...(json.links ?? []).filter(link => !replacedIds.has(link.id)), ...links];
    }

    public createConnectArrows(json: JsonData): SVGElement[] {
        return findFacingPorts(json).map(ports => this.createConnectArrow(ports));
    }

    /** Draws the previews, and hides the links that they replace. These ones are still there, to continue editing them. */
    public createLinks({ replacedIds, links }: Replacements, visuals: LinkVisual[]): SVGElement[] {
        for (const visual of visuals) {
            const isReplaced = replacedIds.has(visual.id);
            const preview = links.find(link => link.id === visual.id);
            // The parts that are seen in another place can not be grabbed where they were
            const isMoved = (segment: LinkSegment): boolean => {
                const shown = preview && new Link(preview).findSegmentNodeById(segment.id);
                return isReplaced && (shown?.orientation !== segment.orientation || shown.xOrY !== segment.xOrY);
            };
            const hide = (part: LinkSegment | LinkNode, isHidden: boolean, isMovedPart: boolean) => {
                part.getElement().classList.toggle("replaced", isHidden);
                part.getElement().classList.toggle("moved", isMovedPart);
            };
            visual.segments.forEach(segment => hide(segment, isReplaced, isMoved(segment)));
            visual.targetNodes.forEach(node => hide(node, isReplaced, false));
            visual.junctionNodes.forEach(node => {
                const neighbors = node.getNeighboringSegmentsToNode(node.id);
                const isMovedNode = neighbors !== undefined && (isMoved(neighbors.before) || isMoved(neighbors.after));
                hide(node, isMovedNode, isMovedNode);
            });
        }
        return links.map(link => this.createLink(link, visuals));
    }

    /** With the classes of the normal links, so it looks as its final result. The changes go in `.link-preview`, in the CSS. */
    private createLink(linkJson: LinkJson, visuals: LinkVisual[]): SVGElement {
        const group = createSvgElement("g", { class: "link-preview" });
        const link = new Link(linkJson);
        const getState = (part?: LinkSegment | LinkNode): string =>
            ["selected", "highlighted"].filter(name => part?.getElement().classList.contains(name)).map(name => ` ${name}`).join("");
        const draw = (segment: SegmentNode): void => {
            const limits = link.getLimitsOfSegment(segment.id);
            if (limits) {
                const { before, after } = limits;
                group.appendChild(createSvgElement("polyline", {
                    class: "link-line" + getState(visuals.flatMap(visual => visual.segments).find(candidate => candidate.id === segment.id)),
                    points: `${before.x},${before.y} ${after.x},${after.y}`
                }));
                const target = link.targetNodes[segment.id];
                if (target) {
                    const port = this.communicationManager.getPortPosition(target.targetId, "input", target.port);
                    const isFree = port?.x !== target.x || port?.y !== target.y;
                    const angle = Math.atan2(after.y - before.y, after.x - before.x) * 180 / Math.PI;
                    group.appendChild(createSvgElement("polygon", {
                        class: "link-node target-node" + (isFree ? " free" : "")
                            + getState(visuals.flatMap(visual => visual.targetNodes).find(candidate => candidate.segmentId === segment.id)),
                        points: "-1,0 -13,4 -13,-4", transform: `translate(${after.x}, ${after.y}) rotate(${angle})`
                    }));
                }
            }
            segment.children.forEach(draw);
        };
        draw(link.segmentNode);
        return group;
    }

    private createConnectArrow(ports: FacingPorts): SVGElement {
        const { source, target, rotation } = ports;
        const length = Math.abs(target.x - source.x) + Math.abs(target.y - source.y) - 2 * CONNECT_ARROW_MARGIN;
        const arrow = createSvgElement("polygon", {
            class: "connect-arrow",
            points: `0,-3 ${length - 10},-3 ${length - 10},-8 ${length},0 ${length - 10},8 ${length - 10},3 0,3`,
            transform: `translate(${source.x}, ${source.y}) rotate(${rotation}) translate(${CONNECT_ARROW_MARGIN}, 0)`
        });
        const title = createSvgElement("title", {});
        title.textContent = "Link these ports";
        arrow.appendChild(title);
        arrow.addEventListener("mousedown", e => e.stopPropagation());
        arrow.addEventListener("click", () => this.communicationManager.addLink(createLinkBetween(ports)));
        return arrow;
    }
}
