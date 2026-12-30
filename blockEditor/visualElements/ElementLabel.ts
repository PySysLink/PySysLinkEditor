/**
 * The name of a block or a subsystem. It is edited in place with a double click. It is always horizontal: under
 * the element, or at its left if this one is vertical, as its ports are above and below.
 */
export class ElementLabel {
    private input: HTMLInputElement;
    private originalValue = "";
    private isEditing = false;

    constructor(private element: HTMLElement, label: string, private onRename: (label: string) => void) {
        this.input = document.createElement('input');
        this.input.type = 'text';
        this.input.classList.add('block-label');
        this.input.value = label;
        this.input.readOnly = true;
        this.input.style.padding = '1px 4px';
        this.input.style.background = 'transparent';
        element.appendChild(this.input);

        this.input.addEventListener('mousedown', (e: MouseEvent) => {
            e.stopPropagation();
        });
        this.input.addEventListener('click', (e: MouseEvent) => {
            e.stopPropagation();
        });
        this.input.addEventListener('dblclick', (e: MouseEvent) => {
            if (e.button !== 0) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
            this.beginEdit();
        });
        this.input.addEventListener('keydown', (e: KeyboardEvent) => {
            if (!this.isEditing) {
                return;
            }
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                this.input.blur();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.input.value = this.originalValue;
                this.input.blur();
            }
        });
        this.input.addEventListener('blur', () => {
            this.finishEdit();
        });
    }

    public beginEdit(): void {
        if (this.isEditing) {
            return;
        }
        this.isEditing = true;
        this.originalValue = this.input.value;
        this.input.readOnly = false;
        document.addEventListener('mousedown', this.onOutsideMouseDown);
        this.input.focus();
        this.input.select();
    }

    /** What is being written is not replaced */
    public update(label: string, rotation: number): void {
        if (!this.isEditing) {
            this.input.value = label;
        }
        this.updateOrientation(rotation);
    }

    private onOutsideMouseDown = (e: MouseEvent): void => {
        if (e.target instanceof Node && !this.input.contains(e.target)) {
            this.input.blur();
        }
    };

    private finishEdit(): void {
        if (!this.isEditing) {
            return;
        }
        this.isEditing = false;
        document.removeEventListener('mousedown', this.onOutsideMouseDown);
        this.input.readOnly = true;
        if (this.input.value !== this.originalValue) {
            this.onRename(this.input.value);
        }
    }

    private updateOrientation(rotation: number): void {
        const normalizedRotation = ((rotation % 360) + 360) % 360;
        const width = this.element.offsetWidth || Number.parseFloat(this.element.style.width) || 120;
        const height = this.element.offsetHeight || Number.parseFloat(this.element.style.height) || 60;
        const isVertical = normalizedRotation === 90 || normalizedRotation === 270;
        const labelWidth = isVertical ? height : width;
        const labelHeight = this.input.offsetHeight || 16;
        const margin = 10;
        const sideOffset = margin + labelWidth / 2 + labelHeight / 2;

        this.input.style.width = `${labelWidth}px`;
        this.input.style.maxWidth = `${labelWidth}px`;
        this.input.style.left = `${(width - labelWidth) / 2}px`;
        this.input.style.textAlign = isVertical ? "right" : "center";
        this.input.style.top = normalizedRotation === 180
            ? "-20px"
            : normalizedRotation === 270
                ? `-${sideOffset}px`
                : "auto";
        this.input.style.bottom = normalizedRotation === 0
            ? "-20px"
            : normalizedRotation === 90
                ? `-${sideOffset}px`
                : "auto";
        this.input.style.transform = `rotate(${-rotation}deg)`;
        this.input.style.transformOrigin = "center center";
    }
}
