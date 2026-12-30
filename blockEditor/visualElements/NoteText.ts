import { renderBlockText } from "./BlockTextRenderer";

/**
 * The text of a note, that is edited in place. While it is edited, it is shown as it is written, without drawing the
 * equations. It is always horizontal, so the text of a vertical note has the width and the height exchanged.
 */
export class NoteText {
    private editor?: HTMLTextAreaElement;

    /** `onChange` gets the new text, and how many pixels are missing in the vertical of the screen to show it complete */
    constructor(
        private element: HTMLElement, private contentElement: HTMLElement, private onChange: (text: string, missingHeight: number) => void
    ) {
        contentElement.classList.add("block-content--note");
    }

    public updateOrientation(rotation: number): void {
        const width = this.element.offsetWidth || Number.parseFloat(this.element.style.width);
        const height = this.element.offsetHeight || Number.parseFloat(this.element.style.height);
        const isVertical = rotation % 180 !== 0;
        const [textWidth, textHeight] = isVertical ? [height, width] : [width, height];
        for (const { style } of [this.contentElement, ...(this.editor ? [this.editor] : [])]) {
            style.width = `${textWidth}px`;
            style.height = `${textHeight}px`;
            style.left = `${(width - textWidth) / 2}px`;
            style.top = `${(height - textHeight) / 2}px`;
            style.transform = `rotate(${-rotation}deg)`;
        }
    }

    public beginEdit(text: string, rotation: number): void {
        if (this.editor) { return; }
        const editor = document.createElement("textarea");
        this.editor = editor;
        editor.classList.add("note-editor");
        editor.value = text;
        // The mouse is for the text, and not to move the note
        for (const type of ["mousedown", "click", "dblclick"]) {
            editor.addEventListener(type, e => e.stopPropagation());
        }
        editor.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Escape") {
                e.preventDefault();
                this.finishEdit(text, false);
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.finishEdit(text, true);
            }
        });
        editor.addEventListener("blur", () => this.finishEdit(text, true));
        this.element.appendChild(editor);
        this.element.classList.add("editing-note");
        this.updateOrientation(rotation);
        editor.focus({ preventScroll: true });
        editor.select();
        // A click on the canvas does not take the focus
        document.addEventListener("mousedown", this.onOutsideMouseDown);
    }

    private onOutsideMouseDown = (): void => {
        this.editor?.blur();
    };

    private finishEdit(originalText: string, isAccepted: boolean): void {
        const editor = this.editor;
        if (!editor) { return; }
        // Before removing it, as that is also a blur
        this.editor = undefined;
        editor.remove();
        this.element.classList.remove("editing-note");
        document.removeEventListener("mousedown", this.onOutsideMouseDown);
        if (isAccepted && editor.value !== originalText) {
            // It is drawn now to measure it
            const textElement = document.createElement("div");
            textElement.classList.add("block-text");
            renderBlockText(textElement, editor.value);
            this.contentElement.replaceChildren(textElement);
            this.onChange(editor.value, Math.max(0, this.contentElement.scrollHeight - this.contentElement.clientHeight));
        }
    }
}
