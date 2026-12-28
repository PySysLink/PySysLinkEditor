// Runs once before the browser tests: compiles the page of the editor from the sources, without touching "out"
import * as path from 'path';
import { build } from 'esbuild';

export const ROOT = path.resolve(__dirname, '..', '..');
export const BUILD = path.join(ROOT, 'test-report', '.build');

export default async function buildPage(): Promise<void> {
    await Promise.all([
        build({
            entryPoints: [path.join(ROOT, 'blockEditor', 'blockEditor.ts')], outfile: path.join(BUILD, 'blockEditor.js'),
            bundle: true, sourcemap: 'inline', logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.blockEditor.json'),
        }),
        build({
            entryPoints: [path.join(ROOT, 'src', 'webview', 'HtmlBuilder.ts')], outfile: path.join(BUILD, 'HtmlBuilder.js'),
            bundle: true, platform: 'node', logLevel: 'error', alias: { vscode: path.join(ROOT, 'tests', 'support', 'vscodeStub.ts') },
        }),
    ]);
}
