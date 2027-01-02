// Without the module vscode, so that it can be tested.
import * as path from 'path';

/** The path of a file to save it in a model, that is relative to its folder. It has / also in Windows, so that the model can be used in any system. */
export function getPathFromFolder(folder: string, filePath: string): string {
    return path.relative(folder, filePath).split(path.sep).join('/');
}

/** The absolute path of a file that is relative to the folder of another one. In Windows, VS Code has the letter of the drive in lower case. */
export function resolveFromFile(filePath: string, relativePath: string): string {
    return path.resolve(path.dirname(filePath), relativePath).replace(/^[A-Z]:/, drive => drive.toLowerCase());
}
