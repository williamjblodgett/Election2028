const { defineConfig } = require('@playwright/test');
const externalServer = process.env.ELECTION_TEST_EXTERNAL_SERVER === '1';
const baseURL = process.env.ELECTION_TEST_URL || 'http://127.0.0.1:4195';

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  use: { baseURL, browserName: process.env.ELECTION_BROWSER || 'chromium', screenshot: 'only-on-failure', serviceWorkers: 'block' },
  webServer: externalServer ? undefined : {
    command: 'node tests/server.cjs',
    env: { ELECTION_SERVE_DIST: '1', PORT: new URL(baseURL).port },
    url: baseURL,
    reuseExistingServer: false,
  },
});
