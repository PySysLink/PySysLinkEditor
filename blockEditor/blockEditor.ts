import { LinkVisual } from './visualElements/LinkVisual';
import { BlockVisual } from './visualElements/BlockVisual';
// import { ImageVisual } from './visualElements/ImageVisual';
import { LinkInteractionManager } from './managers/LinkInteractionManager';
// import { ImageInteractionManager } from './managers/ImageInteractionManager';
import { Selectable } from './interfaces/Selectable';
import { SelectableManager } from './editorCore/SelectableManager';
import { BlockPalette } from './editorCore/BlockPalette';
import { JsonData } from '../shared/JsonTypes';
import { CommunicationManager } from './editorCore/CommunicationManager';
import { Library } from '../shared/BlockPalette';
import '@vscode-elements/elements/dist/bundled.js';
import { BlockEditorApp } from './BlockEditorApp';
import { sendLogsToExtension } from '../shared/Log';

declare const acquireVsCodeApi: any;
const vscode = acquireVsCodeApi();

sendLogsToExtension(vscode);

(function () {
    
    const app = new BlockEditorApp(vscode);
    // app.start();

})();
    



    