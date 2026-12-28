export class EditorContext {
    readonly canvas: HTMLElement;
    readonly zoomContainer: HTMLElement;
    readonly topControls: HTMLElement;
    readonly subsystemNavigation: HTMLElement;
    readonly canvasControls: HTMLElement;
    readonly canvasContainer: HTMLElement;
    readonly sidebar: HTMLElement;
    readonly sidebarResizer: HTMLElement;
    readonly blockPaletteContent: HTMLElement;
    

    /** If the document is a submodel, that does not have the files of the simulation, but has a mask */
    readonly isSubmodel = document.body.dataset.documentKind === 'submodel';

    readonly canvasWidth = 16000;
    readonly canvasHeight = 8000;

    constructor() {
        this.canvas = document.querySelector('.canvas') as HTMLElement;
        this.zoomContainer = document.querySelector('.zoom-container') as HTMLElement;
        this.topControls = document.querySelector('.top-controls') as HTMLElement;
        this.subsystemNavigation = document.querySelector('.subsystem-navigation') as HTMLElement;
        this.canvasControls = document.querySelector('.canvas-controls') as HTMLElement;
        this.canvasContainer = document.querySelector('.canvas-container') as HTMLElement;
        this.sidebar = document.getElementById('block-palette-sidebar') as HTMLElement;
        this.sidebarResizer = document.querySelector('.sidebar-resizer') as HTMLElement;
        this.blockPaletteContent = document.getElementById('block-palette-content') as HTMLElement;
    }
};