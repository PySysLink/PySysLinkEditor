import { defineConfig } from 'vitest/config';

export default defineConfig({
    // The module only exists inside of VS Code
    resolve: { alias: { vscode: new URL('./tests/support/vscodeStub.ts', import.meta.url).pathname } },
    test: {
        include: ['tests/unit/**/*.test.ts'],
        reporters: ['default', 'json'],
        outputFile: { json: 'test-report/unit.json' },
    },
});
