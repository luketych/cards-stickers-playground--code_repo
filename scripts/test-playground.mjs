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
const page = await browser.newPage();
page.on('console', msg => console.log('console:', msg.type(), msg.text()));
page.on('pageerror', err => console.log('pageerror:', err.message));

await page.goto(`${baseUrl}/inferior-medial-scapula-hotspot`);
await page.waitForTimeout(1000);

console.log('stickers panel exists:', await page.locator('#stickers-list .list-item').count());
console.log('tags panel exists:', await page.locator('#tags-list .list-item').count());

await page.$eval('#title-size', el => {
  el.value = '0.14';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

const titleFontSize = await page.frameLocator('#card-frame').locator('.title').evaluate(el => getComputedStyle(el).fontSize);
console.log('title font size:', titleFontSize);

await browser.close();
stopServer();
