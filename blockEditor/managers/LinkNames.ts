import { IdType } from "../../shared/JsonTypes";
import { Link, LinkJson, LinkNamePosition } from "../../shared/Link";
import { EndGaps, TextPoint, getNamePoint, getNamePositions, getNearestNamePosition } from "../../shared/LinkNames";
import { CommunicationManager } from "../editorCore/CommunicationManager";
import { renderMathText } from "../visualElements/BlockTextRenderer";

const DRAG_THRESHOLD = 5;
// Approximate, as the labels of the ports are small texts
const PORT_LABEL_CHARACTER_WIDTH = 6;
const PORT_LABEL_MAX_WIDTH = 120;

interface Editor { linkId: IdType, input: HTMLInputElement, originalName: string, position: LinkNamePosition }

/** Draws the names of the links, that are edited with a double click and moved to other places next to their link */
export class LinkNames {
    /** It is not removed when the canvas is drawn again, as that would close the editor */
    public readonly layer = document.createElement("div");
    private elements = new Map<IdType, HTMLElement>();
    private links = new Map<IdType, LinkJson>();
    private editor?: Editor;

    constructor(
        private readonly communicationManager: CommunicationManager,
        private readonly toCanvas: (clientX: number, clientY: number) => { x: number, y: number },
        private readonly selectLink: (linkId: IdType, isAdded: boolean) => void
    ) {
        this.layer.classList.add("link-names");
    }

    /** With the links as they are shown, that can be previews of the ones in the diagram */
    public update(links: LinkJson[]): void {
        this.links = new Map(links.map(link => [link.id, link]));
        for (const [id, element] of this.elements) {
            if (!this.links.get(id)?.name) {
                element.remove();
                this.elements.delete(id);
            }
        }
        for (const link of links) {
            if (link.name) { this.draw(link, link.name); }
        }
        if (this.editor) {
            const link = this.links.get(this.editor.linkId);
            if (link) {
                this.place(this.editor.input, link, this.editor.position);
            } else {
                this.finishEdit(false);
            }
        }
    }

    public getLinkIdOf(node: Node): IdType | undefined {
        return [...this.elements].find(([, element]) => element.contains(node))?.[0];
    }

    /** A new name is written in the place that is nearest to this point of the screen */
    public edit(linkId: IdType, clientX: number, clientY: number): void {
        const linkJson = this.links.get(linkId);
        if (!linkJson || this.editor?.linkId === linkId) { return; }
        this.finishEdit(true);

        const link = new Link(linkJson);
        const originalName = linkJson.name ?? "";
        const position = originalName
            ? linkJson.namePosition ?? link.getDefaultNamePosition()
            : getNearestNamePosition(link, this.toCanvas(clientX, clientY), this.getEndGaps(linkJson));
        const input = document.createElement("input");
        input.type = "text";
        input.classList.add("link-name", "link-name-editor");
        input.value = originalName;
        input.setAttribute("aria-label", "Name of the link");
        const fit = () => { input.size = Math.max(6, input.value.length + 1); };
        fit();
        input.addEventListener("input", fit);
        // The mouse and the keys are for the text
        for (const type of ["mousedown", "click", "dblclick"]) {
            input.addEventListener(type, e => e.stopPropagation());
        }
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                this.finishEdit(e.key === "Enter");
            }
        });
        input.addEventListener("blur", () => this.finishEdit(true));

        this.editor = { linkId, input, originalName, position };
        this.elements.get(linkId)?.classList.add("editing");
        this.place(input, linkJson, position);
        this.layer.appendChild(input);
        input.focus({ preventScroll: true });
        input.select();
        // A click on the canvas does not take the focus
        document.addEventListener("mousedown", this.acceptEdit);
    }

    private acceptEdit = (): void => this.finishEdit(true);

    private finishEdit(isAccepted: boolean): void {
        if (!this.editor) { return; }
        const { linkId, input, originalName, position } = this.editor;
        // Before removing it, as that is also a blur
        this.editor = undefined;
        document.removeEventListener("mousedown", this.acceptEdit);
        input.remove();
        this.elements.get(linkId)?.classList.remove("editing");
        const name = input.value.trim();
        if (isAccepted && name !== originalName) {
            this.communicationManager.setLinkName(linkId, name, position);
        }
    }

    private draw(link: LinkJson, name: string): void {
        let element = this.elements.get(link.id);
        if (!element) {
            element = document.createElement("div");
            element.classList.add("link-name");
            element.addEventListener("mousedown", e => this.onMouseDown(e, link.id));
            this.elements.set(link.id, element);
            this.layer.appendChild(element);
        }
        if (element.dataset.name !== name) {
            element.dataset.name = name;
            renderMathText(element, name);
        }
        this.place(element, link, link.namePosition);
    }

    private place(element: HTMLElement, linkJson: LinkJson, position?: LinkNamePosition): void {
        const link = new Link(linkJson);
        const gaps = this.getEndGaps(linkJson);
        const point = (position && getNamePoint(link, position, gaps)) ?? getNamePoint(link, link.getDefaultNamePosition(), gaps);
        if (point) { this.moveTo(element, point); }
    }

    private moveTo({ style }: HTMLElement, { x, y, alignX, alignY }: TextPoint): void {
        style.left = `calc(var(--canvas-origin-x, 50%) + ${x}px)`;
        style.top = `calc(var(--canvas-origin-y, 50%) + ${y}px)`;
        style.transform = `translate(${-100 * alignX}%, ${-100 * alignY}%)`;
    }

    /** To not write the name over the labels of the ports */
    private getEndGaps(link: LinkJson): EndGaps {
        const json = this.communicationManager.getLocalJson();
        const getGap = (elementId: IdType, type: "input" | "output", port: number): number => {
            const information = json?.blocks?.find(({ id }) => id === elementId)?.blockRenderInformation
                ?? json?.subsystems?.find(({ id }) => id === elementId)?.subsystemRenderInformation;
            const label = information?.[`${type}_port_labels`]?.[port] ?? "";
            return Math.min(PORT_LABEL_MAX_WIDTH, label.length * PORT_LABEL_CHARACTER_WIDTH);
        };
        return {
            source: getGap(link.sourceId, "output", link.sourcePort),
            targets: Object.fromEntries(Object.entries(link.targetNodes).map(([id, { targetId, port }]) => [id, getGap(targetId, "input", port)]))
        };
    }

    private onMouseDown(e: MouseEvent, linkId: IdType): void {
        if (e.button !== 0) { return; }
        e.stopPropagation();
        e.preventDefault(); // To not select the text
        this.finishEdit(true);
        this.selectLink(linkId, e.shiftKey);

        const linkJson = this.links.get(linkId);
        const element = this.elements.get(linkId);
        if (!linkJson || !element) { return; }
        const link = new Link(linkJson);
        const gaps = this.getEndGaps(linkJson);
        let chosen: LinkNamePosition | undefined;
        let marks: HTMLElement[] = [];

        const onMouseMove = (moveEvent: MouseEvent): void => {
            if (marks.length === 0) {
                if (Math.hypot(moveEvent.clientX - e.clientX, moveEvent.clientY - e.clientY) < DRAG_THRESHOLD) { return; }
                marks = getNamePositions(link).map(position => this.createMark(link, position, gaps));
                this.layer.append(...marks);
            }
            chosen = getNearestNamePosition(link, this.toCanvas(moveEvent.clientX, moveEvent.clientY), gaps);
            this.place(element, linkJson, chosen);
        };
        const stop = (): void => {
            marks.forEach(mark => mark.remove());
            document.removeEventListener("mousemove", onMouseMove);
            document.removeEventListener("mouseup", onMouseUp);
            document.removeEventListener("keydown", onKeyDown, true);
        };
        const onMouseUp = (): void => {
            stop();
            if (chosen) {
                this.communicationManager.setLinkName(linkId, linkJson.name ?? "", chosen);
            } else if (e.detail >= 2 && !e.shiftKey) {
                this.edit(linkId, e.clientX, e.clientY);
            }
        };
        const onKeyDown = (keyEvent: KeyboardEvent): void => {
            if (keyEvent.key === "Escape") {
                keyEvent.stopPropagation();
                stop();
                this.place(element, linkJson, linkJson.namePosition);
            }
        };
        document.addEventListener("mousemove", onMouseMove);
        document.addEventListener("mouseup", onMouseUp);
        document.addEventListener("keydown", onKeyDown, true);
    }

    private createMark(link: Link, position: LinkNamePosition, gaps: EndGaps): HTMLElement {
        const mark = document.createElement("div");
        mark.classList.add("link-name-place");
        const point = getNamePoint(link, position, gaps);
        if (point) { this.moveTo(mark, point); }
        return mark;
    }
}
