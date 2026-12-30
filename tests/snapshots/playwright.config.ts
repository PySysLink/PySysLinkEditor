// Creates the images of the documentation, with "npm run snapshots"
import * as path from 'path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: '.',
    testMatch: '*.snapshots.ts',
    globalSetup: './buildExtension.ts',
    outputDir: path.join(__dirname, '..', '..', 'test-report', 'snapshots'),
    timeout: 90_000,
    fullyParallel: true,
    workers: 4,
    reporter: 'list',
    use: { viewport: { width: 1240, height: 600 }, deviceScaleFactor: 2, trace: 'retain-on-failure' },
});
