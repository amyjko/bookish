import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    plugins: [
        sveltekit({
            // script: true compiles components' TypeScript before Svelte sees
            // it. Without it, coverage counts Svelte's generated code too and
            // falls below the thresholds. svelte-package doesn't use this: it
            // publishes components with their TypeScript intact.
            // Avoid TS enums in components: this transform drops an enum's
            // declaration when only the markup uses it.
            preprocess: vitePreprocess({ script: true }),
            adapter: adapter(),
        }),
    ],
    build: {
        // The Firebase SDK vendor chunk is ~610KB minified (firebase 13; it
        // was ~580KB on 12); that's the SDK's size, not an app-splitting
        // problem. Raise the warning threshold just past it so genuine
        // regressions still warn.
        chunkSizeWarningLimit: 640,
    },
    test: {
        globals: true,
        projects: [
            {
                // Fast tests with no network: models, editor, epub, and
                // components mounted in jsdom. Playwright tests live in e2e/
                // and e2e-emulator/ and are run by `playwright test`.
                extends: true,
                // Resolve Svelte to its browser build so components can be
                // mounted in jsdom rather than server-rendered.
                resolve: { conditions: ['browser'] },
                test: {
                    name: 'unit',
                    environment: 'jsdom',
                    setupFiles: ['src/tests/setup.ts'],
                    include: ['src/**/*.test.ts', 'functions/src/**/*.test.ts'],
                    exclude: ['src/**/*.emu.test.ts'],
                },
            },
            {
                // Tests against the dedicated Firebase emulators, through the
                // same client SDK calls the app makes: security rules, CRUD,
                // the reader's server load, and the Firebase behaviors the
                // app depends on. Run with `npm run test:emu`.
                extends: true,
                test: {
                    name: 'emulator',
                    environment: 'node',
                    setupFiles: ['src/tests/emulator-setup.ts'],
                    include: ['src/**/*.emu.test.ts'],
                    // One shared emulator: files must not interleave.
                    fileParallelism: false,
                    testTimeout: 30000,
                    hookTimeout: 30000,
                },
            },
        ],
        coverage: {
            provider: 'v8',
            include: ['src/lib/**', 'src/routes/**'],
            exclude: ['**/*.test.ts', 'src/tests/**'],
            reporter: ['text-summary', 'html', 'json-summary'],
            // Unit coverage only (the emulator project covers CRUD, rules,
            // and the reader's server load). Set just below what the suite
            // reached in Nov 2026; raise them as coverage grows.
            thresholds: {
                statements: 55,
                branches: 50,
                functions: 50,
                lines: 58,
            },
        },
    },
});
