#!/usr/bin/env node
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_DIR = path.resolve(__dirname, '..');
const DEFAULT_BASE_URL = 'http://localhost:4321';
const DEFAULT_SCREENSHOT_DIR = path.join(REPO_DIR, 'tmp', 'visual-lint');

const FRONT_CANDIDATE_SELECTORS = [
  '.header-block',
  '.title',
  '.subtitle',
  '.meta-row',
  '.stickers',
  '.tags',
  '.notes',
  '.footer-note',
  '.legend',
  '.compare-note',
  '.idea-box',
  '.pattern-flow',
  '.cloud',
  '.pair-link',
  '.callout',
  '.wrap-box',
  '.routing-box',
  '.caption-box',
  '.alt-mini',
  '.alt-caption',
  '.caption',
  '.routing-title',
  '.routing-list',
  '.footer-kicker',
  '.bottom-row',
  '.badge',
  '.content img',
  '.content svg',
];

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    cards: [],
    side: 'both',
    json: false,
    screenshots: true,
    screenshotsDir: DEFAULT_SCREENSHOT_DIR,
    failOnWarn: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--strict' || arg === '--fail-on-warn') {
      options.failOnWarn = true;
    } else if (arg === '--no-screenshots') {
      options.screenshots = false;
    } else if (arg === '--base-url') {
      options.baseUrl = argv[++i];
    } else if (arg === '--card') {
      options.cards.push(argv[++i]);
    } else if (arg === '--side') {
      options.side = argv[++i];
    } else if (arg === '--screenshots-dir') {
      options.screenshotsDir = path.resolve(argv[++i]);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!['front', 'back', 'both', 'all'].includes(options.side)) {
    throw new Error(`Invalid --side value: ${options.side}`);
  }

  return options;
}

function printHelp() {
  console.log(`Usage: node ./scripts/visual-lint-cards.mjs [options]

Options:
  --card <slug>             Lint only one card. May be repeated.
  --side <front|back|both>  Which side(s) to lint. Default: both
  --base-url <url>          Playground server base URL. Default: ${DEFAULT_BASE_URL}
  --json                    Print machine-readable JSON output.
  --strict                  Exit non-zero on warnings too.
  --fail-on-warn            Same as --strict.
  --no-screenshots          Do not save screenshots for failures/warnings.
  --screenshots-dir <dir>   Where to save lint screenshots.
  -h, --help                Show this help.

Notes:
- Runs Playwright in headless mode.
- If the local card server is not running, this script starts it automatically.
- The server auto-detects ../main_repo/cards in the split workspace layout.
- If your cards live elsewhere, set CARDS_DIR=/absolute/path/to/main_repo/cards.
`);
}

async function fetchJson(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function wait(ms) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function ensureServer(baseUrl) {
  try {
    await fetchJson(`${baseUrl}/api/cards`);
    return { child: null, started: false };
  } catch {
    // fall through
  }

  const child = spawn(process.execPath, [path.join(__dirname, 'card-front-playground-server.mjs')], {
    cwd: REPO_DIR,
    stdio: 'ignore',
  });

  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    try {
      await fetchJson(`${baseUrl}/api/cards`, 1000);
      return { child, started: true };
    } catch {
      await wait(250);
    }
  }

  child.kill('SIGTERM');
  throw new Error(`Could not reach ${baseUrl}/api/cards after starting the card server.`);
}

function normalizeSide(side) {
  return side === 'all' ? 'both' : side;
}

function filterCards(cards, requestedSlugs) {
  if (!requestedSlugs.length) return cards;
  const wanted = new Set(requestedSlugs);
  const selected = cards.filter(card => wanted.has(card.slug));
  const found = new Set(selected.map(card => card.slug));
  const missing = requestedSlugs.filter(slug => !found.has(slug));
  if (missing.length) {
    throw new Error(`Card slug(s) not found: ${missing.join(', ')}`);
  }
  return selected;
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

function summarizeIssues(result) {
  const errors = result.errors.length;
  const warnings = result.warnings.length;
  return `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`;
}

async function lintSide(page, baseUrl, slug, side) {
  const url = `${baseUrl}/${slug}/${side}`;
  const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
  if (!response) {
    throw new Error(`No response while loading ${url}`);
  }
  if (response.status() >= 400) {
    return {
      slug,
      side,
      url,
      errors: [{ code: 'http-error', message: `Route returned HTTP ${response.status()}` }],
      warnings: [],
      details: null,
    };
  }

  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  });
  await page.waitForTimeout(120);

  const details = await page.evaluate(({ side, frontSelectors }) => {
    const TOL = 0.5;
    const round = (n) => Math.round(n * 100) / 100;

    const card = document.querySelector('.card');
    const content = document.querySelector('.content');
    const topZone = document.querySelector('.custom-sticker-zone.top');
    const bottomZone = document.querySelector('.custom-sticker-zone.bottom');
    const bottomSafe = document.querySelector('.bottom-safe-zone');
    const stickerGutter = document.querySelector('.sticker-gutter');
    const stickerEls = [...document.querySelectorAll('.stickers .sticker')];

    const errors = [];
    const warnings = [];

    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: round(r.x),
        y: round(r.y),
        right: round(r.right),
        bottom: round(r.bottom),
        width: round(r.width),
        height: round(r.height),
      };
    };

    const overlap = (a, b) => {
      if (!a || !b) return { width: 0, height: 0, area: 0 };
      const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x));
      const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
      return {
        width: round(width),
        height: round(height),
        area: round(width * height),
      };
    };

    const pushIssue = (target, code, label, message, overlapData = null) => {
      target.push({ code, label, message, overlap: overlapData });
    };

    const collect = (selectors) => {
      const map = new Map();
      for (const selector of selectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!map.has(el)) {
            map.set(el, selector);
          }
        }
      }
      return [...map.entries()].map(([el, selector], index) => ({
        el,
        selector,
        label: `${selector}${index ? `#${index + 1}` : ''}`,
        rect: rectOf(el),
      }));
    };

    if (!card) {
      pushIssue(errors, 'missing-card', '.card', 'Missing .card root element.');
      return { errors, warnings, metrics: {} };
    }

    const cardRect = rectOf(card);
    const topRect = rectOf(topZone);
    const bottomRect = rectOf(bottomZone);
    const bottomSafeRect = rectOf(bottomSafe);
    const contentRect = rectOf(content);
    const gutterRect = rectOf(stickerGutter);

    if (side === 'front') {
      if (!topRect) pushIssue(warnings, 'missing-top-zone', '.custom-sticker-zone.top', 'Front is missing .custom-sticker-zone.top.');
      if (!bottomRect) pushIssue(warnings, 'missing-bottom-zone', '.custom-sticker-zone.bottom', 'Front is missing .custom-sticker-zone.bottom.');
      if (!bottomSafeRect) pushIssue(warnings, 'missing-bottom-safe', '.bottom-safe-zone', 'Front is missing .bottom-safe-zone.');

      const candidates = collect(frontSelectors);
      for (const item of candidates) {
        if (!item.rect) continue;
        const topOverlap = overlap(item.rect, topRect);
        if (topOverlap.width > TOL && topOverlap.height > TOL) {
          pushIssue(
            errors,
            'front-top-left-keep-clear',
            item.selector,
            'Element overlaps the reserved top-left front keep-clear zone.',
            topOverlap
          );
        }

        const bottomOverlap = overlap(item.rect, bottomRect);
        if (bottomOverlap.width > TOL && bottomOverlap.height > TOL) {
          pushIssue(
            errors,
            'front-bottom-left-keep-clear',
            item.selector,
            'Element overlaps the reserved bottom-left front keep-clear zone.',
            bottomOverlap
          );
        }

        const safeOverlap = overlap(item.rect, bottomSafeRect);
        const safeAllowed = item.selector === '.bottom-row' || item.selector === '.badge';
        if (!safeAllowed && safeOverlap.width > TOL && safeOverlap.height > TOL) {
          pushIssue(
            errors,
            'front-bottom-safe-overlap',
            item.selector,
            'Element overlaps the front bottom safe strip.',
            safeOverlap
          );
        }
      }
    } else {
      if (stickerGutter && contentRect) {
        const gutterOverlap = overlap(contentRect, gutterRect);
        if (gutterOverlap.width > TOL && gutterOverlap.height > TOL) {
          pushIssue(
            errors,
            'back-content-in-gutter',
            '.content',
            'Back content overlaps the left sticker gutter.',
            gutterOverlap
          );
        }
      }

      if (contentRect && bottomSafeRect) {
        const safeOverlap = overlap(contentRect, bottomSafeRect);
        if (safeOverlap.width > TOL && safeOverlap.height > TOL) {
          pushIssue(
            errors,
            'back-content-in-bottom-safe',
            '.content',
            'Back content overlaps the protected bottom strip.',
            safeOverlap
          );
        }
      }

      if (stickerEls.length && gutterRect) {
        const gutterRight = gutterRect.right;
        stickerEls.forEach((el, index) => {
          const r = rectOf(el);
          if (!r) return;
          if (r.right > gutterRight + TOL) {
            pushIssue(
              errors,
              'back-sticker-crosses-gutter',
              `.stickers .sticker:nth-of-type(${index + 1})`,
              'Back sticker crosses the gutter divider.',
              { rightOverflow: round(r.right - gutterRight) }
            );
          }
          const topOverlap = overlap(r, topRect);
          if (topOverlap.width > TOL && topOverlap.height > TOL) {
            pushIssue(
              errors,
              'back-sticker-in-top-zone',
              `.stickers .sticker:nth-of-type(${index + 1})`,
              'Back sticker overlaps the reserved top-left custom zone.',
              topOverlap
            );
          }
          const bottomOverlap = overlap(r, bottomRect);
          if (bottomOverlap.width > TOL && bottomOverlap.height > TOL) {
            pushIssue(
              errors,
              'back-sticker-in-bottom-zone',
              `.stickers .sticker:nth-of-type(${index + 1})`,
              'Back sticker overlaps the reserved bottom-left custom zone.',
              bottomOverlap
            );
          }
        });
      }

      if (!stickerGutter) {
        pushIssue(warnings, 'no-gutter-layout', '.sticker-gutter', 'Back does not use the left-gutter layout; gutter-specific checks were skipped.');
      }
    }

    return {
      errors,
      warnings,
      metrics: {
        card: cardRect,
        content: contentRect,
        topZone: topRect,
        bottomZone: bottomRect,
        bottomSafe: bottomSafeRect,
        stickerGutter: gutterRect,
      },
    };
  }, {
    side,
    frontSelectors: FRONT_CANDIDATE_SELECTORS,
  });

  return {
    slug,
    side,
    url,
    ...details,
  };
}

async function maybeSaveScreenshot(page, dir, result) {
  if (!result.errors.length && !result.warnings.length) return null;
  await ensureDir(dir);
  const filePath = path.join(dir, `${result.slug}-${result.side}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

function printPlain(results, baseUrl) {
  console.log(`Visual lint results (${baseUrl})`);
  console.log('');
  for (const result of results) {
    const status = result.errors.length ? 'ERROR' : result.warnings.length ? 'WARN' : 'OK';
    console.log(`${status} ${result.slug} ${result.side} — ${summarizeIssues(result)}`);
    for (const issue of result.errors) {
      console.log(`  error  [${issue.code}] ${issue.label}: ${issue.message}`);
    }
    for (const issue of result.warnings) {
      console.log(`  warn   [${issue.code}] ${issue.label}: ${issue.message}`);
    }
    if (result.screenshotPath) {
      console.log(`  screenshot: ${result.screenshotPath}`);
    }
  }

  const errorCount = results.reduce((sum, r) => sum + r.errors.length, 0);
  const warningCount = results.reduce((sum, r) => sum + r.warnings.length, 0);
  console.log('');
  console.log(`Summary: ${results.length} side(s), ${errorCount} error(s), ${warningCount} warning(s)`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const normalizedSide = normalizeSide(options.side);
  const server = await ensureServer(options.baseUrl);
  let browser;

  try {
    const cards = await fetchJson(`${options.baseUrl}/api/cards`, 5000);
    const selectedCards = filterCards(cards, options.cards);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1400, height: 2200 },
      deviceScaleFactor: 2,
    });

    const results = [];

    for (const card of selectedCards) {
      const sides = [];
      if ((normalizedSide === 'front' || normalizedSide === 'both') && card.hasFront) sides.push('front');
      if ((normalizedSide === 'back' || normalizedSide === 'both') && card.hasBack) sides.push('back');

      for (const side of sides) {
        const page = await context.newPage();
        const result = await lintSide(page, options.baseUrl, card.slug, side);
        result.screenshotPath = options.screenshots
          ? await maybeSaveScreenshot(page, options.screenshotsDir, result)
          : null;
        results.push(result);
        await page.close();
      }
    }

    const errorCount = results.reduce((sum, r) => sum + r.errors.length, 0);
    const warningCount = results.reduce((sum, r) => sum + r.warnings.length, 0);

    if (options.json) {
      console.log(JSON.stringify({
        baseUrl: options.baseUrl,
        checkedSides: results.length,
        errors: errorCount,
        warnings: warningCount,
        results,
      }, null, 2));
    } else {
      printPlain(results, options.baseUrl);
    }

    await context.close();
    await browser.close();

    if (errorCount > 0 || (options.failOnWarn && warningCount > 0)) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) {
      try { await browser.close(); } catch {}
    }
    if (server.child) {
      server.child.kill('SIGTERM');
    }
  }
}

main().catch(error => {
  console.error(error?.message || error);
  process.exit(1);
});
