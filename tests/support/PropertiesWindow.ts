// The window with the properties of a block in a browser. The part of the extension is the real one.
import * as fs from 'fs';
import * as path from 'path';
import { Locator, Page, expect, test as base } from '@playwright/test';
import { BlockData } from '../../shared/JsonTypes';
import type { PropertiesPanelOptions } from '../../src/webview/PropertiesPanel';
import { BUILD, ROOT } from './buildPage';

const ORIGIN = 'https://properties.test';
let windows = 0;

export class PropertiesWindow {
    readonly errors: string[] = [];
    readonly saved: BlockData[] = [];
    readonly opened: BlockData[] = [];
    /** The blocks whose html was asked */
    readonly previews: BlockData[] = [];

    constructor(readonly page: Page) {
        page.on('pageerror', error => this.errors.push(error.stack ?? error.message));
    }

    async open(block: BlockData, options: Partial<PropertiesPanelOptions> = {}): Promise<void> {
        const { openPropertiesPanel, Panel, host } = require(path.join(BUILD, 'propertiesPanel.js'));
        const { requestHtml = async () => 'No HTML for block', ...rest } = options;
        await openPropertiesPanel(ORIGIN, {
            key: `${++windows}`, owner: new Panel(), title: 'Properties', block, documentPath: '/project/model.pslk',
            save: async (saved: BlockData) => saved,
            ...rest,
            requestHtml: async (requested: BlockData) => { this.previews.push(requested); return requestHtml(requested); },
            openSubmodel: async (opened: BlockData) => { this.opened.push(opened); },
        });
        const panel = host.panel;
        await this.page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== ORIGIN) { return route.fulfill({ body: '' }); } // The libraries of the plots
            if (url.pathname === '/') { return route.fulfill({ contentType: 'text/html', body: panel.webview.html }); }
            const file = url.pathname.startsWith('/out/') ? path.join(BUILD, path.basename(url.pathname)) : path.join(ROOT, url.pathname);
            return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
        });
        await this.page.exposeFunction('sendToExtension', (message: any) => {
            if (message.type === 'update') { this.saved.push(message.block); }
            panel.receive(message);
        });
        panel.onPost = (message: any) => void this.page.evaluate(sent => window.postMessage(sent, '*'), message);
        await this.page.addInitScript(() => {
            (window as any).acquireVsCodeApi = () => ({ postMessage: (message: any) => (window as any).sendToExtension(JSON.parse(JSON.stringify(message))) });
            document.addEventListener('DOMContentLoaded', () => {
                for (const [name, value] of Object.entries({ foreground: '#333333', 'editor-background': '#ffffff', 'input-background': '#ffffff', 'input-border': '#999999' })) {
                    document.documentElement.style.setProperty(`--vscode-${name}`, value);
                }
            });
        });
        await this.page.goto(`${ORIGIN}/`);
        // Webpack has the styles of the code editor inside of the script
        await this.page.addStyleTag({ path: path.join(BUILD, 'blockPropertiesEditor.css') });
        await expect(this.page.locator('.form-actions')).toBeVisible();
    }

    group(name: string): Locator {
        return this.page.locator(`[data-property-group="${name}"]`);
    }

    /** The values that are saved with the button Apply */
    async apply(): Promise<Record<string, unknown>> {
        const count = this.saved.length;
        await this.page.getByText('Apply', { exact: true }).click();
        await expect.poll(() => this.saved.length).toBeGreaterThan(count);
        return Object.fromEntries(Object.entries(this.saved.at(-1)!.properties).map(([name, { value }]) => [name, value]));
    }
}

export const test = base.extend<{ properties: PropertiesWindow }>({
    properties: async ({ page }, use) => {
        const properties = new PropertiesWindow(page);
        await use(properties);
        expect(properties.errors).toEqual([]);
    },
});
