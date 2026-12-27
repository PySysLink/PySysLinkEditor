import { GridBackground } from "./GridBackground";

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

    private readonly gridBackground: GridBackground | undefined;
    private readonly scrollSpacer = document.createElement('div');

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

        this.scrollSpacer.className = 'scroll-spacer';
        this.eventTarget?.appendChild(this.scrollSpacer);
        this.applyZoom();

        this.gridBackground = this.eventTarget
            ? new GridBackground(this.eventTarget)
            : undefined;

        this.viewportResizeObserver = undefined;
        if (this.eventTarget && typeof ResizeObserver !== "undefined") {
            this.viewportResizeObserver = new ResizeObserver(() => {
                if (this.canvasElement) {
                    this.moveViewportTo(this.getWorldPositionAtViewport(0, 0));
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
        this.gridBackground?.dispose();
        this.scrollSpacer.remove();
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

        // Forget previously explored areas, so that the scrollable region shrinks back.
        this.canvasNavigationBounds = {
            minX: centerX,
            minY: centerY,
            maxX: centerX,
            maxY: centerY
        };
        this.includeContentBoundsInNavigation();
        this.setZoomAnchored(
            targetZoom,
            { x: centerX, y: centerY },
            viewport.clientWidth / 2,
            viewport.clientHeight / 2
        );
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
                this.eventTarget.clientWidth / realZoom + margin * 2
            );
            const height = Math.max(
                bounds ? bounds.maxY - bounds.minY + margin * 2 : 0,
                this.eventTarget.clientHeight / realZoom + margin * 2
            );
            this.canvasNavigationBounds = {
                minX: centerX - width / 2,
                minY: centerY - height / 2,
                maxX: centerX + width / 2,
                maxY: centerY + height / 2
            };
            this.updateCanvasDimensions({
                x: centerX - this.eventTarget.clientWidth / (2 * realZoom),
                y: centerY - this.eventTarget.clientHeight / (2 * realZoom)
            });
            return;
        }

        this.includeContentBoundsInNavigation();
        this.moveViewportTo(this.getWorldPositionAtViewport(0, 0));
    }

    public set(level: number): void {
        this.setZoomAnchored(level, this.getWorldPositionAtViewport(0, 0), 0, 0);
    }

    /** Changes the zoom, leaving `world` at the given position of the viewport. */
    private setZoomAnchored(
        level: number,
        world: { x: number; y: number },
        viewportX: number,
        viewportY: number
    ): void {
        this.zoomLevel = Math.min(
            this.maxZoom,
            Math.max(this.minZoom, level)
        );

        if (!this.canvasElement) {
            this.applyZoom();
            return;
        }

        const realZoom = this.getRealZoom();
        this.moveViewportTo({
            x: world.x - viewportX / realZoom,
            y: world.y - viewportY / realZoom
        });
    }

    /** Grows the canvas as needed before scrolling, so the scroll is never clamped. */
    private moveViewportTo(viewportOrigin: { x: number; y: number }): void {
        this.includeViewportInNavigation(viewportOrigin);
        this.updateCanvasDimensions(viewportOrigin);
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

        // Chromium may not update the scrollable size when only the transform changes,
        // which would clamp the scroll. The spacer has the scaled size as its real size.
        this.scrollSpacer.style.width =
            `${this.canvasWidth * this.getRealZoom()}px`;
        this.scrollSpacer.style.height =
            `${this.canvasHeight * this.getRealZoom()}px`;
    }

    private updateCanvasDimensions(
        viewportOrigin: { x: number; y: number }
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

        // Browsers do not keep fractional scroll offsets. Shift the canvas by less than
        // a pixel so the offsets are integers and the view does not drift.
        const scrollLeft = Math.round(
            (viewportOrigin.x - this.canvasMinX + canvas.clientLeft) * realZoom
        );
        const scrollTop = Math.round(
            (viewportOrigin.y - this.canvasMinY + canvas.clientTop) * realZoom
        );
        this.canvasMinX = viewportOrigin.x + canvas.clientLeft - scrollLeft / realZoom;
        this.canvasMinY = viewportOrigin.y + canvas.clientTop - scrollTop / realZoom;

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

        viewport.scrollLeft = scrollLeft;
        viewport.scrollTop = scrollTop;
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

    /** Moves the view by a distance in screen pixels, growing the canvas if needed. */
    public panBy(deltaX: number, deltaY: number): void {
        const viewport = this.eventTarget;
        if (!this.canvasElement || !viewport) {
            return;
        }

        const realZoom = this.getRealZoom();
        const current = this.getWorldPositionAtViewport(0, 0);
        const origin = {
            x: current.x - deltaX / realZoom,
            y: current.y - deltaY / realZoom
        };
        const right = origin.x + viewport.clientWidth / realZoom;
        const bottom = origin.y + viewport.clientHeight / realZoom;

        // Back at the content: forget previously explored areas.
        const content = this.canvasBounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
        const margin = this.canvasBoundsMargin;
        if (
            right >= content.minX - margin &&
            origin.x <= content.maxX + margin &&
            bottom >= content.minY - margin &&
            origin.y <= content.maxY + margin
        ) {
            this.canvasNavigationBounds = {
                minX: content.minX - margin,
                minY: content.minY - margin,
                maxX: content.maxX + margin,
                maxY: content.maxY + margin
            };
        }

        this.moveViewportTo(origin);
    }

    private handleViewportScroll = (): void => {
        this.updateGridBackground();
    };

    private updateGridBackground(): void {
        if (this.canvasElement) {
            this.gridBackground?.draw(
                this.getWorldPositionAtViewport(0, 0),
                this.getRealZoom()
            );
        }
    }

    private handleAreaZoomMouseDown = (e: MouseEvent): void => {
        if (!this.areaZoomActive || e.button !== 0 || !this.eventTarget) {
            return;
        }

        e.preventDefault();
        e.stopImmediatePropagation();
        this.finishAreaZoomDrag(); // Remove any rectangle whose mouseup was missed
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
        if ((e.buttons & 1) === 0) {
            // The button was released where we could not see it, e.g. outside the webview
            this.finishAreaZoomDrag();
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
        const centerX = area.left + area.width / 2;
        const centerY = area.top + area.height / 2;
        const worldCenter = this.getWorldPositionAtViewport(centerX, centerY);

        this.setZoomAnchored(
            this.zoomLevel * scaleToFit,
            worldCenter,
            viewport.clientWidth / 2,
            viewport.clientHeight / 2
        );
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

        this.setZoomAnchored(nextLevel, worldAnchor, focusX, focusY);
    }
}
