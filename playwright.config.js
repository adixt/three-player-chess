import { defineConfig } from '@playwright/test';

const deployedUrl = process.env.CHESS_BASE_URL;
const baseURL = deployedUrl || 'http://127.0.0.1:4173/three-player-chess/';

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL,
    locale: 'pl-PL',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: deployedUrl ? undefined : {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base /three-player-chess/',
    url: baseURL,
  },
});
