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
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
page.on('pageerror', e => console.log('pageerror', e.message));

await page.goto(`${baseUrl}/inferior-medial-scapula-hotspot`);
await page.waitForTimeout(1500);

console.log('image panels', await page.locator('#image-controls-list .figure-controls').count());
const frame = page.frameLocator('#card-frame');
console.log('before transform', await frame.locator('.content img').first().evaluate(el => getComputedStyle(el).transform));

await page.locator('#img1-scale').evaluate(el => {
  el.value = '1.5';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(200);
console.log('after transform', await frame.locator('.content img').first().evaluate(el => getComputedStyle(el).transform));

await page.locator('#img1-height').evaluate(el => {
  el.value = '2.0';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(200);
const state = await page.locator('#state-output').evaluate(el => JSON.parse(el.textContent));
console.log('image 1 state after height', state.images?.[0]?.controls?.height);

await browser.close();
stopServer();
