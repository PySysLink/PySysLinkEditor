import { getCanvasOrigin } from "../../shared/util";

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

    private canvasWidth: number;
    private canvasHeight: number;
    private canvasMinX: number;
    private canvasMinY: number;
    private canvasElement: HTMLElement | undefined;
    private canvasBounds: CanvasBounds | undefined;
    private canvasNavigationBounds: CanvasBounds | undefined;
    private hasInitializedCanvasBounds = false;
    private canvasBoundsMargin = 80;
    private readonly viewportResizeObserver: ResizeObserver | undefined;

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
        this.canvasMinX = -this.canvasWidth / 2;
        this.canvasMinY = -this.canvasHeight / 2;

        this.applyZoom();

        this.viewportResizeObserver = undefined;
        if (this.eventTarget && typeof ResizeObserver !== "undefined") {
            this.viewportResizeObserver = new ResizeObserver(() => {
                if (this.canvasElement) {
                    const viewportOrigin = this.getWorldPositionAtViewport(0, 0);
                    this.includeViewportInNavigation(viewportOrigin);
                    this.updateCanvasDimensions(
                        viewportOrigin
                    );
                }
            });
            this.viewportResizeObserver.observe(this.eventTarget);
        }

        this.eventTarget?.addEventListener(
            'wheel',
            this.handleMouseWheelZoom
        );
        this.eventTarget?.addEventListener(
            'scroll',
            this.handleViewportScroll
        );
    }

    public dispose(): void {
        this.cancelAreaZoom();
        this.viewportResizeObserver?.disconnect();
        this.eventTarget?.removeEventListener(
            'wheel',
            this.handleMouseWheelZoom
        );
        this.eventTarget?.removeEventListener(
            'scroll',
            this.handleViewportScroll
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
            const canvasOriginX = getCanvasOrigin(canvas, "x");
            const canvasOriginY = getCanvasOrigin(canvas, "y");
            const contentCenterX = (canvasOriginX + centerX + canvas.clientLeft) * zoom;
            const contentCenterY = (canvasOriginY + centerY + canvas.clientTop) * zoom;

            viewport.scrollLeft = contentCenterX - viewport.clientWidth / 2;
            viewport.scrollTop = contentCenterY - viewport.clientHeight / 2;
        });
    }

    public setCanvasBounds(
        bounds: CanvasBounds | undefined,
        canvas: HTMLElement,
        margin = 80
    ): void {
        this.canvasElement = canvas;
        this.canvasBounds = bounds;
        this.canvasBoundsMargin = margin;
        if (!this.eventTarget) {
            return;
        }

        if (!this.hasInitializedCanvasBounds) {
            this.hasInitializedCanvasBounds = true;
            const centerX = bounds ? (bounds.minX + bounds.maxX) / 2 : 0;
            const centerY = bounds ? (bounds.minY + bounds.maxY) / 2 : 0;
            const realZoom = this.getRealZoom();
            const width = Math.max(
                bounds ? bounds.maxX - bounds.minX + margin * 2 : 0,
                this.eventTarget!.clientWidth / realZoom + margin * 2
            );
            const height = Math.max(
                bounds ? bounds.maxY - bounds.minY + margin * 2 : 0,
                this.eventTarget!.clientHeight / realZoom + margin * 2
            );
            this.canvasNavigationBounds = {
                minX: centerX - width / 2,
                minY: centerY - height / 2,
                maxX: centerX + width / 2,
                maxY: centerY + height / 2
            };
            this.updateCanvasDimensions();

            this.eventTarget!.scrollLeft =
                (centerX - this.eventTarget!.clientWidth / (2 * realZoom)
                    - this.canvasMinX + canvas.clientLeft) * realZoom;
            this.eventTarget!.scrollTop =
                (centerY - this.eventTarget!.clientHeight / (2 * realZoom)
                    - this.canvasMinY + canvas.clientTop) * realZoom;
            this.updateGridBackground();
            return;
        }

        this.includeContentBoundsInNavigation();
        const viewportOrigin = this.getWorldPositionAtViewport(0, 0);
        this.includeViewportInNavigation(viewportOrigin);
        this.updateCanvasDimensions(viewportOrigin);
    }

    public set(level: number): void {
        const viewportOrigin = this.canvasElement
            ? this.getWorldPositionAtViewport(0, 0)
            : undefined;
        this.zoomLevel = Math.min(
            this.maxZoom,
            Math.max(this.minZoom, level)
        );

        if (this.canvasElement) {
            if (viewportOrigin) {
                this.includeViewportInNavigation(viewportOrigin);
            }
            this.updateCanvasDimensions(viewportOrigin);
        } else {
            this.applyZoom();
        }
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

        this.zoomContainer.style.width =
            `${this.canvasWidth / 2}px`;

        this.zoomContainer.style.height =
            `${this.canvasHeight / 2}px`;
    }

    private updateCanvasDimensions(
        viewportOrigin?: { x: number; y: number }
    ): void {
        const canvas = this.canvasElement;
        const viewport = this.eventTarget;
        if (!canvas || !viewport) {
            return;
        }

        const realZoom = this.getRealZoom();
        const bounds = this.canvasNavigationBounds ?? {
            minX: -this.canvasBoundsMargin,
            minY: -this.canvasBoundsMargin,
            maxX: this.canvasBoundsMargin,
            maxY: this.canvasBoundsMargin
        };
        const centerX = (bounds.minX + bounds.maxX) / 2;
        const centerY = (bounds.minY + bounds.maxY) / 2;

        this.canvasWidth = Math.max(
            bounds.maxX - bounds.minX,
            viewport.clientWidth / realZoom,
            1
        );
        this.canvasHeight = Math.max(
            bounds.maxY - bounds.minY,
            viewport.clientHeight / realZoom,
            1
        );
        this.canvasMinX = centerX - this.canvasWidth / 2;
        this.canvasMinY = centerY - this.canvasHeight / 2;
        this.canvasNavigationBounds = {
            minX: this.canvasMinX,
            minY: this.canvasMinY,
            maxX: this.canvasMinX + this.canvasWidth,
            maxY: this.canvasMinY + this.canvasHeight
        };

        canvas.style.width = `${this.canvasWidth}px`;
        canvas.style.height = `${this.canvasHeight}px`;
        canvas.style.setProperty("--canvas-origin-x", `${-this.canvasMinX}px`);
        canvas.style.setProperty("--canvas-origin-y", `${-this.canvasMinY}px`);
        canvas.dataset.worldMinX = String(this.canvasMinX);
        canvas.dataset.worldMinY = String(this.canvasMinY);
        canvas.dispatchEvent(new Event("canvasboundschange"));

        this.applyZoom();

        if (viewportOrigin) {
            viewport.scrollLeft =
                (viewportOrigin.x - this.canvasMinX + canvas.clientLeft) * realZoom;
            viewport.scrollTop =
                (viewportOrigin.y - this.canvasMinY + canvas.clientTop) * realZoom;
        }
        this.updateGridBackground();
    }

    private getWorldPositionAtViewport(x: number, y: number): { x: number; y: number } {
        const viewport = this.eventTarget;
        if (!viewport) {
            return { x: 0, y: 0 };
        }

        const realZoom = this.getRealZoom();
        return {
            x: this.canvasMinX
                + (viewport.scrollLeft + x) / realZoom
                - (this.canvasElement?.clientLeft ?? 0),
            y: this.canvasMinY
                + (viewport.scrollTop + y) / realZoom
                - (this.canvasElement?.clientTop ?? 0)
        };
    }

    private getVisibleWorldBounds(): CanvasBounds {
        const viewport = this.eventTarget!;
        const topLeft = this.getWorldPositionAtViewport(0, 0);
        const bottomRight = this.getWorldPositionAtViewport(
            viewport.clientWidth,
            viewport.clientHeight
        );
        return {
            minX: topLeft.x,
            minY: topLeft.y,
            maxX: bottomRight.x,
            maxY: bottomRight.y
        };
    }

    private includeContentBoundsInNavigation(): void {
        if (!this.canvasNavigationBounds || !this.canvasBounds) {
            return;
        }

        const margin = this.canvasBoundsMargin;
        this.canvasNavigationBounds.minX = Math.min(
            this.canvasNavigationBounds.minX,
            this.canvasBounds.minX - margin
        );
        this.canvasNavigationBounds.minY = Math.min(
            this.canvasNavigationBounds.minY,
            this.canvasBounds.minY - margin
        );
        this.canvasNavigationBounds.maxX = Math.max(
            this.canvasNavigationBounds.maxX,
            this.canvasBounds.maxX + margin
        );
        this.canvasNavigationBounds.maxY = Math.max(
            this.canvasNavigationBounds.maxY,
            this.canvasBounds.maxY + margin
        );
    }

    private includeViewportInNavigation(viewportOrigin: { x: number; y: number }): void {
        const navigation = this.canvasNavigationBounds;
        const viewport = this.eventTarget;
        if (!navigation || !viewport) {
            return;
        }

        const realZoom = this.getRealZoom();
        const margin = this.canvasBoundsMargin;
        navigation.minX = Math.min(navigation.minX, viewportOrigin.x - margin);
        navigation.minY = Math.min(navigation.minY, viewportOrigin.y - margin);
        navigation.maxX = Math.max(
            navigation.maxX,
            viewportOrigin.x + viewport.clientWidth / realZoom + margin
        );
        navigation.maxY = Math.max(
            navigation.maxY,
            viewportOrigin.y + viewport.clientHeight / realZoom + margin
        );
    }

    public updateCanvasAfterPan(deltaX: number, deltaY: number): void {
        if (!this.canvasElement || !this.canvasNavigationBounds || !this.eventTarget) {
            return;
        }

        this.updateGridBackground();
        const visibleBounds = this.getVisibleWorldBounds();
        const visibleCenterX = (visibleBounds.minX + visibleBounds.maxX) / 2;
        const visibleCenterY = (visibleBounds.minY + visibleBounds.maxY) / 2;
        const visibleHalfWidth = (visibleBounds.maxX - visibleBounds.minX) / 2;
        const visibleHalfHeight = (visibleBounds.maxY - visibleBounds.minY) / 2;
        const resetBounds = this.canvasBounds ?? {
            minX: 0,
            minY: 0,
            maxX: 0,
            maxY: 0
        };
        const margin = this.canvasBoundsMargin;
        const nearContent =
            visibleCenterX >= resetBounds.minX - visibleHalfWidth - margin &&
            visibleCenterX <= resetBounds.maxX + visibleHalfWidth + margin &&
            visibleCenterY >= resetBounds.minY - visibleHalfHeight - margin &&
            visibleCenterY <= resetBounds.maxY + visibleHalfHeight + margin;

        if (nearContent) {
            this.canvasNavigationBounds = {
                minX: Math.min(resetBounds.minX, visibleBounds.minX) - margin,
                minY: Math.min(resetBounds.minY, visibleBounds.minY) - margin,
                maxX: Math.max(resetBounds.maxX, visibleBounds.maxX) + margin,
                maxY: Math.max(resetBounds.maxY, visibleBounds.maxY) + margin
            };
            this.updateCanvasDimensions(this.getWorldPositionAtViewport(0, 0));
            return;
        }

        const navigation = this.canvasNavigationBounds;
        const visibleWidth = visibleBounds.maxX - visibleBounds.minX;
        const visibleHeight = visibleBounds.maxY - visibleBounds.minY;
        let expanded = false;

        if (
            deltaX > 0 &&
            visibleBounds.minX <= navigation.minX + margin
        ) {
            navigation.minX -= visibleWidth;
            expanded = true;
        }
        if (
            deltaX < 0 &&
            visibleBounds.maxX >= navigation.maxX - margin
        ) {
            navigation.maxX += visibleWidth;
            expanded = true;
        }
        if (
            deltaY > 0 &&
            visibleBounds.minY <= navigation.minY + margin
        ) {
            navigation.minY -= visibleHeight;
            expanded = true;
        }
        if (
            deltaY < 0 &&
            visibleBounds.maxY >= navigation.maxY - margin
        ) {
            navigation.maxY += visibleHeight;
            expanded = true;
        }

        if (expanded) {
            this.updateCanvasDimensions(this.getWorldPositionAtViewport(0, 0));
        }
    };

    private handleViewportScroll = (): void => {
        this.updateGridBackground();
    };

    private updateGridBackground(): void {
        const viewport = this.eventTarget;
        if (!viewport || !this.canvasElement) {
            return;
        }

        const realZoom = this.getRealZoom();
        const pixelRatio = window.devicePixelRatio || 1;
        const snapSpacing = (worldSpacing: number): number =>
            Math.max(
                1 / pixelRatio,
                Math.round(worldSpacing * realZoom * pixelRatio) / pixelRatio
            );
        const dotWorldSpacing = realZoom <= 0.8 ? 20 : 10;
        const dotSpacing = snapSpacing(dotWorldSpacing);
        const majorSpacing = dotSpacing * (100 / dotWorldSpacing);
        const worldOrigin = this.getWorldPositionAtViewport(0, 0);
        const snapPhase = (worldPosition: number): number => {
            const quantizedZoom = dotSpacing / dotWorldSpacing;
            const phase =
                ((-worldPosition * quantizedZoom % dotSpacing) + dotSpacing) % dotSpacing;
            const snappedPhase = Math.round(phase * pixelRatio) / pixelRatio;
            return snappedPhase >= dotSpacing ? 0 : snappedPhase;
        };
        const phaseX = snapPhase(worldOrigin.x);
        const phaseY = snapPhase(worldOrigin.y);

        viewport.style.setProperty("--canvas-grid-major-spacing", `${majorSpacing}px`);
        viewport.style.setProperty("--canvas-grid-dot-spacing", `${dotSpacing}px`);
        viewport.style.backgroundPosition = [
            `${phaseX}px 0`,
            `0 ${phaseY}px`,
            `${phaseX}px ${phaseY}px`
        ].join(", ");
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
        const worldCenter = this.getWorldPositionAtViewport(centerX, centerY);

        this.set(nextLevel);
        requestAnimationFrame(() => {
            const realZoom = this.getRealZoom();
            viewport.scrollLeft =
                (worldCenter.x - this.canvasMinX + (this.canvasElement?.clientLeft ?? 0))
                    * realZoom - viewport.clientWidth / 2;
            viewport.scrollTop =
                (worldCenter.y - this.canvasMinY + (this.canvasElement?.clientTop ?? 0))
                    * realZoom - viewport.clientHeight / 2;
        });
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
        const worldAnchor = this.getWorldPositionAtViewport(focusX, focusY);

        this.set(nextLevel);
        const realZoom = this.getRealZoom();
        viewport.scrollLeft =
            (worldAnchor.x - this.canvasMinX + (this.canvasElement?.clientLeft ?? 0))
                * realZoom - focusX;
        viewport.scrollTop =
            (worldAnchor.y - this.canvasMinY + (this.canvasElement?.clientTop ?? 0))
                * realZoom - focusY;
    }
}