// The page of the editor in a browser, with the test in the place of the extension
import * as fs from 'fs';
import * as path from 'path';
import { Page, expect, test as base } from '@playwright/test';
import { JsonData } from '../../shared/JsonTypes';
import { BUILD, ROOT } from './buildPage';
import { Point } from './geometry';

const ORIGIN = 'https://editor.test';
export const IMAGES = path.join(ROOT, 'test-report', 'images');

interface DragOptions {
    modifiers?: ('Control' | 'Shift')[];
    /** Called with the button still pressed, at the end of the movement */
    beforeDrop?: () => Promise<void>;
    steps?: number;
    button?: 'left' | 'middle';
}

export class Editor {
    readonly errors: string[] = [];

    constructor(readonly page: Page) {
        page.on('pageerror', error => this.errors.push(error.stack ?? error.message));
    }

    /** `replyDelay` is the time that the extension takes to save each change and send the diagram back. */
    async open(json: JsonData, { replyDelay = 20, libraries = [] as unknown[], palette = null as unknown, isSubmodel = false } = {}): Promise<void> {
        const { HtmlBuilder } = require(path.join(BUILD, 'HtmlBuilder.js'));
        const html: string = new HtmlBuilder({ extensionUri: ORIGIN }).getHtmlForWebview({ asWebviewUri: (uri: string) => uri, cspSource: ORIGIN }, isSubmodel);
        await this.page.route(`${ORIGIN}/**`, route => {
            const name = decodeURIComponent(new URL(route.request().url()).pathname);
            if (name === '/') {
                return route.fulfill({ contentType: 'text/html', body: html });
            }
            const file = name === '/out/blockEditor/blockEditor.js' ? path.join(BUILD, 'blockEditor.js') : path.join(ROOT, name);
            return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
        });
        await this.page.addInitScript(({ json, replyDelay, libraries, palette }) => {
            // Like the extension, each change is saved and sent back with a new version, one after the other
            const copy = (value: any) => JSON.parse(JSON.stringify(value));
            const host = { document: copy(json), messages: [] as any[], pending: 0 };
            let state: any;
            let queue = Promise.resolve();
            const send = (message: any) => window.postMessage(copy(message), '*');
            (window as any).testHost = host;
            (window as any).testState = () => state;
            (window as any).acquireVsCodeApi = () => ({
                getState: () => state,
                setState: (value: any) => { state = copy(value); },
                postMessage: (original: any) => {
                    const message = copy(original);
                    host.messages.push(message);
                    if (message.type === 'updateJson') {
                        host.pending++;
                        queue = queue.then(async () => {
                            await new Promise(resolve => setTimeout(resolve, replyDelay));
                            host.document = { ...message.json, version: host.document.version + 1 };
                            send({ type: 'update', json: host.document, subsystemIds: [] });
                            host.pending--;
                        });
                    } else if (message.type === 'updateBlockPalette') {
                        send({ type: 'setBlockLibraries', model: libraries, palette });
                        send({ type: 'colorThemeKindChanged', kind: 'light' });
                        send({ type: 'update', json: host.document, subsystemIds: [] });
                    }
                },
            });
            document.addEventListener('DOMContentLoaded', () => {
                const colors: Record<string, string> = {
                    'editor-background': '#ffffff', 'editor-foreground': '#333333', 'foreground': '#333333', 'errorForeground': '#e51400',
                    'editorWidget-border': '#c8c8c8', 'panel-border': '#c8c8c8', 'editorCursor-foreground': '#000000', 'focusBorder': '#007acc',
                    'font-family': 'sans-serif', 'font-size': '13px', 'editorWidget-background': '#f3f3f3',
                    'menu-background': '#ffffff', 'menu-foreground': '#333333', 'menu-border': '#cecece', 'menu-separatorBackground': '#d4d4d4',
                };
                Object.entries(colors).forEach(([name, value]) => document.documentElement.style.setProperty(`--vscode-${name}`, value));
            });
        }, { json, replyDelay, libraries, palette });
        await this.page.goto(`${ORIGIN}/`);
        await this.page.waitForFunction(() => (window as any).testState()?.text !== undefined);
        await this.settle();
    }

    /** Waits until the extension has answered to everything, and the page has drawn it. */
    async settle(): Promise<void> {
        await this.page.waitForFunction(() => (window as any).testHost.pending === 0);
        // The page draws at most every 10 ms, with the last state after them
        await this.page.waitForTimeout(60);
        await this.page.waitForFunction(() => (window as any).testHost.pending === 0);
    }

    /** The diagram that the page is working with */
    async json(): Promise<JsonData> {
        return this.page.evaluate(() => JSON.parse((window as any).testState().text));
    }

    /** The diagram that would be in the file */
    async saved(): Promise<JsonData> {
        return this.page.evaluate(() => (window as any).testHost.document);
    }

    async messages(type: string): Promise<any[]> {
        return this.page.evaluate(wanted => (window as any).testHost.messages.filter((message: any) => message.type === wanted), type);
    }

    async toScreen(point: Point): Promise<Point> {
        return this.page.evaluate(({ x, y }) => {
            const canvas = document.querySelector('.canvas') as HTMLElement;
            const area = canvas.getBoundingClientRect();
            const zoom = area.width / canvas.offsetWidth;
            const origin = (axis: string, size: number) => {
                const value = Number.parseFloat(canvas.style.getPropertyValue(`--canvas-origin-${axis}`));
                return Number.isFinite(value) ? value : size / 2;
            };
            return {
                x: area.left + (x + origin('x', canvas.clientWidth) + canvas.clientLeft) * zoom,
                y: area.top + (y + origin('y', canvas.clientHeight) + canvas.clientTop) * zoom,
            };
        }, point);
    }

    /** The classes of the element that a click at this point of the diagram would find */
    async elementAt(point: Point): Promise<string> {
        const { x, y } = await this.toScreen(point);
        return this.page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('class') ?? '', [x, y]);
    }

    async drag(start: Point, end: Point, options: DragOptions = {}): Promise<void> {
        const { modifiers = [], beforeDrop, steps = 12, button = 'left' } = options;
        const [a, b] = [await this.toScreen(start), await this.toScreen(end)];
        for (const key of modifiers) { await this.page.keyboard.down(key); }
        await this.page.mouse.move(a.x, a.y);
        await this.page.mouse.down({ button });
        for (const key of modifiers) { await this.page.keyboard.up(key); }
        for (let i = 1; i <= steps; i++) {
            await this.page.mouse.move(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps);
            await this.page.waitForTimeout(12);
        }
        await beforeDrop?.();
        await this.page.mouse.up({ button });
        await this.settle();
    }

    /** Drags a box around all the visible canvas. The test fails if something is not selected, unless `expectAll` is false. */
    async selectAll({ expectAll = true } = {}): Promise<void> {
        const area = (await this.page.locator('.canvas-container').boundingBox())!;
        await this.page.mouse.move(area.x + 3, area.y + 3);
        await this.page.mouse.down();
        await this.page.mouse.move(area.x + area.width - 20, area.y + area.height - 20, { steps: 6 });
        await this.page.mouse.up();
        await this.settle();
        if (expectAll) {
            const { blocks, segments, allSegments, nodes, allNodes } = await this.selection();
            expect({ blocks: blocks.length, segments, nodes }, 'selected with a box')
                .toEqual({ blocks: (await this.json()).blocks!.length, segments: allSegments, nodes: allNodes });
        }
    }

    async setGrid(active: boolean): Promise<void> {
        await this.page.evaluate(wanted => {
            const checkbox = document.querySelector('.toolbar-grid-snapping vscode-checkbox') as any;
            if (checkbox.checked !== wanted) {
                checkbox.checked = wanted;
                checkbox.dispatchEvent(new Event('change'));
            }
        }, active);
    }

    async click(point: Point, modifiers: ('Shift' | 'Control')[] = []): Promise<void> {
        const { x, y } = await this.toScreen(point);
        for (const key of modifiers) { await this.page.keyboard.down(key); }
        await this.page.mouse.click(x, y);
        for (const key of modifiers) { await this.page.keyboard.up(key); }
        await this.settle();
    }

    async doubleClick(point: Point, modifiers: ('Shift' | 'Control')[] = []): Promise<void> {
        const { x, y } = await this.toScreen(point);
        for (const key of modifiers) { await this.page.keyboard.down(key); }
        await this.page.mouse.dblclick(x, y);
        for (const key of modifiers) { await this.page.keyboard.up(key); }
        await this.settle();
    }

    /** Opens the menu there, and chooses one of its items if it is given */
    async rightClick(point: Point, item?: string): Promise<void> {
        const { x, y } = await this.toScreen(point);
        await this.page.mouse.click(x, y, { button: 'right' });
        await this.page.waitForTimeout(50);
        if (item) {
            await this.page.locator('vscode-context-menu').getByText(item, { exact: true }).click();
            await this.page.waitForTimeout(100); // The clipboard is not immediate
            await this.settle();
        }
    }

    /** The items of the menu that is open, without their shortcuts */
    async menu(): Promise<string[]> {
        return this.page.locator('vscode-context-menu .label').allTextContents();
    }

    async press(key: string): Promise<void> {
        await this.page.keyboard.press(key);
        await this.settle();
    }

    /** Rotates the selection as many times, waiting for each one as the page groups the fast ones. */
    async rotate(times = 1, key = 'Control+r'): Promise<void> {
        for (let i = 0; i < times; i++) {
            await this.page.keyboard.press(key);
            await this.page.waitForTimeout(330);
            await this.settle();
        }
    }

    /** What is selected: the labels of the blocks, and how many parts of links */
    async selection(): Promise<{ blocks: string[], segments: number, nodes: number, allSegments: number, allNodes: number }> {
        return this.page.evaluate(() => {
            const count = (selector: string) => document.querySelectorAll(`.links ${selector}`).length;
            return {
                blocks: [...document.querySelectorAll<HTMLInputElement>('.block.selected .block-label')].map(label => label.value).sort(),
                segments: count('.link-line.selected'), allSegments: count('.link-line'),
                nodes: count('.link-node.selected'), allNodes: count('.link-node'),
            };
        });
    }

    /** Where the arrows are and where they point to */
    async arrows(): Promise<{ x: number, y: number, direction: string }[]> {
        return this.page.evaluate(() => [...document.querySelectorAll('.links > .target-node')].map(arrow => {
            const [x, y] = (arrow.getAttribute('transform') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [NaN, NaN];
            const [, back] = (arrow.getAttribute('points') ?? '').split(' ').map(pair => pair.split(',').map(Number));
            const direction = !back ? 'none' : Math.abs(back[0]) > Math.abs(back[1])
                ? (back[0] < 0 ? 'right' : 'left')
                : (back[1] < 0 ? 'down' : 'up');
            return { x, y, direction };
        }).sort((a, b) => a.x - b.x || a.y - b.y));
    }

    /** The lines of the links as they are in the page, to compare them with the data */
    async lines(): Promise<string[]> {
        return this.page.evaluate(() => [...document.querySelectorAll('.links > .link-line > .link-line-drawn')].map(line => line.getAttribute('points') ?? '').sort());
    }

    async screenshot(name: string): Promise<void> {
        await this.page.locator('.canvas-container').screenshot({ path: path.join(IMAGES, `${name}.png`) });
    }
}

export const test = base.extend<{ editor: Editor }>({
    editor: async ({ page }, use) => {
        await use(new Editor(page));
    },
});
