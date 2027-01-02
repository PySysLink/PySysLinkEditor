// Search of the blocks that use a submodel. Without the module vscode, so that it can be tested.
import * as path from 'path';
import { IdType, JsonData } from '../../shared/JsonTypes';
import { SUBMODEL_PATH_PROPERTY, SubmodelContext, isSubmodelBlock } from '../../shared/Submodels';
import { resolveFromFile } from '../paths';

export interface SubmodelUse extends SubmodelContext {
    /** The names of the subsystems and submodels of blockIds */
    labels: string[];
    submodelPath: string;
}

/** The content of a file, or undefined if it can not be read */
export type ReadModel = (filePath: string) => Partial<JsonData> | undefined;

/** All the blocks of a model that are a submodel, also inside of its subsystems and of other submodels */
export function* findSubmodelBlocks(pslkPath: string, read: ReadModel): Generator<SubmodelUse> {
    function* search(system: Partial<JsonData> | undefined, files: string[], blockIds: IdType[], labels: string[]): Generator<SubmodelUse> {
        for (const subsystem of system?.subsystems ?? []) {
            yield* search(subsystem.jsonData, files, [...blockIds, subsystem.id], [...labels, subsystem.label]);
        }
        for (const block of system?.blocks ?? []) {
            const relativePath = isSubmodelBlock(block) ? block.properties?.[SUBMODEL_PATH_PROPERTY]?.value : undefined;
            // Only the toolkit can evaluate the expressions
            if (typeof relativePath !== 'string' || !relativePath || relativePath.includes('${')) {
                continue;
            }
            const submodelPath = resolveFromFile(files[files.length - 1], relativePath);
            const use = { pslkPath, blockIds: [...blockIds, block.id], labels: [...labels, block.label], submodelPath };
            yield use;
            if (!files.includes(submodelPath)) {
                yield* search(read(submodelPath), [...files, submodelPath], use.blockIds, use.labels);
            }
        }
    }
    yield* search(read(pslkPath), [pslkPath], [], []);
}

export function findSubmodelUses(pslkPaths: string[], submodelPath: string, read: ReadModel): SubmodelUse[] {
    return pslkPaths.flatMap(pslkPath => [...findSubmodelBlocks(pslkPath, read)].filter(use => use.submodelPath === submodelPath));
}

/** The block of a context, if it still exists and uses that submodel */
export function findUseOfContext(context: SubmodelContext, submodelPath: string, read: ReadModel): SubmodelUse | undefined {
    return findSubmodelUses([context.pslkPath], submodelPath, read)
        .find(use => use.blockIds.length === context.blockIds.length && use.blockIds.every((id, index) => id === context.blockIds[index]));
}

/** The file where the block of a context is, and its subsystem. It is undefined if they do not exist now. */
export function findSystemOfContext(
    { pslkPath, blockIds }: SubmodelContext, read: ReadModel
): { filePath: string, subsystemIds: IdType[], context: SubmodelContext | undefined } | undefined {
    let filePath = pslkPath;
    let system = read(filePath);
    let start = 0; // Of the subsystems of the file
    for (const [index, id] of blockIds.slice(0, -1).entries()) {
        const subsystem = system?.subsystems?.find(subsystem => subsystem.id === id);
        if (subsystem) {
            system = subsystem.jsonData;
            continue;
        }
        // The block is inside of another submodel
        const relativePath = system?.blocks?.find(block => block.id === id && isSubmodelBlock(block))?.properties?.[SUBMODEL_PATH_PROPERTY]?.value;
        if (typeof relativePath !== 'string' || !relativePath) {
            return undefined;
        }
        filePath = resolveFromFile(filePath, relativePath);
        system = read(filePath);
        start = index + 1;
    }
    return system && {
        filePath, subsystemIds: blockIds.slice(start, -1),
        context: start > 0 ? { pslkPath, blockIds: blockIds.slice(0, start) } : undefined,
    };
}

/** The closest ones to the folder of the submodel are first */
export function sortByProximity(pslkPaths: string[], submodelPath: string): string[] {
    const getDistance = (pslkPath: string) => path.relative(path.dirname(submodelPath), pslkPath).split(path.sep).length;
    return [...pslkPaths].sort((a, b) => getDistance(a) - getDistance(b) || a.localeCompare(b));
}

/** The labels can be short, as they are next to the name of the model */
export function describeContext(context: SubmodelContext, labels: string[]): string {
    return [path.basename(context.pslkPath, path.extname(context.pslkPath)), ...labels].join(' › ');
}
