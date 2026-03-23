#!/usr/bin/env node
import { chromium } from 'playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

const input = process.argv[2];
if (!input) {
  console.error('Usage: verify-card-front-layout.mjs <html-file>');
  process.exit(1);
}

const htmlPath = path.resolve(input);
if (!fs.existsSync(htmlPath)) {
  console.error(`File not found: ${htmlPath}`);
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 2200 }, deviceScaleFactor: 2 });
await page.goto(pathToFileURL(htmlPath).href);
await page.waitForLoadState('networkidle');

const report = await page.evaluate(() => {
  const pxToIn = (px) => px / 96;
  const round = (n) => Math.round(n * 1000) / 1000;
  const sel = (s) => document.querySelector(s);
  const rectData = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      top: round(r.top),
      bottom: round(r.bottom),
      left: round(r.left),
      right: round(r.right),
      width: round(r.width),
      height: round(r.height),
      topIn: round(pxToIn(r.top)),
      bottomIn: round(pxToIn(r.bottom)),
      widthIn: round(pxToIn(r.width)),
      heightIn: round(pxToIn(r.height)),
    };
  };

  const card = sel('.card');
  const content = sel('.content');
  const title = sel('.title');
  const subtitle = sel('.subtitle');
  const metaRow = sel('.meta-row');
  const gallery = sel('.gallery');
  const figures = [...document.querySelectorAll('.figure')];
  const bottomSafe = sel('.bottom-safe-zone');
  const bottomRow = sel('.bottom-row');
  const notes = [];

  const cardRect = card.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  const safeTop = contentRect.top;
  const safeBottom = contentRect.bottom;

  const issues = [];
  const checkOverflow = (label, el, boundBottom = safeBottom) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > boundBottom + 0.5) {
      issues.push({
        type: 'overflow-bottom',
        label,
        overflowPx: round(r.bottom - boundBottom),
        overflowIn: round(pxToIn(r.bottom - boundBottom)),
      });
    }
  };

  const checkContained = (label, inner, outer) => {
    if (!inner || !outer) return;
    const a = inner.getBoundingClientRect();
    const b = outer.getBoundingClientRect();
    if (a.top < b.top - 0.5 || a.bottom > b.bottom + 0.5 || a.left < b.left - 0.5 || a.right > b.right + 0.5) {
      issues.push({
        type: 'clipping-risk',
        label,
        overflowPx: {
          top: round(Math.max(0, b.top - a.top)),
          bottom: round(Math.max(0, a.bottom - b.bottom)),
          left: round(Math.max(0, b.left - a.left)),
          right: round(Math.max(0, a.right - b.right)),
        },
        overflowIn: {
          top: round(pxToIn(Math.max(0, b.top - a.top))),
          bottom: round(pxToIn(Math.max(0, a.bottom - b.bottom))),
          left: round(pxToIn(Math.max(0, b.left - a.left))),
          right: round(pxToIn(Math.max(0, a.right - b.right))),
        }
      });
    }
  };

  const checkCardOverflow = (label, el) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > cardRect.bottom + 0.5) {
      issues.push({
        type: 'overflow-card-bottom',
        label,
        overflowPx: round(r.bottom - cardRect.bottom),
        overflowIn: round(pxToIn(r.bottom - cardRect.bottom)),
      });
    }
    if (r.right > cardRect.right + 0.5) {
      issues.push({
        type: 'overflow-card-right',
        label,
        overflowPx: round(r.right - cardRect.right),
        overflowIn: round(pxToIn(r.right - cardRect.right)),
      });
    }
  };

  [
    ['title', title, safeBottom],
    ['subtitle', subtitle, safeBottom],
    ['meta-row', metaRow, safeBottom],
    ['gallery', gallery, safeBottom],
    ['bottom-row', bottomRow, cardRect.bottom],
  ].forEach(([label, el, boundBottom]) => {
    checkOverflow(label, el, boundBottom);
    checkCardOverflow(label, el);
  });

  figures.forEach((fig, i) => {
    checkOverflow(`figure-${i+1}`, fig);
    checkCardOverflow(`figure-${i+1}`, fig);
    const imgWrap = fig.querySelector('.image-wrap');
    const img = fig.querySelector('img');
    const cap = fig.querySelector('.caption, figcaption');
    checkOverflow(`figure-${i+1}-image-wrap`, imgWrap);
    checkOverflow(`figure-${i+1}-caption`, cap);
    checkCardOverflow(`figure-${i+1}-image-wrap`, imgWrap);
    checkCardOverflow(`figure-${i+1}-caption`, cap);
    checkContained(`figure-${i+1}-image-in-wrap`, img, imgWrap);
  });

  const availableContentHeight = round(pxToIn(contentRect.height));
  const usedToGalleryBottom = gallery ? round(pxToIn(gallery.getBoundingClientRect().bottom - contentRect.top)) : null;

  const imageWrapHeights = figures
    .map(fig => fig.querySelector('.image-wrap'))
    .filter(Boolean)
    .map(el => el.getBoundingClientRect().height);
  if (imageWrapHeights.length >= 2) {
    const minH = Math.min(...imageWrapHeights);
    const maxH = Math.max(...imageWrapHeights);
    if (Math.abs(maxH - minH) < 2) {
      notes.push('All image blocks are nearly the same height. Consider adaptive sizing: larger for detailed images, smaller for simpler images.');
    }
  }

  const galleryRect = gallery?.getBoundingClientRect();
  if (galleryRect && safeBottom - galleryRect.bottom > 24) {
    notes.push('There is spare vertical room. Consider a collage-like layout or unequal image sizes rather than keeping all figures strictly uniform.');
  }

  if (issues.some(i => i.type === 'clipping-risk')) {
    notes.push('At least one image risks being clipped. Prefer reducing that image size before allowing any crop.');
  }

  return {
    fileTitle: document.title || '',
    card: rectData(card),
    content: rectData(content),
    title: rectData(title),
    subtitle: rectData(subtitle),
    metaRow: rectData(metaRow),
    gallery: rectData(gallery),
    bottomSafe: rectData(bottomSafe),
    bottomRow: rectData(bottomRow),
    figures: figures.map((fig, i) => ({
      index: i + 1,
      figure: rectData(fig),
      imageWrap: rectData(fig.querySelector('.image-wrap')),
      image: rectData(fig.querySelector('img')),
      caption: rectData(fig.querySelector('.caption, figcaption')),
    })),
    availableContentHeight,
    usedToGalleryBottom,
    issues,
    notes,
    ok: issues.length === 0,
  };
});

console.log(JSON.stringify(report, null, 2));
await browser.close();
