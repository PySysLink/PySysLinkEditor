// Runs once before the snapshots: compiles the pages, and the part of the extension that works with them
import * as path from 'path';
import { build } from 'esbuild';
import buildPage, { BUILD, ROOT } from '../support/buildPage';

export default async function buildExtension(): Promise<void> {
    await Promise.all([
        buildPage(),
        build({
            entryPoints: [path.join(__dirname, 'extension.ts')], outfile: path.join(BUILD, 'extension.js'),
            bundle: true, platform: 'node', logLevel: 'error', alias: { vscode: path.join(ROOT, 'tests', 'support', 'vscodeStub.ts') },
        }),
    ]);
}
