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

    private areaZoomActive = false;
    private areaZoomDragStart: { x: number; y: number } | undefined;
    private areaZoomSelection: HTMLElement | undefined;

    constructor(
        private readonly zoomContainer: HTMLElement,
        private readonly eventTarget?: HTMLElement,
        options: ZoomControllerOptions = {}
    ) {
        this.zoomLevel = options.defaultZoom ?? 2;

        this.zoomStep = options.zoomStep ?? 0.15;
        this.minZoom = options.minZoom ?? 0.8;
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
        this.cancelAreaZoom();
        this.eventTarget?.removeEventListener(
            'wheel',
            this.handleMouseWheelZoom
        );
    }

    public toggleAreaZoom(): void {
        if (!this.eventTarget) {
            return;
        }

        if (this.areaZoomActive) {
            this.cancelAreaZoom();
            return;
        }

        this.areaZoomActive = true;
        this.eventTarget.classList.add('zoom-area-mode');
        this.eventTarget.addEventListener(
            'mousedown',
            this.handleAreaZoomMouseDown,
            true
        );
        document.addEventListener(
            'keydown',
            this.handleAreaZoomKeyDown,
            true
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

    private handleAreaZoomMouseDown = (e: MouseEvent): void => {
        if (!this.areaZoomActive || e.button !== 0 || !this.eventTarget) {
            return;
        }

        e.preventDefault();
        e.stopImmediatePropagation();
        this.areaZoomDragStart = this.getAreaZoomPoint(e.clientX, e.clientY);

        const selection = document.createElement('div');
        selection.className = 'zoom-area-selection';
        document.body.appendChild(selection);
        this.areaZoomSelection = selection;
        this.eventTarget.classList.add('zoom-area-selecting');

        document.addEventListener('mousemove', this.handleAreaZoomMouseMove);
        document.addEventListener('mouseup', this.handleAreaZoomMouseUp);
    };

    private handleAreaZoomMouseMove = (e: MouseEvent): void => {
        if (!this.areaZoomDragStart) {
            return;
        }

        e.preventDefault();
        this.updateAreaZoomSelection(this.getAreaZoomPoint(e.clientX, e.clientY));
    };

    private handleAreaZoomMouseUp = (e: MouseEvent): void => {
        if (e.button !== 0 || !this.areaZoomDragStart || !this.eventTarget) {
            return;
        }

        e.preventDefault();
        const end = this.getAreaZoomPoint(e.clientX, e.clientY);
        const left = Math.min(this.areaZoomDragStart.x, end.x);
        const top = Math.min(this.areaZoomDragStart.y, end.y);
        const width = Math.abs(end.x - this.areaZoomDragStart.x);
        const height = Math.abs(end.y - this.areaZoomDragStart.y);

        this.finishAreaZoomDrag();
        if (width < 8 || height < 8) {
            return;
        }

        this.cancelAreaZoom();
        this.zoomToArea({ left, top, width, height });
    };

    private handleAreaZoomKeyDown = (e: KeyboardEvent): void => {
        if (!this.areaZoomActive || e.key !== 'Escape') {
            return;
        }

        e.preventDefault();
        e.stopImmediatePropagation();
        this.cancelAreaZoom();
    };

    private getAreaZoomPoint(clientX: number, clientY: number): { x: number; y: number } {
        const viewport = this.eventTarget!;
        const rect = viewport.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(viewport.clientWidth, clientX - rect.left - viewport.clientLeft)),
            y: Math.max(0, Math.min(viewport.clientHeight, clientY - rect.top - viewport.clientTop))
        };
    }

    private updateAreaZoomSelection(end: { x: number; y: number }): void {
        if (!this.eventTarget || !this.areaZoomSelection || !this.areaZoomDragStart) {
            return;
        }

        const viewportRect = this.eventTarget.getBoundingClientRect();
        const left = Math.min(this.areaZoomDragStart.x, end.x);
        const top = Math.min(this.areaZoomDragStart.y, end.y);
        this.areaZoomSelection.style.left =
            `${viewportRect.left + this.eventTarget.clientLeft + left}px`;
        this.areaZoomSelection.style.top =
            `${viewportRect.top + this.eventTarget.clientTop + top}px`;
        this.areaZoomSelection.style.width =
            `${Math.abs(end.x - this.areaZoomDragStart.x)}px`;
        this.areaZoomSelection.style.height =
            `${Math.abs(end.y - this.areaZoomDragStart.y)}px`;
    }

    private finishAreaZoomDrag(): void {
        document.removeEventListener('mousemove', this.handleAreaZoomMouseMove);
        document.removeEventListener('mouseup', this.handleAreaZoomMouseUp);
        this.areaZoomDragStart = undefined;
        this.areaZoomSelection?.remove();
        this.areaZoomSelection = undefined;
        this.eventTarget?.classList.remove('zoom-area-selecting');
    }

    private cancelAreaZoom(): void {
        this.finishAreaZoomDrag();
        if (!this.areaZoomActive) {
            return;
        }

        this.areaZoomActive = false;
        this.eventTarget?.classList.remove('zoom-area-mode');
        this.eventTarget?.removeEventListener(
            'mousedown',
            this.handleAreaZoomMouseDown,
            true
        );
        document.removeEventListener(
            'keydown',
            this.handleAreaZoomKeyDown,
            true
        );
    }

    private zoomToArea(area: { left: number; top: number; width: number; height: number }): void {
        const viewport = this.eventTarget;
        if (!viewport) {
            return;
        }

        const margin = 20;
        const scaleToFit = Math.min(
            Math.max(1, viewport.clientWidth - margin * 2) / area.width,
            Math.max(1, viewport.clientHeight - margin * 2) / area.height
        );
        const nextLevel = Math.min(
            this.maxZoom,
            Math.max(this.minZoom, this.zoomLevel * scaleToFit)
        );
        const centerX = area.left + area.width / 2;
        const centerY = area.top + area.height / 2;
        const nextScrollLeft = this.getScrollPositionAfterZoom(
            viewport.scrollLeft,
            centerX,
            viewport.clientWidth / 2,
            this.canvasWidth,
            nextLevel
        );
        const nextScrollTop = this.getScrollPositionAfterZoom(
            viewport.scrollTop,
            centerY,
            viewport.clientHeight / 2,
            this.canvasHeight,
            nextLevel
        );

        this.set(nextLevel);
        requestAnimationFrame(() => {
            viewport.scrollLeft = nextScrollLeft;
            viewport.scrollTop = nextScrollTop;
        });
    }

    private getScrollPositionAfterZoom(
        currentScroll: number,
        anchorOffset: number,
        targetOffset: number,
        canvasDimension: number,
        nextLevel: number
    ): number {
        const scaleRatio = nextLevel / this.zoomLevel;
        const currentCanvasCenter =
            canvasDimension * Math.min(this.zoomLevel, 1) * this.zoomLevel / 4;
        const nextCanvasCenter =
            canvasDimension * Math.min(nextLevel, 1) * nextLevel / 4;

        return nextCanvasCenter
            + (currentScroll + anchorOffset - currentCanvasCenter) * scaleRatio
            - targetOffset;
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
        const nextScrollLeft = this.getScrollPositionAfterZoom(
            viewport.scrollLeft,
            focusX,
            focusX,
            this.canvasWidth,
            nextLevel
        );
        const nextScrollTop = this.getScrollPositionAfterZoom(
            viewport.scrollTop,
            focusY,
            focusY,
            this.canvasHeight,
            nextLevel
        );

        this.set(nextLevel);
        viewport.scrollLeft = nextScrollLeft;
        viewport.scrollTop = nextScrollTop;
    }
}