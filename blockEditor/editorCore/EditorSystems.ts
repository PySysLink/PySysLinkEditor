import { BlockPalette } from "./BlockPalette";
import { PaletteDrag } from "./PaletteDrag";
import { BlockInteractionManager } from "../managers/BlockInteractionManager";
import { CommunicationManager } from "./CommunicationManager";
import { LinkInteractionManager } from "../managers/LinkInteractionManager";
import { SelectableManager } from "./SelectableManager";
import { EditorContext } from "./EditorContext";
import { ZoomController } from "./ZoomController";
import { ElementManager } from "../interfaces/ElementManager";
import { SubsystemInteractionManager } from "../managers/SubsystemInteractionManager";


export class EditorSystems {
    readonly context: EditorContext;

    readonly elementManagers: ElementManager[] = [ ];

    readonly communicationManager: CommunicationManager;
    // readonly elementEventBus: ElementEventBus;
    // readonly elementFactory: ElementFactory;

    readonly blockManager: BlockInteractionManager;
    readonly subsystemManager: SubsystemInteractionManager;
    readonly linkManager: LinkInteractionManager;
    // readonly noteManager: NoteInteractionManager;
    // readonly imageManager: ImageInteractionManager;
    readonly selectableManager: SelectableManager;
    readonly blockPalette: BlockPalette;

    private readonly vscode: any;

    constructor(
        context: EditorContext,
        private readonly zoomController: ZoomController,
        vscode: any
    ) {
        this.context = context;
        this.vscode = vscode;

        this.communicationManager =
            new CommunicationManager(vscode);

        // this.elementEventBus = new ElementEventBus();
        // this.elementFactory = new ElementFactory();

        this.blockManager =
            new BlockInteractionManager(this.communicationManager);

        this.elementManagers.push(this.blockManager);

        this.subsystemManager =
            new SubsystemInteractionManager(this.communicationManager);

        this.elementManagers.push(this.subsystemManager);
        
        this.selectableManager =
            new SelectableManager(
                this.communicationManager,
                this.context.canvas,
                this.zoomController.getRealZoom,
            );


        this.linkManager =
            new LinkInteractionManager(
                this.communicationManager,
                this.context.canvas,
                this.blockManager,
                this.subsystemManager,
                this.selectableManager,
                this.zoomController.getRealZoom
            );

        this.selectableManager.registerLinkInteractionManager(this.linkManager);

        this.elementManagers.push(this.linkManager);

        // Selectable manager update on json requires links to be updated
        this.elementManagers.push(this.selectableManager);

        
        // this.noteManager =
        //     new NoteInteractionManager(
        //         this.communicationManager,
        //         this.elementEventBus
        //     );

        // this.imageManager =
        //     new ImageInteractionManager(
        //         this.communicationManager,
        //         this.elementEventBus
        //     );

        this.blockPalette =
            new BlockPalette(this.communicationManager, new PaletteDrag(
                this.communicationManager,
                this.selectableManager,
                this.blockManager,
                this.subsystemManager,
                this.context.canvas,
                this.context.canvasContainer
            ).start);

        this.wire();
    }

    private wire(): void {
        this.communicationManager
            .registerLibrariesChangedCallback(
                this.blockPalette.updateLibraries
            );

        this.selectableManager.registerSelectableList(
            () => this.blockManager.blocks
        );

        this.selectableManager.registerSelectableList(
            () => this.subsystemManager.subsystems
        );

        this.selectableManager.registerSelectableList(
            () => this.linkManager.getAllLinkSegments()
        );

        this.selectableManager.registerSelectableList(
            () => this.linkManager.getAllLinkNodes()
        );

        this.blockManager.registerStartResize(this.selectableManager.startResize);
        this.subsystemManager.registerStartResize(this.selectableManager.startResize);


        // this.selectableManager.registerSelectableList(
        //     () => this.noteManager.getNotes()
        // );

        // this.selectableManager.registerSelectableList(
        //     () => this.imageManager.getImages()
        // );

        this.selectableManager.addRotationListener(
            this.linkManager.rotateSelectedLinks
        );

        this.selectableManager.addOnMouseMoveListener(
            this.linkManager.highlightNodesNearPorts
        );

        this.selectableManager.updateSelectablesCallbacks();

        this.linkManager.updateElementCallbacks();
    }
}