export interface ZoomControllerOptions {
    defaultZoom?: number;
    zoomStep?: number;
    minZoom?: number;
    maxZoom?: number;
    canvasWidth?: number;
    canvasHeight?: number;
}

export interface CanvasBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export class ZoomController {
    private zoomLevel: number;

    private readonly zoomStep: number;
    private readonly minZoom: number;
    private readonly maxZoom: number;

    private readonly canvasWidth: number;
    private readonly canvasHeight: number;

    constructor(
        private readonly zoomContainer: HTMLElement,
        private readonly eventTarget?: HTMLElement,
        options: ZoomControllerOptions = {}
    ) {
        this.zoomLevel = options.defaultZoom ?? 2;

        this.zoomStep = options.zoomStep ?? 0.1;
        this.minZoom = options.minZoom ?? 1;
        this.maxZoom = options.maxZoom ?? 4;

        this.canvasWidth = options.canvasWidth ?? 16000;
        this.canvasHeight = options.canvasHeight ?? 8000;

        this.applyZoom();

        this.eventTarget?.addEventListener(
            'wheel',
            this.handleMouseWheelZoom
        );
    }

    public dispose(): void {
        this.eventTarget?.removeEventListener(
            'wheel',
            this.handleMouseWheelZoom
        );
    }

    public zoomIn(): void {
        this.set(this.zoomLevel + this.zoomStep);
    }

    public zoomOut(): void {
        this.set(this.zoomLevel - this.zoomStep);
    }

    public reset(): void {
        this.set(2);
    }

    public fitToBounds(
        bounds: CanvasBounds | undefined,
        canvas: HTMLElement,
        viewport: HTMLElement,
        margin = 20
    ): void {
        let centerX = 0;
        let centerY = 0;
        let targetZoom = 2;

        if (bounds) {
            const width = Math.max(0, bounds.maxX - bounds.minX);
            const height = Math.max(0, bounds.maxY - bounds.minY);
            const availableWidth = Math.max(1, viewport.clientWidth - margin * 2);
            const availableHeight = Math.max(1, viewport.clientHeight - margin * 2);
            const horizontalZoom = width > 0 ? availableWidth / width : Number.POSITIVE_INFINITY;
            const verticalZoom = height > 0 ? availableHeight / height : Number.POSITIVE_INFINITY;
            const fitZoom = Math.min(horizontalZoom, verticalZoom);

            if (Number.isFinite(fitZoom)) {
                targetZoom = fitZoom * 2;
            }

            centerX = (bounds.minX + bounds.maxX) / 2;
            centerY = (bounds.minY + bounds.maxY) / 2;
        }

        this.set(targetZoom);
        requestAnimationFrame(() => {
            const zoom = this.getRealZoom();
            const canvasOriginX = canvas.clientWidth / 2;
            const canvasOriginY = canvas.clientHeight / 2;
            const contentCenterX = (canvasOriginX + centerX + canvas.clientLeft) * zoom;
            const contentCenterY = (canvasOriginY + centerY + canvas.clientTop) * zoom;

            viewport.scrollLeft = contentCenterX - viewport.clientWidth / 2;
            viewport.scrollTop = contentCenterY - viewport.clientHeight / 2;
        });
    }

    public set(level: number): void {
        this.zoomLevel = Math.min(
            this.maxZoom,
            Math.max(this.minZoom, level)
        );

        this.applyZoom();
    }

    public getZoomLevel(): number {
        return this.zoomLevel;
    }

    public getRealZoom = (): number => {
        return this.zoomLevel / 2;
    };

    private applyZoom(): void {
        this.zoomContainer.style.transform =
            `scale(${this.zoomLevel})`;

        const realZoom = this.getRealZoom();
        const pixelCompensation = 1 / realZoom;
        this.zoomContainer.style.setProperty(
            "--canvas-grid-line-width",
            `${pixelCompensation}px`
        );
        this.zoomContainer.style.setProperty(
            "--canvas-grid-dot-radius",
            `${pixelCompensation}px`
        );
        this.zoomContainer.style.setProperty(
            "--canvas-grid-dot-edge",
            `${0.25 / realZoom}px`
        );
        this.zoomContainer.style.setProperty(
            "--canvas-grid-dot-spacing",
            realZoom <= 0.8 ? "20px" : "10px"
        );

        const scaledWidth = Math.min(
            (this.canvasWidth / 2) * this.zoomLevel,
            this.canvasWidth / 2
        );

        const scaledHeight = Math.min(
            (this.canvasHeight / 2) * this.zoomLevel,
            this.canvasHeight / 2
        );

        this.zoomContainer.style.width =
            `${scaledWidth}px`;

        this.zoomContainer.style.height =
            `${scaledHeight}px`;
    }

    private handleMouseWheelZoom = (
        e: WheelEvent
    ): void => {
        e.preventDefault();

        if (e.deltaY < 0) {
            this.zoomAt(this.zoomLevel + this.zoomStep, e.clientX, e.clientY);
        } else if (e.deltaY > 0) {
            this.zoomAt(this.zoomLevel - this.zoomStep, e.clientX, e.clientY);
        }
    };

    private zoomAt(level: number, clientX: number, clientY: number): void {
        const nextLevel = Math.min(this.maxZoom, Math.max(this.minZoom, level));
        if (nextLevel === this.zoomLevel) {
            return;
        }

        const viewport = this.eventTarget;
        if (!viewport) {
            this.set(nextLevel);
            return;
        }

        const rect = viewport.getBoundingClientRect();
        const focusX = clientX - rect.left - viewport.clientLeft;
        const focusY = clientY - rect.top - viewport.clientTop;
        const scaleRatio = nextLevel / this.zoomLevel;
        const nextScrollLeft = (viewport.scrollLeft + focusX) * scaleRatio - focusX;
        const nextScrollTop = (viewport.scrollTop + focusY) * scaleRatio - focusY;

        this.set(nextLevel);
        viewport.scrollLeft = nextScrollLeft;
        viewport.scrollTop = nextScrollTop;
    }
}