import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'tests/browser',
    globalSetup: './tests/support/buildPage.ts',
    outputDir: 'test-report/playwright',
    timeout: 30_000,
    fullyParallel: true,
    workers: 4,
    reporter: [['list'], ['json', { outputFile: 'test-report/browser.json' }]],
    use: { viewport: { width: 1100, height: 700 }, trace: 'retain-on-failure' },
});
