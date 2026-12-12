import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
// Offline by default (#266): the runner and its workers refuse outside connections and name the host.
import { freshLog, ownsLog } from './tests/offline.mjs';
import { proxyPort, proxyTunnelPort } from './tests/lane.mjs';
if (!process.env.TEST_WORKER_INDEX && !ownsLog()) freshLog();
const host = 'app.gtmworks.test';
// The same pages as the main suite, reached the way people reach them on the server: https, a public-looking host
// name, a reverse proxy in front of the production image (scripts/proxy-stack.sh). The origin has no port, as a public
// install's; the browser reaches it through a tunnel to the proxy's own port, so nothing binds 443 (tests/lane.mjs, #2921).
// The local Supabase stack is reached directly.
export default defineConfig({
  testDir: './tests/proxy',
  testMatch: '*.spec.ts',
  // By its own address: tests/playwright-projects.test.mjs loads this config from a folder of its own.
  globalTeardown: join(__dirname, 'tests/offline-teardown.ts'),
  timeout: 90000,
  workers: 1,
  reporter: [['list'], ...(process.env.CI ? [['github'] as const] : [])],
  use: { baseURL: `https://${host}`, ignoreHTTPSErrors: true, proxy: { server: `http://127.0.0.1:${proxyTunnelPort}`, bypass: '127.0.0.1,localhost' } },
  webServer: {
    command: 'bash scripts/proxy-stack.sh',
    env: { PROXY_PORT: String(proxyPort), PROXY_TUNNEL_PORT: String(proxyTunnelPort) },
    wait: { stdout: /PROXY STACK READY/ },
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 300000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 20000 },
  },
});
