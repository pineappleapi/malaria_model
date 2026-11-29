import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('..');
const baseURL = process.env.SIMULATOR_TEST_URL || 'http://127.0.0.1:8814';
const venv = resolve(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const python = process.env.SIMULATOR_PYTHON || (existsSync(venv) ? venv : 'python');
export default defineConfig({
  testDir: './e2e', timeout: 60_000, expect: { timeout: 12_000 }, workers: 1,
  use: { baseURL, viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce',
    screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
    ...(process.env.TEST_EDGE ? [{ name: 'edge', use: { channel: 'msedge' } }] : []),
  ],
  webServer: process.env.SIMULATOR_TEST_URL ? undefined : {
    command: '"' + python + '" -m uvicorn api.main:app --host 127.0.0.1 --port 8814',
    cwd: root, url: baseURL, reuseExistingServer: false,
  },
});
