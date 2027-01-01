import { defineConfig, devices } from '@playwright/test';

// 手元で Chrome だけを使うときは CHROME=/usr/bin/google-chrome npm run e2e -- --project=chromium
const executablePath = process.env.CHROME;

// 糸電話のため。マイクは作り物を使い、CI の中でも相手の住所がわかるようにする
const PHONE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173/ai-slop/', trace: 'retain-on-failure', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
  webServer: { command: 'node e2e/server.ts', url: 'http://localhost:4173/ai-slop/', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--enable-unsafe-swiftshader', ...PHONE] } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.peerconnection.ice.obfuscate_host_addresses': false } } } },
    { name: 'webkit', use: { ...devices['iPhone 15'] } },
  ],
});
