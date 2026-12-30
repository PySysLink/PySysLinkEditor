import { ConfigurationFile, RESERVED_NAMES } from "../../shared/ConfigurationFiles";
import { JsonData } from "../../shared/JsonTypes";
import { EditorSystems } from "./EditorSystems";
import { EditorContext } from "./EditorContext";
import { BlockPalette } from "./BlockPalette";
import { CommunicationManager } from "./CommunicationManager";
// import { ImageInteractionManager } from "../managers/ImageInteractionManager";
// import { LinkInteractionManager } from "../managers/LinkInteractionManager";
import { SelectableManager } from "./SelectableManager";
import { CanvasBounds, ZoomController } from "./ZoomController";
import { configureSidebarResizing } from "./SidebarResizing";
import { getCanvasOrigin } from "../../shared/util";
import { getLogger } from '../../shared/Log';

const log = getLogger('rendering');

function createIconButton(icon: string, label: string): HTMLElement {
    const button = document.createElement('vscode-button');
    button.setAttribute('icon', icon);
    button.setAttribute('icon-only', '');
    button.setAttribute('aria-label', label);
    button.title = label;
    return button;
}

/** A file that the model may not have, and what is shown when there is not any */
interface OptionalFile {
    file: ConfigurationFile;
    withoutFile: string;
}

export class EditorRenderer {

    private readonly context: EditorContext;
    private readonly systems: EditorSystems;
    private readonly zoomController: ZoomController;
    private hasFittedInitialView = false;
    private hasRenderedTopControls = false;
    private subsystemLabels: Record<string, string> = {};
    private renderedSubsystemIds: string[] = [];
    /** With the ids and the names of the shown buttons */
    private renderedNavigation = '';
    private hasRenderedBlockPalette = false;
    private hasConfiguredSidebarResizing = false;
    private submodelContext = '';
    private readonly btnGoToParent = document.createElement('vscode-button');
    private readonly fileSelectorInputs = new Map<string, HTMLElement & { value: string }>();
    /** Without shortening them */
    private readonly fileSelectorValues = new Map<string, string>();
    private readonly optionalFiles = new Map<string, OptionalFile & { btnClear: HTMLElement }>();
    private reservedFiles: ConfigurationFile[] = [];

    constructor(
        context: EditorContext,
        systems: EditorSystems,
        zoomController: ZoomController
    ) {
        this.context = context;
        this.systems = systems;
        this.zoomController = zoomController;
    }

    public render(jsonData: JsonData, subsystemIds: string[]): void {
        this.clearCanvas();

        this.renderTopControls(jsonData);
        this.renderSubsystemNavigation(subsystemIds);

        this.renderBlocks();
        this.renderSubsystems();
        this.zoomController.setCanvasBounds(
            this.getContentBounds(),
            this.context.canvas
        );
        this.renderLinks();
        // this.renderGenericElements();

        this.renderBlockPallete();

        if (!this.hasConfiguredSidebarResizing) {
            configureSidebarResizing();
            this.hasConfiguredSidebarResizing = true;
        }

        this.systems.selectableManager.updateSelectablesCallbacks();
        this.systems.linkManager.updateElementCallbacks();

        if (!this.hasFittedInitialView) {
            this.hasFittedInitialView = true;
            requestAnimationFrame(() => this.fitViewToContent());
        }

        // this.systems.breadcrumbView.render();
    }

    private clearCanvas(): void {
        const { layer } = this.systems.linkManager.names;
        Array.from(this.context.canvas.childNodes).filter(child => child !== layer).forEach(child => child.remove());
        if (!layer.isConnected) { this.context.canvas.appendChild(layer); }
    }

    private renderBlocks(): void {
        this.systems.blockManager.blocks.forEach(
            block => {
                log.debug('Rendering block:', block);
            }
        );
    
        this.systems.blockManager.blocks.forEach(
            block => {
                block.addElementToCanvas(this.context.canvas);
            }
        );
    }

    private renderSubsystems(): void {
        this.systems.subsystemManager.subsystems.forEach(
            subsystem => {
                subsystem.addElementToCanvas(this.context.canvas);
            }
        );
    }

    private renderLinks(): void {
        const svg = this.systems.linkManager.getLinksSvg();

        this.context.canvas.appendChild(svg);
    }

    private renderTopControls(jsonData: JsonData): void {
        if (this.hasRenderedTopControls) {
            if (this.context.isSubmodel) {
                return;
            }
            this.updateFileSelectorInput('simulation_options_file', jsonData.simulation_configuration);
            this.updateFileSelectorInput('initialization_script_file', jsonData.initialization_python_script_path);
            this.updateFileSelectorInput('toolkit_configuration_file', jsonData.toolkit_configuration_path);
            return;
        }

        this.context.topControls.innerHTML = '';

        const btnZoomArea = createIconButton('zoom-in', 'Zoom to area');
        const btnResetZoom = createIconButton('screen-full', 'Reset zoom');
        const btnToggleBlockPalette = createIconButton('layout-sidebar-right', 'Toggle block palette');
        const btnActivateGridSnapping: any = document.createElement('vscode-checkbox');
        btnActivateGridSnapping.setAttribute('aria-label', 'Grid Snapping');
        btnActivateGridSnapping.checked = this.systems.selectableManager.isGridSnappingActive();

        btnZoomArea.addEventListener('click', () => this.zoomController.toggleAreaZoom());
        btnResetZoom.addEventListener('click', () => this.fitViewToContent());
        btnActivateGridSnapping.addEventListener('change', () => {
            this.systems.selectableManager.toggleGridSnapping(btnActivateGridSnapping.checked);
        });

        this.context.canvasControls.replaceChildren(btnZoomArea, btnResetZoom);

        const fileSelectors = document.createElement('div');
        fileSelectors.className = 'toolbar-file-selectors';
        fileSelectors.append(...(this.context.isSubmodel ? this.createSubmodelControls() : [
            this.createFileSelector(
                'Simulation Options',
                'simulation_options_file',
                () => this.systems.communicationManager.openSimulationOptionsFileSelector(),
                jsonData.simulation_configuration,
                { file: 'simulation_configuration', withoutFile: 'Default options' }
            ),
            this.createFileSelector(
                'Initialization Script',
                'initialization_script_file',
                () => this.systems.communicationManager.openInitializationScriptFileSelector(), 
                jsonData.initialization_python_script_path,
                { file: 'initialization_python_script_path', withoutFile: 'None' }
            ),
            this.createFileSelector(
                'Toolkit Config',
                'toolkit_configuration_file',
                () => this.systems.communicationManager.openToolkitConfigurationFileSelector(),
                jsonData.toolkit_configuration_path,
                { file: 'toolkit_configuration_path', withoutFile: 'Default configuration' }
            )
        ]));

        const gridSnappingControl = document.createElement('div');
        gridSnappingControl.className = 'toolbar-grid-snapping';
        const gridSnappingLabel = document.createElement('span');
        gridSnappingLabel.textContent = 'Grid Snapping';
        gridSnappingLabel.addEventListener('click', () => {
            btnActivateGridSnapping.checked = !btnActivateGridSnapping.checked;
            btnActivateGridSnapping.dispatchEvent(new Event('change', { bubbles: true }));
        });
        gridSnappingControl.append(gridSnappingLabel, btnActivateGridSnapping);

        const paletteControl = document.createElement('div');
        paletteControl.className = 'toolbar-palette-control';
        paletteControl.appendChild(btnToggleBlockPalette);

        const updatePaletteControl = (): void => {
            const collapsed = this.context.sidebar.classList.contains('collapsed');
            this.context.sidebarResizer.hidden = collapsed;
            btnToggleBlockPalette.setAttribute('icon', collapsed ? 'layout-sidebar-right-off' : 'layout-sidebar-right');
            btnToggleBlockPalette.setAttribute('aria-expanded', String(!collapsed));
        };

        btnToggleBlockPalette.addEventListener('click', () => {
            const collapsed = !this.context.sidebar.classList.contains('collapsed');
            if (collapsed) {
                this.context.sidebar.dataset.expandedWidth = this.context.sidebar.style.width;
                this.context.sidebar.style.width = '0px';
                this.context.sidebar.classList.add('collapsed');
            } else {
                this.context.sidebar.classList.remove('collapsed');
                this.context.sidebar.style.width = this.context.sidebar.dataset.expandedWidth ?? '';
                delete this.context.sidebar.dataset.expandedWidth;
            }
            updatePaletteControl();
        });
        updatePaletteControl();

        this.context.topControls.replaceChildren(fileSelectors, gridSnappingControl, paletteControl);
        this.hasRenderedTopControls = true;
    }

    /** The ones with reserved names that are in the folder of the model. They can be received before the controls are drawn. */
    public setReservedFiles(files: ConfigurationFile[]): void {
        this.reservedFiles = files;
        for (const id of this.optionalFiles.keys()) {
            this.updateFileSelectorInput(id, this.fileSelectorValues.get(id) ?? '');
        }
    }

    /** Shows where the submodel is used. It can be received before the controls are drawn. */
    public setSubmodelContext(label: string, hasParent: boolean): void {
        this.btnGoToParent.hidden = !hasParent;
        this.submodelContext = label;
        if (this.fileSelectorInputs.has('submodel_context')) {
            this.updateFileSelectorInput('submodel_context', label);
        }
    }

    private createSubmodelControls(): HTMLElement[] {
        const { communicationManager } = this.systems;
        this.btnGoToParent.id = 'go-to-parent';
        this.btnGoToParent.textContent = '← Back';
        this.btnGoToParent.title = 'Go back to the system that uses this submodel';
        this.btnGoToParent.addEventListener('click', () => communicationManager.goToParent());

        const btnEditMask = document.createElement('vscode-button');
        btnEditMask.id = 'edit-mask';
        btnEditMask.textContent = 'Edit mask';
        btnEditMask.title = 'Parameters of the submodel, and its initialization script';
        btnEditMask.addEventListener('click', () => communicationManager.editMask());

        const context = this.createFileSelector(
            'Context', 'submodel_context', () => communicationManager.selectSubmodelContext(), this.submodelContext
        );
        context.title = 'Where the submodel is used. It gives the variables, the toolkit configuration and the results of the scopes ' +
            'while it is edited, and it is not saved in the file.';
        return [this.btnGoToParent, btnEditMask, context];
    }

    public fitViewToContent(): void {
        this.zoomController.fitToBounds(
            this.getContentBounds(),
            this.context.canvasContainer
        );
    }

    private getContentBounds(): CanvasBounds | undefined {
        const zoom = this.zoomController.getRealZoom();
        const canvasRect = this.context.canvas.getBoundingClientRect();
        const contentLeft = canvasRect.left + this.context.canvas.clientLeft * zoom;
        const contentTop = canvasRect.top + this.context.canvas.clientTop * zoom;
        const originX = getCanvasOrigin(this.context.canvas, "x");
        const originY = getCanvasOrigin(this.context.canvas, "y");
        const bounds: CanvasBounds = {
            minX: Number.POSITIVE_INFINITY,
            minY: Number.POSITIVE_INFINITY,
            maxX: Number.NEGATIVE_INFINITY,
            maxY: Number.NEGATIVE_INFINITY
        };

        const includeRect = (rect: DOMRect): void => {
            bounds.minX = Math.min(bounds.minX, (rect.left - contentLeft) / zoom - originX);
            bounds.minY = Math.min(bounds.minY, (rect.top - contentTop) / zoom - originY);
            bounds.maxX = Math.max(bounds.maxX, (rect.right - contentLeft) / zoom - originX);
            bounds.maxY = Math.max(bounds.maxY, (rect.bottom - contentTop) / zoom - originY);
        };

        const includeElement = (element: HTMLElement | SVGElement): void => {
            includeRect(element.getBoundingClientRect());
            element.querySelectorAll(".block-label").forEach(label => {
                includeRect(label.getBoundingClientRect());
            });
        };

        this.systems.blockManager.blocks.forEach(block => includeElement(block.getElement()));
        this.systems.subsystemManager.subsystems.forEach(subsystem => includeElement(subsystem.getElement()));

        return Number.isFinite(bounds.minX) ? bounds : undefined;
    }


    /** They can change without changing the diagram, that is the inside of the subsystem */
    public setSubsystemLabels(labels: Record<string, string>): void {
        this.subsystemLabels = labels;
        this.renderSubsystemNavigation(this.renderedSubsystemIds);
    }

    private renderSubsystemNavigation(subsystemIds: string[]): void {
        const navigation = JSON.stringify(subsystemIds.map(id => [id, this.subsystemLabels[id]]));
        if (navigation === this.renderedNavigation) {
            return;
        }
        this.renderedNavigation = navigation;
        this.renderedSubsystemIds = [...subsystemIds];
        this.context.subsystemNavigation.replaceChildren();

        log.debug("Rendering subsystem navigation for IDs:", subsystemIds);
        if (subsystemIds.length === 0) {
            return;
        }

        const container = document.createElement('div');
        container.style.display = 'flex';
        container.style.flexDirection = 'row';
        container.style.alignItems = 'center';
        container.style.gap = '6px';
        container.style.marginTop = '8px';
        container.style.width = '100%';

        // Top subsystem navigation button
        const btnGoToRoot = document.createElement('vscode-button');
        btnGoToRoot.textContent = 'Go to root subsystem';
        btnGoToRoot.style.width = '140px';
        btnGoToRoot.style.minWidth = '140px';
        btnGoToRoot.style.maxWidth = '140px';

        btnGoToRoot.addEventListener('click', () => {
            this.systems.communicationManager.goToRootSubsystem();
        });

        container.appendChild(btnGoToRoot);

        subsystemIds.forEach(subsystemId => {
            const button = document.createElement('vscode-button');

            // Several subsystems can have the same name, so the button goes to the id
            const label = document.createElement('span');
            label.classList.add('subsystem-navigation-label');
            label.textContent = this.subsystemLabels[subsystemId] || subsystemId;
            button.appendChild(label);
            button.title = label.textContent;
            button.style.minWidth = '140px';

            button.addEventListener('click', () => {
                this.systems.communicationManager.goToSubsystem(subsystemId);
            });

            container.appendChild(button);
        });
        
        log.debug("Appending subsystem navigation container to top controls");
        this.context.subsystemNavigation.appendChild(container);
    }

    private renderBlockPallete(): void {
        if (this.hasRenderedBlockPalette) {
            return;
        }
        this.systems.blockPalette.renderPalette(this.context.blockPaletteContent);
        this.hasRenderedBlockPalette = true;
    }


    private createFileSelector(
        labelText: string,
        id: string,
        onBrowse: () => void,
        textFieldValue: string = '',
        optionalFile?: OptionalFile
    ): HTMLElement {
        const container = document.createElement('div');
        container.className = 'file-selector';

        const label = document.createElement('span');
        label.className = 'file-selector-label';
        label.textContent = labelText;

        const input = document.createElement('vscode-textfield') as HTMLElement & { value: string };
        input.className = 'file-selector-input';
        input.id = id;
        input.setAttribute('placeholder', 'Select a file...');
        input.setAttribute('readonly', '');

        this.fileSelectorInputs.set(id, input);

        const browseBtn = createIconButton('folder-opened', `Browse ${labelText}`);
        browseBtn.className = 'file-selector-button';
        browseBtn.addEventListener('click', onBrowse);

        container.appendChild(label);
        container.appendChild(input);
        container.appendChild(browseBtn);

        if (optionalFile) {
            const btnClear = createIconButton('close', 'Stop using the selected file');
            btnClear.className = 'file-selector-button';
            btnClear.addEventListener('click', () => this.systems.communicationManager.clearConfigurationFile(optionalFile.file));
            this.optionalFiles.set(id, { ...optionalFile, btnClear });
            container.appendChild(btnClear);
        }
        this.updateFileSelectorInput(id, textFieldValue);

        return container;
    }

    private updateFileSelectorInput(id: string, textFieldValue: string): void {
        const input = this.fileSelectorInputs.get(id);
        if (!input) {
            throw new Error(`File selector input "${id}" has not been rendered.`);
        }

        this.fileSelectorValues.set(id, textFieldValue);
        const maxDisplayLength = 24;
        const displayValue = textFieldValue.length > maxDisplayLength
            ? `...${textFieldValue.slice(-(maxDisplayLength - 3))}`
            : textFieldValue;
        if (input.value !== displayValue) {
            input.value = displayValue;
        }
        let title = textFieldValue;
        const optionalFile = this.optionalFiles.get(id);
        if (optionalFile) {
            const { file, withoutFile, btnClear } = optionalFile;
            const reservedName = RESERVED_NAMES[file];
            const isReservedUsed = this.reservedFiles.includes(file);
            btnClear.hidden = textFieldValue === '';
            input.setAttribute('placeholder', isReservedUsed ? reservedName : withoutFile);
            title ||= isReservedUsed
                ? `${reservedName}, that is in the folder of the model. Select a file to use another one.`
                : `Select a file, or create ${reservedName} in the folder of the model.`;
        }
        if (input.title !== title) {
            input.title = title;
        }
    }

    // private renderGenericElements(): void {
    //     this.renderImages();
    // }

    // private renderImages(): void {
    //     this.imageInteractionManager
    //         .getImages()
    //         .forEach(image => {
    //             image.addElementToCanvas(
    //                 this.context.canvas
    //             );
    //         });
    // }
}
