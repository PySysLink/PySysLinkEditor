import { BlockPalette } from "./editorCore/BlockPalette";
import { BlockSearch } from "./editorCore/BlockSearch";
import { CanvasPanning } from "./editorCore/CanvasPanning";
import { ContextMenu } from "./editorCore/ContextMenu";
import { EditorContext } from "./editorCore/EditorContext";
import { EditorSystems } from "./editorCore/EditorSystems";
import { EditorRenderer } from "./editorCore/EditorRenderer";
// import { CommunicationManager } from "./CommunicationManager";
// import { ElementFactory } from "./managers/ElementFactory";
// import { ImageInteractionManager } from "./managers/ImageInteractionManager";
// import { LinkInteractionManager } from "./managers/LinkInteractionManager";
// import { NoteInteractionManager } from "./managers/NoteInteractionManager";
import { SelectableManager } from "./editorCore/SelectableManager";
import { ZoomController } from "./editorCore/ZoomController";
import { Library, Palette } from "../shared/BlockPalette";
import { JsonData } from "../shared/JsonTypes";
import { LinkVisual } from "./visualElements/LinkVisual";
import { getLogger } from '../shared/Log';

const log = getLogger('rendering');




export class BlockEditorApp {
    private readonly context: EditorContext;
    private readonly systems: EditorSystems;

    private readonly renderer: EditorRenderer;
    // private readonly synchronizer: EditorSynchronizer;
    // private readonly scheduler: UpdateScheduler;

    private readonly zoomController: ZoomController;
    private readonly canvasPanning: CanvasPanning;
    // private readonly router: WebviewMessageRouter;

    private readonly vscode: any;

    constructor(vscode: any) {

        this.vscode = vscode;

        this.context = new EditorContext();

        this.zoomController = new ZoomController(
            this.context.zoomContainer,
            this.context.canvasContainer,
            {
                canvasWidth: this.context.canvasWidth,
                canvasHeight: this.context.canvasHeight
            }
        );



        this.systems = new EditorSystems(
            this.context,
            this.zoomController,
            this.vscode
        );

        this.renderer = new EditorRenderer(this.context, this.systems, this.zoomController);
        // this.synchronizer = new EditorSynchronizer(this.systems);
        // this.scheduler = new UpdateScheduler();

        const { blockPalette, communicationManager, selectableManager } = this.systems;
        const blockSearch = new BlockSearch(blockPalette, selectableManager, this.context.canvas);
        new ContextMenu(communicationManager, selectableManager, blockSearch, () => this.renderer.fitViewToContent(), this.context.canvasContainer);

        this.canvasPanning = new CanvasPanning(
            this.context.canvasContainer,
            {
                onPan: (deltaX, deltaY) =>
                    this.zoomController.panBy(deltaX, deltaY)
            }
        );

        communicationManager.registerLocalJsonChangedCallback((json, subsystemIds) => this.updateWebView(json, subsystemIds));
        selectableManager.registerDrawNow(() => {
            const json = communicationManager.getLocalJson();
            if (json) {
                this.updateWebView(json, communicationManager.getSubsystemIds(), true);
            }
        });


        // Restore state if reloaded
        const state = vscode.getState();
        if (state?.text) {
            log.debug(() => `Restoring state: ${state.text}, Subsystem IDs: ${state.subsystemIds}`);
            this.systems.communicationManager.newJsonFromServer(JSON.parse(state.text), state.subsystemIds);
        }

        window.addEventListener('message', (e: MessageEvent) => {
        if (e.data.type === 'update') {
            this.systems.communicationManager.newJsonFromServer(e.data.json, e.data.subsystemIds);
        }else if (e.data.type === 'colorThemeKindChanged') {
            this.applyThemeClass(e.data.kind);
        } else if (e.data.type === 'submodelContext') {
            this.renderer.setSubmodelContext(e.data.label, e.data.hasParent);
        } else if (e.data.type === 'reservedFiles') {
            this.renderer.setReservedFiles(e.data.files);
        } else if (e.data.type === 'setBlockLibraries') {
            this.systems.communicationManager.setBlockLibraries(e.data.model as Library[], e.data.palette as Palette | null);
        }
    });

        this.systems.communicationManager.requestUpdatePalette();
    }

    private lastWebViewUpdateTime = Date.now();
    private minUpdateInterval = 10; 
    private timerRunning = false;

    public updateWebView = (json: JsonData, subsystemIds: string[], isImmediate = false) : void => {
        log.debug("Updating webview with JSON");

        const currentTime = Date.now();
        if (!isImmediate && currentTime - this.lastWebViewUpdateTime < this.minUpdateInterval) {
            if (!this.timerRunning) {
                this.timerRunning = true;
                setTimeout(() => {
                    const lastJson = this.systems.communicationManager.getLocalJson();
                    if (lastJson) {
                        this.updateWebView(lastJson, subsystemIds);
                    }
                    this.timerRunning = false;
                }, this.minUpdateInterval);
            }
            return; 
        }

        this.lastWebViewUpdateTime = currentTime;

        // The ports are shown as connected to the previewed links too
        const { elementManagers, linkManager } = this.systems;
        const shownJson = linkManager.previews.applyTo(json);
        elementManagers.forEach(manager => manager.updateFromJson(manager === linkManager ? json : shownJson));

        if (this.systems.communicationManager.isDragging) {
            return;
        }

        this.renderer.render(json, subsystemIds);
    };

    public applyThemeClass(kind: string) {
        if (kind === "light") {
            document.body.classList.add('pysyslink-light');
            document.body.classList.remove('pysyslink-dark');
            document.body.classList.remove('pysyslink-high-contrast');
        } else if (kind === "dark") {
            document.body.classList.remove('pysyslink-light');
            document.body.classList.add('pysyslink-dark');
            document.body.classList.remove('pysyslink-high-contrast');
        } else {
            document.body.classList.remove('pysyslink-light');
            document.body.classList.remove('pysyslink-dark');
            document.body.classList.add('pysyslink-high-contrast');
        }
        
    }

}