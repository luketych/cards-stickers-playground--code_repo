import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const SCRIPTS_DIR = path.dirname(__filename);
const REPO_DIR = path.resolve(SCRIPTS_DIR, '..');
const WORKSPACE_DIR = path.resolve(REPO_DIR, '..');
const CARD_DIR_CANDIDATES = [
  process.env.CARDS_DIR?.trim() ? path.resolve(process.env.CARDS_DIR.trim()) : null,
  path.join(REPO_DIR, 'cards'),
  path.join(WORKSPACE_DIR, 'main_repo', 'cards'),
].filter(Boolean);
const CARDS_DIR = CARD_DIR_CANDIDATES.find(candidate => existsSync(candidate)) || CARD_DIR_CANDIDATES[0];
const PORT = Number(process.env.PORT || 4321);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function assertCardsDirExists() {
  if (existsSync(CARDS_DIR)) return;

  const tried = CARD_DIR_CANDIDATES.map(candidate => `- ${candidate}`).join('\n');
  throw new Error(
    `Could not find a cards directory. Checked:\n${tried}\n\n` +
    'If your cards repo lives elsewhere, start the server with CARDS_DIR=/absolute/path/to/main_repo/cards.'
  );
}

function titleizeSlug(slug) {
  const parts = slug.split('-').filter(Boolean);
  if (parts[0]?.toLowerCase() === 'ref' && parts.length > 1) {
    return `ref: ${parts.slice(1).join(' ')}`;
  }

  return parts
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function decodeHtmlEntities(input) {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function buildManifest() {
  assertCardsDirExists();
  const entries = await readdir(CARDS_DIR, { withFileTypes: true });
  const cards = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const slug = entry.name;
    const frontPath = path.join(CARDS_DIR, slug, 'card-front.html');
    const backPath = path.join(CARDS_DIR, slug, 'card-back.html');

    let hasFront = true;
    let hasBack = true;
    try { await stat(frontPath); } catch { hasFront = false; }
    try { await stat(backPath); } catch { hasBack = false; }
    if (!hasFront && !hasBack) continue;

    let label = titleizeSlug(slug);
    try {
      const html = await readFile(hasFront ? frontPath : backPath, 'utf8');
      const match = html.match(/<div class="title"[^>]*>([\s\S]*?)<\/div>/i)
        || html.match(/<title>([\s\S]*?)<\/title>/i);
      if (match) label = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, '').trim()) || label;
    } catch {
      // keep fallback label
    }

    cards.push({
      slug,
      label,
      hasFront,
      hasBack,
      frontUrl: hasFront ? `/${slug}/front` : null,
      backUrl: hasBack ? `/${slug}/back` : null,
    });
  }

  cards.sort((a, b) => a.label.localeCompare(b.label));
  return cards;
}

function send(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function sendFile(res, filePath) {
  try {
    const body = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      send(res, 404, 'Not found');
      return;
    }
    send(res, 500, String(error?.message || error));
  }
}

async function sendCardDocument(res, slug, fileName) {
  const filePath = path.join(CARDS_DIR, slug, fileName);
  try {
    const html = await readFile(filePath, 'utf8');
    const baseHref = `/cards/${slug}/`;
    const withBase = html.match(/<base\s/i)
      ? html
      : html.replace(/<head([^>]*)>/i, `<head$1><base href="${baseHref}">`);
    send(res, 200, withBase, 'text/html; charset=utf-8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      send(res, 404, 'Not found');
      return;
    }
    send(res, 500, String(error?.message || error));
  }
}

function safeJoin(base, ...parts) {
  const normalizedBase = path.normalize(base);
  const fullPath = path.normalize(path.join(normalizedBase, ...parts));
  if (!fullPath.startsWith(normalizedBase)) return null;
  return fullPath;
}

async function servePlaygroundPage(res) {
  await sendFile(res, path.join(SCRIPTS_DIR, 'card-front-playground.html'));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${PORT}`}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname === '/api/cards') {
    const cards = await buildManifest();
    send(res, 200, JSON.stringify(cards, null, 2), 'application/json; charset=utf-8');
    return;
  }

  if (pathname === '/card-front-playground.js' || pathname === '/card-front-playground.css') {
    await sendFile(res, path.join(SCRIPTS_DIR, pathname.slice(1)));
    return;
  }

  if (pathname.startsWith('/cards/')) {
    const relative = pathname.slice('/cards/'.length);
    const parts = relative.split('/').filter(Boolean);
    const filePath = safeJoin(CARDS_DIR, ...parts);
    if (!filePath) {
      send(res, 400, 'Invalid path');
      return;
    }
    await sendFile(res, filePath);
    return;
  }

  const cards = await buildManifest();
  const slugs = new Set(cards.map(card => card.slug));
  const parts = pathname.split('/').filter(Boolean);

  if (pathname === '/') {
    await servePlaygroundPage(res);
    return;
  }

  if (parts.length === 1 && slugs.has(parts[0])) {
    await servePlaygroundPage(res);
    return;
  }

  if (parts.length === 2 && slugs.has(parts[0]) && parts[1] === 'back') {
    await sendCardDocument(res, parts[0], 'card-back.html');
    return;
  }

  if (parts.length === 2 && slugs.has(parts[0]) && parts[1] === 'front') {
    await sendCardDocument(res, parts[0], 'card-front.html');
    return;
  }

  send(res, 404, 'Not found');
});

server.listen(PORT, () => {
  console.log(`Card playground server running at http://localhost:${PORT}`);
  console.log(`Cards dir: ${CARDS_DIR}`);
  console.log(`Playground: http://localhost:${PORT}/inferior-medial-scapula-hotspot`);
  console.log(`Front card: http://localhost:${PORT}/inferior-medial-scapula-hotspot/front`);
  console.log(`Back card: http://localhost:${PORT}/inferior-medial-scapula-hotspot/back`);
});
