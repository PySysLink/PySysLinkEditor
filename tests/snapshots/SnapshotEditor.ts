// The real editor in a browser: its page, the part that runs in the extension, and the Python server. Only VS Code is not real.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Locator, Page, expect, test as base } from '@playwright/test';
import { getPortPosition } from '../../shared/JsonManager';
import { BlockData, JsonData } from '../../shared/JsonTypes';
import { SegmentNode } from '../../shared/Link';
import { Editor } from '../support/Editor';
import { BUILD, ROOT } from '../support/buildPage';
import { Point } from '../support/geometry';
import { PYTHON, PythonServer } from './PythonServer';

const WORKSPACE = path.resolve(ROOT, '..');
export const EXAMPLES = process.env.PYSYSLINK_EXAMPLES ?? path.join(WORKSPACE, 'PySysLinkExamples');
export const IMAGES = process.env.PYSYSLINK_IMAGES ?? path.join(WORKSPACE, 'PySysLinkDocumentation', 'source', '_static', 'media');

const ORIGIN = 'https://snapshots.test';
/** The border around the elements that are captured, in pixels */
const MARGIN = 15;

/** The names of the blocks and links are random */
const byLabel = (json: JsonData, label: string): BlockData => {
    const block = [...json.blocks ?? [], ...(json.subsystems ?? []) as unknown as BlockData[]].find(item => item.label === label);
    if (!block) { throw new Error(`There is not a block ${label}`); }
    return block;
};

function keepBlocks(json: JsonData, labels: string[], exact: boolean): JsonData {
    const kept = new Set(labels.map(label => byLabel(json, label).id));
    for (let size = 0; !exact && size < kept.size;) {
        size = kept.size;
        for (const link of json.links ?? []) {
            const ids = [link.sourceId, ...Object.values(link.targetNodes).map(target => target.targetId)];
            if (ids.some(id => kept.has(id))) { ids.forEach(id => kept.add(id)); }
        }
    }
    const links = (json.links ?? []).filter(link => kept.has(link.sourceId)).map(link => {
        const targetNodes = Object.fromEntries(Object.entries(link.targetNodes).filter(([, target]) => kept.has(target.targetId)));
        const prune = (node: SegmentNode): SegmentNode | undefined => {
            const children = node.children.map(prune).filter(child => child !== undefined);
            return children.length > 0 || targetNodes[node.id] ? { ...node, children } : undefined;
        };
        return { ...link, targetNodes, segmentNode: prune(link.segmentNode)! };
    });
    return { ...json, blocks: json.blocks!.filter(block => kept.has(block.id)), links: links.filter(link => link.segmentNode) };
}

async function getThemeColors(): Promise<[string, string][]> {
    const file = path.join(ROOT, 'node_modules/@vscode-elements/webview-playground/dist/themes/light-v2.js');
    const { theme } = await import(`data:text/javascript;base64,${fs.readFileSync(file).toString('base64')}`);
    return theme;
}

/** Connects a page with one of the panels of the extension, as VS Code does */
async function connect(page: Page, panel: any): Promise<void> {
    const waiting: any[] = [];
    let isLoaded = false;
    const post = (message: any) => page.evaluate(sent => window.postMessage(sent, '*'), message).catch(() => {}); // The page can be closed
    panel.onPost = (message: any) => { if (isLoaded) { void post(message); } else { waiting.push(message); } };
    waiting.push(...panel.posted);

    await page.route(`${ORIGIN}/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/') { return route.fulfill({ contentType: 'text/html; charset=utf-8', body: panel.webview.html }); }
        if (pathname.endsWith('/blockPropertiesEditor.css')) {
            // The compilation for the tests has the style of the code editor in another file
            const files = [path.join(ROOT, pathname), path.join(BUILD, path.basename(pathname))];
            return route.fulfill({ contentType: 'text/css', body: files.map(file => fs.readFileSync(file, 'utf8')).join('\n') });
        }
        const file = pathname.startsWith('/out/') ? path.join(BUILD, path.basename(pathname)) : path.join(ROOT, decodeURIComponent(pathname));
        return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    });
    await page.exposeFunction('sendToExtension', (message: any) => { panel.receive(message); });
    await page.addInitScript(colors => {
        let state: any;
        const copy = (value: any) => JSON.parse(JSON.stringify(value));
        (window as any).testState = () => state;
        (window as any).acquireVsCodeApi = () => ({
            getState: () => state,
            setState: (value: any) => { state = copy(value); },
            postMessage: (message: any) => (window as any).sendToExtension(copy(message)),
        });
        document.addEventListener('DOMContentLoaded', () => {
            const style = document.documentElement.style;
            colors.forEach(([name, value]) => style.setProperty(name, value));
            style.setProperty('--vscode-font-family', '"Adwaita Sans", system-ui, sans-serif');
            document.body.classList.add('vscode-light');
            // As VS Code does in all its webviews
            document.body.style.fontFamily = 'var(--vscode-font-family)';
        });
    }, await getThemeColors());
    await page.goto(`${ORIGIN}/`);
    isLoaded = true;
    for (const message of waiting) { await post(message); }
}

export class SnapshotEditor extends Editor {
    private server!: PythonServer;
    private extension: any;
    private document: any;
    file = '';

    /**
     * Opens a copy of an example, so that the original one does not change. If there are some labels, only their blocks and
     * the ones connected to them are kept, or only their blocks if they are exact.
     */
    async openCopy(example: string, { model = 'model.pslk', labels = [] as string[], exact = false } = {}): Promise<void> {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pysyslink-snapshots-'));
        fs.cpSync(path.join(EXAMPLES, example), directory, { recursive: true });
        if (labels.length > 0) {
            const file = path.join(directory, model);
            fs.writeFileSync(file, JSON.stringify(keepBlocks(JSON.parse(fs.readFileSync(file, 'utf8')), labels, exact)));
        }
        await this.openFile(path.join(directory, model));
    }

    /** Opens an empty model in an empty folder */
    async openNew(): Promise<void> {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pysyslink-snapshots-')), 'model.pslk');
        fs.writeFileSync(file, '');
        await this.openFile(file);
    }

    private async openFile(file: string): Promise<void> {
        this.file = file;
        this.server = new PythonServer(path.dirname(file));
        this.extension = require(path.join(BUILD, 'extension.js'));
        const { Panel, PySysLinkBlockEditorSession, SubmodelContexts, TextDocument, workspace } = this.extension;
        this.document = new TextDocument(file, fs.readFileSync(file, 'utf8'));
        workspace.textDocuments.push(this.document);
        const values = new Map();
        const contexts = new SubmodelContexts({ get: (key: string) => values.get(key), update: async (key: string, value: unknown) => { values.set(key, value); } });
        const panel = new Panel();
        panel.webview.cspSource = ORIGIN;
        new PySysLinkBlockEditorSession({ extensionUri: ORIGIN, subscriptions: [] }, this.document, panel, this.server, contexts);
        await connect(this.page, panel);
        await expect(this.page.locator('.block-palette-item').first()).toBeAttached({ timeout: 20_000 });
        await this.settle();
    }

    async close(): Promise<void> {
        this.server?.stop();
        // In Windows, the folder can not be removed until the server ends
        if (this.file) { fs.rmSync(path.dirname(this.file), { recursive: true, maxRetries: 20 }); }
    }

    /** Waits until the extension and the server have answered to everything */
    async settle(): Promise<void> {
        for (let quiet = 0; quiet < 3; quiet = this.server.isIdle ? quiet + 1 : 0) {
            await this.page.waitForTimeout(50);
        }
    }

    async json(): Promise<JsonData> { return JSON.parse(this.document.getText()); }
    save(): void { fs.writeFileSync(this.file, this.document.getText()); }

    /** Writes a file next to the model */
    async write(name: string, content: string): Promise<void> {
        const file = path.join(path.dirname(this.file), name);
        fs.writeFileSync(file, content);
        this.extension.workspace.save(new this.extension.TextDocument(file, content));
        await this.page.waitForTimeout(300); // The extension groups the changes of the files
        await this.settle();
    }

    /** Drags a block from the palette, whose category is opened first. The point is its center. */
    async addBlock(type: string, x: number, y: number, { drop = true } = {}): Promise<void> {
        const title = type.includes('/') ? `title="${type}"` : `title$="/${type}"`; // With or without its library
        const item = this.page.locator(`.block-palette-item[${title}]`).first();
        await this.showInPalette(item);
        const box = (await item.boundingBox())!;
        const place = await this.toScreen({ x: x + 2, y: y + 2 });
        await this.page.mouse.move(box.x + 10, box.y + 10);
        await this.page.mouse.down();
        await this.page.mouse.move(box.x - 5, box.y + 15, { steps: 2 });
        await this.page.mouse.move(place.x, place.y, { steps: 8 });
        await this.page.waitForTimeout(100);
        if (drop) {
            await this.page.mouse.up();
            await this.settle();
        }
    }

    private async showInPalette(item: Locator): Promise<void> {
        await item.evaluate(element => {
            for (let section = element.closest('details'); section; section = section.parentElement!.closest('details')) {
                section.open = true;
            }
            element.scrollIntoView({ block: 'center' });
            document.body.scrollTop = 0; // Everything around the palette is also moved
        });
        await this.page.waitForTimeout(100);
    }

    /** Where the link of a port is drawn from */
    async getPort(label: string, type: 'input' | 'output', index = 0): Promise<Point> {
        const json = await this.json();
        const { x, y } = getPortPosition(json, byLabel(json, label).id, type, index)!;
        return { x: x + (type === 'output' ? 3 : -3), y };
    }

    /** Drags a link from an output to an input, given by the label of their blocks */
    async connect(source: string, target: string, input = 0, output = 0): Promise<void> {
        await this.drag(await this.getPort(source, 'output', output), await this.getPort(target, 'input', input));
    }

    async openBlock(label: string): Promise<BlockWindow> {
        return this.openWindow(() => this.doubleClickBlock(label));
    }

    /** Shows the inside of a subsystem of the model */
    async openSubsystem(label: string): Promise<void> {
        await this.doubleClickBlock(label);
        await this.settle();
    }

    async openMask(): Promise<BlockWindow> {
        return this.openWindow(() => this.page.getByText('Edit mask').click());
    }

    private async doubleClickBlock(label: string): Promise<void> {
        const block = byLabel(await this.json(), label) as any;
        const { width, height, default_width, default_height } = block.blockRenderInformation ?? block.subsystemRenderInformation;
        await this.doubleClick({ x: block.x + (width ?? default_width) / 2, y: block.y + (height ?? default_height) / 2 });
    }

    private async openWindow(open: () => Promise<void>): Promise<BlockWindow> {
        this.extension.host.panel = undefined;
        await open();
        await expect.poll(() => this.extension.host.panel).toBeTruthy();
        const { panel } = this.extension.host;
        const page = await this.page.context().newPage();
        await page.setViewportSize({ width: 660, height: 900 });
        await connect(page, panel);
        await expect(page.locator('.form-actions')).toBeVisible();
        await this.settle();
        return new BlockWindow(page, panel, this);
    }

    /** Saves the model, and simulates it as the terminal of VS Code does */
    simulate(): void {
        this.save();
        execFileSync(PYTHON, ['-m', 'pysyslink_toolkit.cli', 'run', this.file], { stdio: 'pipe' });
    }

    async selectNothing(): Promise<void> {
        await this.page.keyboard.press('Escape');
        await this.page.mouse.move(5, 5);
        await this.settle();
    }

    /** The whole editor */
    async snapshotWindow(name: string): Promise<void> {
        await this.page.screenshot({ path: getImagePath(name) });
    }

    async togglePalette(): Promise<void> {
        await this.page.getByTitle('Toggle block palette').click();
        await this.settle();
    }

    /** All the diagram, or the subsystem that is open, without the palette and the controls */
    async snapshotDiagram(name: string): Promise<void> {
        await this.togglePalette();
        await this.page.getByTitle('Reset zoom').click();
        await this.selectNothing();
        const area = (await this.page.locator('.canvas-container').boundingBox())!;
        let clip = await this.getDiagramBox();
        // The editor only fits the blocks, and there can be links around them
        while (clip.x < area.x || clip.y < area.y || clip.x + clip.width > area.x + area.width || clip.y + clip.height > area.y + area.height) {
            await this.page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
            await this.page.mouse.wheel(0, 100);
            await this.selectNothing();
            clip = await this.getDiagramBox();
        }
        const controls = this.page.locator('.canvas-controls');
        await controls.evaluate(element => { element.style.visibility = 'hidden'; });
        await this.page.screenshot({ path: getImagePath(name), clip });
        await controls.evaluate(element => { element.style.visibility = ''; });
        await this.togglePalette();
        await this.page.getByTitle('Reset zoom').click(); // Some blocks could be behind the palette
        await this.selectNothing();
    }

    private async getDiagramBox(): Promise<{ x: number, y: number, width: number, height: number }> {
        const boxes = [];
        for (const element of await this.page.locator('.canvas').locator('.block, .block-label, .link-line-drawn, .link-name').all()) {
            const box = await element.boundingBox();
            if (box) { boxes.push(box); }
        }
        const [x, y] = [Math.min(...boxes.map(box => box.x)) - MARGIN, Math.min(...boxes.map(box => box.y)) - MARGIN];
        return {
            x, y,
            width: Math.max(...boxes.map(box => box.x + box.width)) + MARGIN - x,
            height: Math.max(...boxes.map(box => box.y + box.height)) + MARGIN - y,
        };
    }
}

/** The window with the plot and the properties of a block */
export class BlockWindow {
    constructor(readonly page: Page, private readonly panel: { dispose: () => void }, private readonly editor: SnapshotEditor) {}

    property(name: string): Locator { return this.page.locator(`[data-property-group="${name}"]`); }

    async apply(): Promise<void> {
        await this.page.getByText('Apply', { exact: true }).click();
        await this.editor.settle();
    }

    /** The window as it is seen, with the height that its content needs */
    async snapshot(name: string): Promise<void> {
        await this.page.waitForTimeout(500); // The plots are drawn by a script
        await this.page.evaluate(directory => {
            // The name of the temporary folder is different each time
            const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            while (texts.nextNode()) { texts.currentNode.textContent = texts.currentNode.textContent!.replaceAll(directory, '~/pysyslink_test'); }
        }, path.dirname(this.editor.file));
        const { width, height } = this.page.viewportSize()!;
        const needed = await this.page.evaluate(() => {
            const properties = [...document.querySelectorAll('[data-property-group]')].filter(group => group.getClientRects().length > 0);
            const end = Math.max(...properties.map(group => group.getBoundingClientRect().bottom + window.scrollY));
            return Math.ceil(end + 20 + document.querySelector('.property-form-footer')!.getBoundingClientRect().height);
        });
        await this.page.setViewportSize({ width, height: needed });
        await this.page.mouse.move(0, 0);
        await this.page.screenshot({ path: getImagePath(name) });
        await this.page.setViewportSize({ width, height });
    }

    async snapshotPlot(name: string): Promise<void> {
        const plot = this.page.locator('#plot-area');
        await expect(plot.locator('svg').first()).toBeVisible();
        await this.page.waitForTimeout(500); // Drawn by a script
        await plot.screenshot({ path: getImagePath(name) });
    }

    async close(): Promise<void> {
        this.panel.dispose(); // Otherwise the extension would return to it instead of opening another one
        await this.page.close();
    }
}

function getImagePath(name: string): string {
    const file = path.join(IMAGES, `${name}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    return file;
}

export const test = base.extend<{ editor: SnapshotEditor }>({
    editor: async ({ page }, use) => {
        const editor = new SnapshotEditor(page);
        await use(editor);
        await editor.close();
        expect(editor.errors).toEqual([]);
    },
});
