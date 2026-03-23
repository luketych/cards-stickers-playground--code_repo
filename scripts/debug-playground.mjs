import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverPath = path.join(__dirname, 'card-front-playground-server.mjs');
const port = 4300 + Math.floor(Math.random() * 1000);
const baseUrl = `http://localhost:${port}`;

async function waitForServer(url, timeoutMs = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for server: ${url}`);
}

const server = spawn(process.execPath, [serverPath], {
  cwd: __dirname,
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe']
});
server.stdout.on('data', chunk => process.stdout.write(String(chunk)));
server.stderr.on('data', chunk => process.stderr.write(String(chunk)));

const stopServer = () => {
  if (!server.killed) server.kill('SIGTERM');
};
process.on('exit', stopServer);
process.on('SIGINT', () => { stopServer(); process.exit(130); });
process.on('SIGTERM', () => { stopServer(); process.exit(143); });

await waitForServer(`${baseUrl}/api/cards`);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('console', m => console.log('console', m.type(), m.text()));
page.on('pageerror', e => console.log('pageerror', e.message));

await page.goto(`${baseUrl}/inferior-medial-scapula-hotspot?debug=transitions`);
await page.waitForTimeout(1500);

const info = await page.evaluate(() => {
  const iframe = document.querySelector('#card-frame');
  const doc = iframe?.contentDocument;
  return {
    iframeSize: iframe ? { w: iframe.clientWidth, h: iframe.clientHeight, styleW: iframe.style.width, styleH: iframe.style.height } : null,
    cardSelect: document.querySelector('#card-select')?.value,
    state: document.querySelector('#state-output')?.textContent?.slice(0, 220),
    hasDoc: !!doc,
    hasCard: !!doc?.querySelector('.card'),
    bodySnippet: doc?.body?.innerHTML?.slice(0, 160) || null,
  };
});

console.log(info);
await browser.close();
stopServer();
