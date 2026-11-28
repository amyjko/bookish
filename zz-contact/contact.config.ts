import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: '.',
    workers: 1,
    timeout: 90000,
    use: { baseURL: process.env.BASE_URL, viewport: { width: 1280, height: 860 } },
});
