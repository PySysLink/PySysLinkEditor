const MAJOR_SPACING = 100;
const DOT_SPACING = 10;
const SPARSE_DOT_SPACING = 20;
const SPARSE_DOT_MAX_ZOOM = 0.8;

/**
 * Draws the background grid on a <canvas> placed behind the scrolling viewport.
 *
 * Each line and dot is projected with the exact zoom used for the blocks, and only
 * its final position is rounded to a device pixel. This keeps the grid attached to
 * the world (rounding the spacing instead would accumulate an error on every
 * repetition) while still avoiding antialiased or vanishing lines.
 */
export class GridBackground {
    private readonly element = document.createElement("canvas");
    private readonly dotRow = document.createElement("canvas");
    private readonly themeObserver: MutationObserver;
    private lastView: { x: number; y: number; zoom: number } | undefined;

    constructor(private readonly viewport: HTMLElement) {
        this.element.className = "canvas-grid";
        viewport.before(this.element);

        // Canvas drawings do not follow CSS variables, so redraw on theme changes.
        this.themeObserver = new MutationObserver(() => {
            if (this.lastView) {
                this.draw(this.lastView, this.lastView.zoom);
            }
        });
        this.themeObserver.observe(document.body, { attributeFilter: ["class"] });
        this.themeObserver.observe(document.documentElement, { attributeFilter: ["style"] });
    }

    public dispose(): void {
        this.themeObserver.disconnect();
        this.element.remove();
    }

    /** @param origin World position shown at the top left corner of the viewport. */
    public draw(origin: { x: number; y: number }, zoom: number): void {
        this.lastView = { x: origin.x, y: origin.y, zoom };

        const pixelRatio = window.devicePixelRatio || 1;
        const width = Math.round(this.viewport.clientWidth * pixelRatio);
        const height = Math.round(this.viewport.clientHeight * pixelRatio);
        const context = this.element.getContext("2d");
        const dotContext = this.dotRow.getContext("2d");
        if (!context || !dotContext || width === 0 || height === 0) {
            return;
        }

        const markSize = Math.max(1, Math.round(pixelRatio));
        if (this.element.width !== width || this.element.height !== height) {
            this.element.width = width;
            this.element.height = height;
            this.element.style.width = `${width / pixelRatio}px`;
            this.element.style.height = `${height / pixelRatio}px`;
        }
        if (this.dotRow.width !== width || this.dotRow.height !== markSize) {
            this.dotRow.width = width;
            this.dotRow.height = markSize;
        }
        context.clearRect(0, 0, width, height);
        dotContext.clearRect(0, 0, width, markSize);

        const scale = zoom * pixelRatio;
        const styles = getComputedStyle(this.element);

        context.fillStyle = styles.getPropertyValue("--pysyslink-grid-line").trim();
        for (const x of this.getPositions(origin.x, width, MAJOR_SPACING, scale)) {
            context.fillRect(x, 0, markSize, height);
        }
        for (const y of this.getPositions(origin.y, height, MAJOR_SPACING, scale)) {
            context.fillRect(0, y, width, markSize);
        }

        // All rows of dots are equal: draw one and stamp it, instead of every dot.
        const dotSpacing = zoom <= SPARSE_DOT_MAX_ZOOM ? SPARSE_DOT_SPACING : DOT_SPACING;
        dotContext.fillStyle = styles.getPropertyValue("--pysyslink-grid-dot").trim();
        for (const x of this.getPositions(origin.x, width, dotSpacing, scale)) {
            dotContext.fillRect(x, 0, markSize, markSize);
        }
        for (const y of this.getPositions(origin.y, height, dotSpacing, scale)) {
            context.drawImage(this.dotRow, 0, y);
        }
    }

    /** Device pixel positions of the visible multiples of `spacing` along one axis. */
    private getPositions(
        origin: number,
        length: number,
        spacing: number,
        scale: number
    ): number[] {
        const positions: number[] = [];
        const first = Math.floor(origin / spacing);
        const last = Math.ceil((origin + length / scale) / spacing);
        for (let index = first; index <= last; index++) {
            positions.push(Math.round((index * spacing - origin) * scale));
        }
        return positions;
    }
}
