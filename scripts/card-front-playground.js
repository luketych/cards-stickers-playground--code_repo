const cardFrame = document.querySelector('#card-frame');
const cardSelect = document.querySelector('#card-select');
const presetSelect = document.querySelector('#preset-select');
const tagsList = document.querySelector('#tags-list');
const stickersList = document.querySelector('#stickers-list');
const captionsList = document.querySelector('#captions-list');
const stateOutput = document.querySelector('#state-output');
const addTagBtn = document.querySelector('#add-tag');
const copyStateBtn = document.querySelector('#copy-state');
const imageControlsList = document.querySelector('#image-controls-list');
const sideSwitcher = document.querySelector('.side-switcher');
const frontViewBtn = document.querySelector('#front-view-btn');
const backViewBtn = document.querySelector('#back-view-btn');
const screenViewBtn = document.querySelector('#screen-view-btn');
const printModeBtn = document.querySelector('#print-mode-btn');
const printSheetBtn = document.querySelector('#print-sheet-btn');
const sideWarning = document.querySelector('#side-warning');
const printModeNote = document.querySelector('#print-mode-note');
const previewCardArea = document.querySelector('.preview-card-area');
const previewLoading = document.querySelector('#preview-loading');
const screenZoomControls = document.querySelector('#screen-zoom-controls');
const screenPreviewShell = document.querySelector('#screen-preview-shell');
const zoomOutBtn = document.querySelector('#zoom-out-btn');
const zoomInBtn = document.querySelector('#zoom-in-btn');
const zoomOutLargeBtn = document.querySelector('#zoom-out-large-btn');
const zoomInLargeBtn = document.querySelector('#zoom-in-large-btn');
const zoomOutHundredBtn = document.querySelector('#zoom-out-hundred-btn');
const zoomInHundredBtn = document.querySelector('#zoom-in-hundred-btn');
const zoomLevelOutput = document.querySelector('#zoom-level');
const printSheet = document.querySelector('#print-sheet');
const printFrontFrame = document.querySelector('#print-front-frame');
const printBackFrame = document.querySelector('#print-back-frame');
const printFrontPlaceholder = document.querySelector('#print-front-placeholder');
const printBackPlaceholder = document.querySelector('#print-back-placeholder');
let selectedFigureIndex = null;
let figureControlPanels = [];
let imageGroups = [];
let frameKeyHandlerAttached = false;
let manifest = [];
let currentSide = 'front';
let previewMode = 'screen';
let screenZoom = 1;
let loadCycleId = 0;
let expectedFrameUrl = null;
let loadWatchdogId = null;
const debugTransitions = new URLSearchParams(window.location.search).get('debug') === 'transitions';

function pxToIn(px) { return px / 96; }
function inToPx(input) { return Number(input) * 96; }
function logTransition(...args) { if (debugTransitions) console.log('[playground]', ...args); }

function parseTranslateInches(transformValue) {
  if (!transformValue || transformValue === 'none') return { x: 0, y: 0 };
  const m2d = transformValue.match(/^matrix\((.+)\)$/);
  if (m2d) {
    const parts = m2d[1].split(',').map(v => parseFloat(v.trim()));
    return { x: pxToIn(parts[4] || 0), y: pxToIn(parts[5] || 0) };
  }
  const m3d = transformValue.match(/^matrix3d\((.+)\)$/);
  if (m3d) {
    const parts = m3d[1].split(',').map(v => parseFloat(v.trim()));
    return { x: pxToIn(parts[12] || 0), y: pxToIn(parts[13] || 0) };
  }
  const tx = /translateX?\(([-0-9.]+)px\)/.exec(transformValue);
  const ty = /translateY\(([-0-9.]+)px\)/.exec(transformValue);
  return {
    x: pxToIn(tx ? parseFloat(tx[1]) : 0),
    y: pxToIn(ty ? parseFloat(ty[1]) : 0),
  };
}

function parseInsetBorderFromBoxShadow(boxShadowValue) {
  if (!boxShadowValue || boxShadowValue === 'none') return { width: 0, color: 'rgba(49,68,93,0.18)' };
  const m = boxShadowValue.match(/inset\s+0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+([0-9.]+)px\s+(rgba?\([^)]*\))/i);
  if (!m) return { width: 0, color: 'rgba(49,68,93,0.18)' };
  return { width: pxToIn(parseFloat(m[1] || '0')), color: m[2] };
}

function parseOutline(style) {
  return {
    width: pxToIn(parseFloat(style.outlineWidth || '0')),
    color: style.outlineColor || 'rgba(49,68,93,0.18)'
  };
}

const staticControls = {
  pad: 'in',
  'title-size': 'in',
  'meta-gap': 'in',
  'gallery-gap': 'in',
  'caption-size': 'in',
  'sticker-size': 'in',
  'tag-size': 'in',
  'tag-gap': 'in',
  'sticker-gap': 'in',
};

const presets = {
  balanced: {
    pad: 0.125, 'title-size': 0.125, 'meta-gap': 0.028, 'gallery-gap': 0.04, 'caption-size': 0.064,
    'sticker-size': 0.19, 'tag-size': 0.06, 'tag-gap': 0.03, 'sticker-gap': 0.024,
  },
  collage: {
    pad: 0.118, 'title-size': 0.122, 'meta-gap': 0.024, 'gallery-gap': 0.022, 'caption-size': 0.061,
    'sticker-size': 0.18, 'tag-size': 0.058, 'tag-gap': 0.022, 'sticker-gap': 0.02,
  },
  editorial: {
    pad: 0.14, 'title-size': 0.132, 'meta-gap': 0.03, 'gallery-gap': 0.05, 'caption-size': 0.062,
    'sticker-size': 0.17, 'tag-size': 0.059, 'tag-gap': 0.028, 'sticker-gap': 0.022,
  }
};

function getCardDoc() { return cardFrame.contentDocument; }
function getFrameWindow() { return cardFrame.contentWindow; }
function q(selector) { return getCardDoc()?.querySelector(selector) || null; }
function qa(selector) { return [...(getCardDoc()?.querySelectorAll(selector) || [])]; }
function inch(v) { return `${v}in`; }

function decimalPlacesFromStep(stepValue) {
  const step = String(stepValue ?? '1');
  if (!step.includes('.')) return 0;
  return step.split('.')[1].replace(/0+$/, '').length;
}

function fmt(value, unit, input = null) {
  const decimals = input ? decimalPlacesFromStep(input.step) : (unit === 'ratio' ? 2 : 3);
  const rounded = Number(value).toFixed(decimals);
  return unit === 'ratio' ? rounded : `${rounded}${unit}`;
}

function normalizeControlValue(input, rawValue) {
  const parsed = Number(String(rawValue).replace(/[^0-9.+-]/g, ''));
  if (!Number.isFinite(parsed)) return Number(input.value || 0);
  const decimals = decimalPlacesFromStep(input.step);
  const rounded = Number(parsed.toFixed(decimals));
  const currentMin = Number(input.min);
  const currentMax = Number(input.max);
  if (Number.isFinite(currentMin) && rounded < currentMin) input.min = String(rounded);
  if (Number.isFinite(currentMax) && rounded > currentMax) input.max = String(rounded);
  return rounded;
}

function getManifest() { return manifest; }
function getRouteInfo() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  const slug = parts[0] || '';
  const params = new URLSearchParams(window.location.search);
  const side = params.get('side') === 'back' ? 'back' : 'front';
  const mode = params.get('mode') === 'print' ? 'print' : 'screen';
  return { slug, side, mode };
}

function getRouteSlug() {
  return getRouteInfo().slug;
}

function getRouteSide() {
  return getRouteInfo().side;
}

function getRouteMode() {
  return getRouteInfo().mode;
}

function setRouteState(slug, side, mode = previewMode) {
  const nextPath = !slug ? '/' : `/${slug}`;
  const params = new URLSearchParams();
  if (side === 'back') params.set('side', 'back');
  if (mode === 'print') params.set('mode', 'print');
  const nextQuery = params.toString();
  const next = nextQuery ? `${nextPath}?${nextQuery}` : nextPath;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current !== next) window.history.replaceState({}, '', next);
}

function getSelectedCardEntry() {
  return getManifest().find(card => card.slug === cardSelect.value) || getManifest()[0] || null;
}

function populateCardSelect() {
  const cards = getManifest();
  const routeSlug = getRouteSlug();
  cardSelect.innerHTML = cards.map(card => `<option value="${card.slug}">${card.label}</option>`).join('');
  if (!cards.length) return;
  const initial = cards.find(card => card.slug === routeSlug) || cards[0];
  cardSelect.value = initial.slug;
  currentSide = getRouteSide();
  previewMode = getRouteMode();
}

async function fetchManifest() {
  const response = await fetch('/api/cards');
  if (!response.ok) throw new Error(`Failed to load card manifest: ${response.status}`);
  manifest = await response.json();
}

function setPreviewLoading(isLoading, message = 'Loading card…') {
  const shouldShow = isLoading && previewMode !== 'print';
  logTransition('preview-loading', { isLoading: shouldShow, message, cycle: loadCycleId, previewMode });
  cardFrame.classList.toggle('is-loading', shouldShow);
  previewLoading.hidden = !shouldShow;
  previewLoading.style.display = shouldShow ? 'flex' : 'none';
  previewLoading.setAttribute('aria-hidden', String(!shouldShow));
  previewLoading.textContent = message;
}

function resizeFrameToDocument(frame) {
  const doc = frame?.contentDocument;
  const win = frame?.contentWindow;
  if (!doc || !win) return false;

  const card = doc.querySelector('.card');
  const bodyStyle = win.getComputedStyle(doc.body);
  const padX = (parseFloat(bodyStyle.paddingLeft || '0') + parseFloat(bodyStyle.paddingRight || '0')) || 0;
  const padY = (parseFloat(bodyStyle.paddingTop || '0') + parseFloat(bodyStyle.paddingBottom || '0')) || 0;

  if (card) {
    const rect = card.getBoundingClientRect();
    const width = Math.ceil(rect.width + padX);
    const height = Math.ceil(rect.height + padY);
    frame.dataset.baseWidth = String(width);
    frame.dataset.baseHeight = String(height);
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    if (frame === cardFrame) applyScreenZoom();
    return true;
  }

  const root = doc.documentElement;
  const width = Math.ceil(root?.scrollWidth || doc.body?.scrollWidth || frame.clientWidth);
  const height = Math.ceil(root?.scrollHeight || doc.body?.scrollHeight || frame.clientHeight);
  frame.dataset.baseWidth = String(width);
  frame.dataset.baseHeight = String(height);
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  if (frame === cardFrame) applyScreenZoom();
  return true;
}

function normalizeScreenZoom(nextZoom) {
  return Math.max(0.5, Math.min(3, Number(nextZoom.toFixed(2))));
}

function normalizeZoomPercent(rawValue) {
  const parsed = Number(String(rawValue).replace(/[^0-9.+-]/g, ''));
  if (!Number.isFinite(parsed)) return Math.round(screenZoom * 100);
  return Math.max(50, Math.min(300, parsed));
}

function renderZoomOutput(percent) {
  const text = `${Math.round(percent)}%`;
  zoomLevelOutput.value = text;
  zoomLevelOutput.textContent = text;
}

function wireZoomEditableOutput() {
  zoomLevelOutput.setAttribute('tabindex', '0');
  zoomLevelOutput.classList.add('editable-output');

  const startEditing = () => {
    if (zoomLevelOutput.querySelector('input')) return;
    const editor = document.createElement('input');
    editor.type = 'text';
    editor.value = String(Math.round(screenZoom * 100));
    editor.className = 'inline-output-editor';
    zoomLevelOutput.value = '';
    zoomLevelOutput.textContent = '';
    zoomLevelOutput.appendChild(editor);
    editor.focus();
    editor.select();

    let finished = false;
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      const rawValue = editor.value;
      if (zoomLevelOutput.contains(editor)) editor.remove();
      if (commit) {
        const normalizedPercent = normalizeZoomPercent(rawValue);
        setScreenZoom(normalizedPercent / 100);
        renderZoomOutput(normalizedPercent);
      } else {
        applyScreenZoom();
        renderZoomOutput(screenZoom * 100);
      }
    };

    editor.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finish(true); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    editor.addEventListener('blur', () => finish(true));
  };

  zoomLevelOutput.addEventListener('click', startEditing);
  zoomLevelOutput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      startEditing();
    }
  });
}

function applyScreenZoom() {
  const baseWidth = Number(cardFrame.dataset.baseWidth || 0);
  const baseHeight = Number(cardFrame.dataset.baseHeight || 0);
  const isScreenMode = previewMode === 'screen';
  const visualScale = screenZoom;
  screenZoomControls.hidden = !isScreenMode;
  if (!zoomLevelOutput.querySelector('input')) renderZoomOutput(screenZoom * 100);
  if (!baseWidth || !baseHeight) return;

  if (!isScreenMode) {
    screenPreviewShell.style.width = `${baseWidth}px`;
    screenPreviewShell.style.height = `${baseHeight}px`;
    cardFrame.style.transform = 'scale(1)';
    return;
  }

  screenPreviewShell.style.width = `${Math.ceil(baseWidth * visualScale)}px`;
  screenPreviewShell.style.height = `${Math.ceil(baseHeight * visualScale)}px`;
  cardFrame.style.transform = `scale(${visualScale})`;
}

function setScreenZoom(nextZoom) {
  screenZoom = normalizeScreenZoom(nextZoom);
  applyScreenZoom();
}

function clearDynamicPanels() {
  imageControlsList.innerHTML = '';
  stickersList.innerHTML = '';
  tagsList.innerHTML = '';
  captionsList.innerHTML = '';
  figureControlPanels = [];
  imageGroups = [];
  selectedFigureIndex = null;
}

function showImagePlaceholder(message) {
  imageControlsList.innerHTML = `<div class="subpanel placeholder-subpanel">${message}</div>`;
  figureControlPanels = [];
}

function setOptionalPrintFrame(frame, placeholder, url, missingMessage) {
  if (!url) {
    frame.hidden = true;
    frame.src = 'about:blank';
    frame.style.width = '';
    frame.style.height = '';
    placeholder.hidden = false;
    placeholder.textContent = missingMessage;
    return;
  }

  placeholder.hidden = true;
  frame.hidden = false;
  const currentHref = frame.contentWindow?.location?.href || '';
  if (!currentHref || (!currentHref.endsWith(url) && !currentHref.includes(url))) {
    frame.src = url;
  } else {
    resizeFrameToDocument(frame);
  }
}

function loadPrintSheet(entry = getSelectedCardEntry()) {
  if (!entry) return;
  setOptionalPrintFrame(printFrontFrame, printFrontPlaceholder, entry.frontUrl, 'Front card not available for this card.');
  setOptionalPrintFrame(printBackFrame, printBackPlaceholder, entry.backUrl, 'Back card not available for this card.');
}

function updatePreviewModeUI(entry = getSelectedCardEntry()) {
  const isPrintMode = previewMode === 'print';
  previewCardArea.classList.toggle('is-print-mode', isPrintMode);
  sideSwitcher.hidden = isPrintMode;
  cardFrame.hidden = isPrintMode;
  printSheet.hidden = !isPrintMode;
  printModeNote.hidden = !isPrintMode;
  printSheetBtn.hidden = !isPrintMode;
  screenViewBtn.classList.toggle('is-active', !isPrintMode);
  printModeBtn.classList.toggle('is-active', isPrintMode);
  if (isPrintMode) loadPrintSheet(entry);
  applyScreenZoom();
  updateSideUI(entry);
}

function setPreviewMode(mode) {
  previewMode = mode === 'print' ? 'print' : 'screen';
  const entry = getSelectedCardEntry();
  updatePreviewModeUI(entry);
  if (entry) setRouteState(entry.slug, currentSide, previewMode);
  setPreviewLoading(false);
}

function clearLoadWatchdog() {
  if (loadWatchdogId) {
    clearTimeout(loadWatchdogId);
    loadWatchdogId = null;
  }
}

function startLoadWatchdog(cycleId, entry) {
  clearLoadWatchdog();
  loadWatchdogId = setTimeout(() => {
    if (cycleId !== loadCycleId) return;
    logTransition('load-watchdog:timeout', { cycleId, expectedFrameUrl, slug: entry?.slug, side: currentSide });
    showImagePlaceholder('Card load timed out. Try reloading once; if it repeats, check the console with ?debug=transitions.');
    stateOutput.textContent = JSON.stringify({
      card: entry?.slug || null,
      side: currentSide,
      status: 'timeout',
      expectedFrameUrl
    }, null, 2);
    setPreviewLoading(false);
  }, 4000);
}

function makeOutputEditable(input, output, unit) {
  output.setAttribute('tabindex', '0');
  output.classList.add('editable-output');

  const startEditing = () => {
    if (output.querySelector('input')) return;
    const editor = document.createElement('input');
    editor.type = 'text';
    editor.value = String(input.value);
    editor.className = 'inline-output-editor';
    output.textContent = '';
    output.appendChild(editor);
    editor.focus();
    editor.select();

    const finish = (commit) => {
      if (!editor.isConnected) return;
      if (commit) {
        const normalized = normalizeControlValue(input, editor.value);
        input.value = String(normalized);
        updateOutputs();
        applyControls();
      } else {
        updateOutputs();
      }
    };

    editor.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    editor.addEventListener('blur', () => finish(true));
  };

  output.addEventListener('click', startEditing);
  output.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      startEditing();
    }
  });
}

function wireStaticEditableOutputs() {
  Object.entries(staticControls).forEach(([id, unit]) => {
    const input = document.getElementById(id);
    const output = document.querySelector(`output[for="${id}"]`);
    if (!input || !output) return;
    makeOutputEditable(input, output, unit);
  });
}

function updateOutputs() {
  Object.entries(staticControls).forEach(([id, unit]) => {
    const input = document.getElementById(id);
    const output = document.querySelector(`output[for="${id}"]`);
    if (input && output && !output.querySelector('input')) output.textContent = fmt(input.value, unit, input);
  });

  imageGroups.forEach(group => {
    Object.entries(group.controls).forEach(([, meta]) => {
      if (!meta.output) return;
      if (!meta.output.querySelector('input')) meta.output.textContent = fmt(meta.input.value, meta.unit, meta.input);
    });
  });
}

function detectImageGroups() {
  const doc = getCardDoc();
  const win = getFrameWindow();
  const card = q('.card');
  if (!doc || !win || !card) return [];
  const cardRect = card.getBoundingClientRect();
  const imgs = qa('.content img').filter(img => !img.closest('.stickers'));

  return imgs.map((img, i) => {
    const groupEl = img.closest('.figure, .alt-mini, .hero-main, .hero-overlay') || img.parentElement;
    const sizeEl = groupEl.querySelector('.image-wrap, .alt-card') || groupEl;
    const label = groupEl.querySelector('.title, figcaption, .alt-caption')?.textContent?.trim() || `Image ${i + 1}`;
    const groupRect = groupEl.getBoundingClientRect();
    const sizeRect = sizeEl.getBoundingClientRect();
    const sizeStyle = win.getComputedStyle(sizeEl);
    const groupTranslate = parseTranslateInches(win.getComputedStyle(groupEl).transform);
    const imgTranslate = parseTranslateInches(win.getComputedStyle(img).transform);
    const insetBorder = parseInsetBorderFromBoxShadow(sizeStyle.boxShadow);
    const outline = parseOutline(sizeStyle);

    return {
      index: i + 1,
      label: `Image ${i + 1}`,
      detail: label,
      groupEl,
      sizeEl,
      img,
      baseline: {
        height: pxToIn(sizeRect.height),
        scale: 1,
        groupX: pxToIn(groupRect.left - cardRect.left),
        groupY: pxToIn(groupRect.top - cardRect.top),
        imgX: imgTranslate.x,
        imgY: imgTranslate.y,
        groupTranslateX: groupTranslate.x,
        groupTranslateY: groupTranslate.y,
        backgroundColor: sizeStyle.backgroundColor,
        borderColor: outline.width > 0 ? outline.color : (insetBorder.width > 0 ? insetBorder.color : sizeStyle.borderTopColor),
        borderWidth: outline.width > 0 ? outline.width : (insetBorder.width > 0 ? insetBorder.width : pxToIn(parseFloat(sizeStyle.borderTopWidth || '0'))),
        borderRadius: pxToIn(parseFloat(sizeStyle.borderTopLeftRadius || '0')),
      },
      controls: {}
    };
  });
}

function createSlider(id, label, min, max, step, value, unit) {
  const wrap = document.createElement('label');
  wrap.innerHTML = `<span>${label}</span><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" /><output for="${id}"></output>`;
  const input = wrap.querySelector('input');
  const output = wrap.querySelector('output');
  makeOutputEditable(input, output, unit);
  return { wrap, input, output, unit };
}

function rebuildImageControls() {
  imageControlsList.innerHTML = '';
  imageGroups = detectImageGroups();

  if (!imageGroups.length) {
    showImagePlaceholder(currentSide === 'back'
      ? 'No image groups detected on this side.'
      : 'No image groups detected for this card.');
    updateOutputs();
    return;
  }

  imageGroups.forEach(group => {
    const panel = document.createElement('div');
    panel.className = 'subpanel compact-subpanel figure-controls';
    panel.dataset.figure = String(group.index);
    panel.innerHTML = `
      <div class="figure-controls-head">
        <div>
          <h3>${group.label}</h3>
          <div class="figure-note">${group.detail}</div>
        </div>
        <button type="button" class="flash-figure" data-figure="${group.index}">Flash</button>
      </div>
    `;

    const b = group.baseline;
    const defaults = [
      ['height', 'Height', 0.2, 3.2, 0.01, b.height || 1.0, 'in'],
      ['scale', 'Scale', 0.1, 2.0, 0.01, b.scale || 1.0, 'ratio'],
      ['img-x', 'Image X offset', -0.8, 0.8, 0.005, 0, 'in'],
      ['img-y', 'Image Y offset', -0.8, 0.8, 0.005, 0, 'in'],
      ['group-x', 'Group X offset', -2.2, 2.2, 0.01, 0, 'in'],
      ['group-y', 'Group Y offset', -3.2, 3.2, 0.01, 0, 'in'],
      ['border-width', 'Border width', 0, 0.08, 0.002, b.borderWidth || 0, 'in'],
      ['border-radius', 'Border radius', 0, 0.3, 0.005, b.borderRadius || 0, 'in'],
    ];

    defaults.forEach(([key, label, min, max, step, value, unit]) => {
      const id = `img${group.index}-${key}`;
      const slider = createSlider(id, label, min, max, step, value, unit);
      panel.appendChild(slider.wrap);
      group.controls[key] = slider;
      slider.input.addEventListener('input', () => { updateOutputs(); applyControls(); });
    });

    const bgOn = !/rgba?\([^)]*,\s*0\)$/.test(group.baseline.backgroundColor || '') && group.baseline.backgroundColor !== 'transparent';
    const borderOn = (group.baseline.borderWidth || 0) > 0.0005;
    const toHex = (color, fallback) => {
      const m = color && color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return fallback;
      return '#' + [m[1], m[2], m[3]].map(v => Number(v).toString(16).padStart(2, '0')).join('');
    };
    const toggles = document.createElement('div');
    toggles.className = 'image-style-toggles';
    toggles.innerHTML = `
      <label class="toggle-chip"><input type="checkbox" class="bg-toggle" ${bgOn ? 'checked' : ''}> <span>bg</span></label>
      <label class="toggle-chip"><input type="checkbox" class="border-toggle" ${borderOn ? 'checked' : ''}> <span>border</span></label>
      <label class="compact-inline-color">bg <input type="color" class="bg-color" value="${toHex(group.baseline.backgroundColor, '#ffffff')}"></label>
      <label class="compact-inline-color">bd <input type="color" class="border-color" value="${toHex(group.baseline.borderColor, '#31445d')}"></label>
    `;
    panel.appendChild(toggles);

    group.controls['bg-toggle'] = { input: toggles.querySelector('.bg-toggle'), unit: 'bool' };
    group.controls['border-toggle'] = { input: toggles.querySelector('.border-toggle'), unit: 'bool' };
    group.controls['bg-color'] = { input: toggles.querySelector('.bg-color'), unit: 'color' };
    group.controls['border-color'] = { input: toggles.querySelector('.border-color'), unit: 'color' };

    ['bg-toggle','border-toggle','bg-color','border-color'].forEach(key => {
      group.controls[key].input.addEventListener('input', () => applyControls());
    });

    panel.querySelector('.flash-figure').addEventListener('click', () => flashFigure(group.index));
    panel.addEventListener('click', () => setSelectedFigure(group.index));
    imageControlsList.appendChild(panel);
  });

  figureControlPanels = [...document.querySelectorAll('.figure-controls')];
  updateOutputs();
}

function setSelectedFigure(index) {
  selectedFigureIndex = index;
  imageGroups.forEach(group => group.groupEl.classList.toggle('is-selected', group.index === index));
  figureControlPanels.forEach(panel => panel.classList.toggle('is-selected-control', Number(panel.dataset.figure) === index));
}

function nudgeSelectedFigure(dx, dy) {
  const group = imageGroups.find(g => g.index === selectedFigureIndex);
  if (!group) return;
  const xInput = group.controls['group-x'].input;
  const yInput = group.controls['group-y'].input;
  xInput.value = String(normalizeControlValue(xInput, Number(xInput.value) + dx * Number(xInput.step || 0.01)));
  yInput.value = String(normalizeControlValue(yInput, Number(yInput.value) + dy * Number(yInput.step || 0.01)));
  updateOutputs();
  applyControls();
}

function nudgeSelectedImageScale(dir) {
  const group = imageGroups.find(g => g.index === selectedFigureIndex);
  if (!group) return;
  const scaleInput = group.controls['scale'].input;
  const step = Number(scaleInput.step || 0.01);
  scaleInput.value = String(normalizeControlValue(scaleInput, Number(scaleInput.value) + dir * step));
  updateOutputs();
  applyControls();
}

function flashFigure(index) {
  const group = imageGroups.find(g => g.index === index);
  if (!group) return;
  setSelectedFigure(index);
  group.groupEl.classList.remove('is-flashing');
  void group.groupEl.offsetWidth;
  group.groupEl.classList.add('is-flashing');
  setTimeout(() => group.groupEl.classList.remove('is-flashing'), 320);
}

function applyControls() {
  const doc = getCardDoc();
  const win = getFrameWindow();
  if (!doc || !win) return;

  const shouldApplyFrontControls = currentSide === 'front';
  if (shouldApplyFrontControls) {
    doc.documentElement.style.setProperty('--pad', inch(document.getElementById('pad').value));
    const title = q('.title');
    const metaRow = q('.meta-row');
    const gallery = q('.gallery');
    const tags = q('.tags');
    const stickers = q('.stickers');
    if (title) title.style.fontSize = inch(document.getElementById('title-size').value);
    if (metaRow) metaRow.style.gap = inch(document.getElementById('meta-gap').value);
    if (gallery) gallery.style.gap = inch(document.getElementById('gallery-gap').value);
    qa('.caption').forEach(c => c.style.fontSize = inch(document.getElementById('caption-size').value));
    if (tags) tags.style.gap = inch(document.getElementById('tag-gap').value);
    if (stickers) stickers.style.gap = inch(document.getElementById('sticker-gap').value);
    qa('.sticker').forEach(s => {
      s.style.width = inch(document.getElementById('sticker-size').value);
      s.style.height = inch(document.getElementById('sticker-size').value);
    });
    qa('.tag').forEach(t => t.style.fontSize = inch(document.getElementById('tag-size').value));

    imageGroups.forEach(group => {
      const c = group.controls;
      const b = group.baseline;
      group.sizeEl.style.height = inch(c.height.input.value);
      const imgX = b.imgX + Number(c['img-x'].input.value || 0);
      const imgY = b.imgY + Number(c['img-y'].input.value || 0);
      const groupX = b.groupTranslateX + Number(c['group-x'].input.value || 0);
      const groupY = b.groupTranslateY + Number(c['group-y'].input.value || 0);
      const scale = Number(c.scale.input.value || 1);
      group.img.style.transformOrigin = 'center center';
      group.img.style.transform = `translate(${imgX}in, ${imgY}in) scale(${scale})`;
      group.groupEl.style.transform = `translate(${groupX}in, ${groupY}in)`;
      group.sizeEl.style.background = c['bg-toggle'].input.checked ? c['bg-color'].input.value : 'transparent';
      group.sizeEl.style.borderStyle = 'none';
      group.sizeEl.style.borderWidth = '0';
      group.sizeEl.style.borderColor = 'transparent';
      group.sizeEl.style.boxShadow = 'none';
      group.sizeEl.style.outline = c['border-toggle'].input.checked
        ? `${inch(c['border-width'].input.value)} solid ${c['border-color'].input.value}`
        : 'none';
      group.sizeEl.style.outlineOffset = '0';
      group.sizeEl.style.borderRadius = inch(c['border-radius'].input.value || 0);
    });
  }

  resizeFrameToDocument(cardFrame);

  syncState();
}

function syncState() {
  const state = {
    card: cardSelect.value,
    side: currentSide,
    previewMode,
    preset: presetSelect.value,
    controls: Object.fromEntries(Object.keys(staticControls).map(id => [id, document.getElementById(id).value])),
    images: imageGroups.map(group => ({
      index: group.index,
      label: group.label,
      detail: group.detail,
      controls: Object.fromEntries(Object.entries(group.controls).map(([k, v]) => [k, v.input.type === 'checkbox' ? v.input.checked : v.input.value]))
    })),
    stickers: qa('.sticker').map((el, i) => ({ index: i + 1, visible: el.style.display !== 'none' })),
    tags: qa('.tag').map((el, i) => ({ index: i + 1, text: el.textContent.trim(), className: el.className, visible: el.style.display !== 'none' })),
    captions: qa('.caption').map((el, i) => ({ index: i + 1, text: el.textContent, visible: el.style.display !== 'none' }))
  };
  stateOutput.textContent = JSON.stringify(state, null, 2);
}

function buildStickerControls() {
  stickersList.innerHTML = '';
  qa('.sticker').forEach((sticker, index) => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `<div class="list-item-header"><strong>S${index + 1}</strong><label class="compact-row"><input type="checkbox" checked><span>show</span></label></div>`;
    const checkbox = item.querySelector('input');
    checkbox.checked = sticker.style.display !== 'none';
    checkbox.addEventListener('input', () => { sticker.style.display = checkbox.checked ? '' : 'none'; syncState(); });
    stickersList.appendChild(item);
  });
}

function buildTagControls() {
  tagsList.innerHTML = '';
  qa('.tag').forEach(tag => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `<div class="compact-row tag-row"><label class="compact-row inline-toggle"><input type="checkbox" checked><span>show</span></label><input type="text"><button type="button">Remove</button></div>`;
    const checkbox = item.querySelector('input[type="checkbox"]');
    const text = item.querySelector('input[type="text"]');
    const remove = item.querySelector('button');
    checkbox.checked = tag.style.display !== 'none';
    text.value = tag.textContent.trim();
    checkbox.addEventListener('input', () => { tag.style.display = checkbox.checked ? '' : 'none'; syncState(); });
    text.addEventListener('input', () => { tag.textContent = text.value; syncState(); });
    remove.addEventListener('click', () => { tag.remove(); buildTagControls(); syncState(); });
    tagsList.appendChild(item);
  });
}

function buildCaptionControls() {
  captionsList.innerHTML = '';
  qa('.caption').forEach(caption => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `<div class="compact-row caption-top-row"><label class="compact-row inline-toggle"><input type="checkbox" checked><span>show</span></label><select class="caption-align"><option value="left">left</option><option value="center" selected>center</option><option value="right">right</option></select></div><div class="compact-row caption-row"><textarea wrap="off"></textarea></div>`;
    const checkbox = item.querySelector('input[type="checkbox"]');
    const textarea = item.querySelector('textarea');
    const align = item.querySelector('.caption-align');
    checkbox.checked = caption.style.display !== 'none';
    textarea.value = caption.textContent;
    const computedAlign = caption.dataset.align || 'center';
    align.value = computedAlign;
    caption.style.textAlign = computedAlign;
    caption.style.justifySelf = computedAlign === 'center' ? 'center' : computedAlign === 'right' ? 'end' : 'start';
    checkbox.addEventListener('input', () => { caption.style.display = checkbox.checked ? '' : 'none'; syncState(); });
    textarea.addEventListener('input', () => { caption.textContent = textarea.value; syncState(); });
    align.addEventListener('change', () => {
      caption.dataset.align = align.value;
      caption.style.textAlign = align.value;
      caption.style.justifySelf = align.value === 'center' ? 'center' : align.value === 'right' ? 'end' : 'start';
      syncState();
    });
    captionsList.appendChild(item);
  });
}

function addTag() {
  const tags = q('.tags');
  if (!tags) return;
  const tag = getCardDoc().createElement('span');
  tag.className = 'tag slate';
  tag.textContent = 'new tag';
  tags.appendChild(tag);
  buildTagControls();
  applyControls();
}

function applyPreset(name) {
  const preset = presets[name];
  if (!preset) return;
  Object.entries(preset).forEach(([id, value]) => {
    const input = document.getElementById(id);
    if (input) input.value = value;
  });
  updateOutputs();
  applyControls();
}

function bindCardInteractions() {
  imageGroups.forEach(group => {
    group.groupEl.setAttribute('tabindex', '0');
    group.groupEl.style.cursor = 'pointer';
    group.groupEl.addEventListener('click', () => {
      setSelectedFigure(group.index);
      group.groupEl.focus();
    });
    group.groupEl.addEventListener('focus', () => setSelectedFigure(group.index));
  });

  if (!frameKeyHandlerAttached && getCardDoc()) {
    getCardDoc().addEventListener('keydown', handleArrowKeydown, true);
    frameKeyHandlerAttached = true;
  }
}

async function waitForFrameAssets(cycleId) {
  const doc = getCardDoc();
  if (!doc || cycleId !== loadCycleId) return false;
  logTransition('wait-assets:start', {
    cycleId,
    path: getFrameWindow()?.location?.pathname,
    title: doc.querySelector('.title')?.textContent?.trim() || null
  });
  const images = [...doc.images];
  await Promise.all(images.map(img => {
    if (img.complete) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }));
  if (doc.fonts?.ready) {
    try { await doc.fonts.ready; } catch {}
  }
  const ready = cycleId === loadCycleId;
  logTransition('wait-assets:end', {
    cycleId,
    ready,
    path: getFrameWindow()?.location?.pathname,
    title: doc.querySelector('.title')?.textContent?.trim() || null
  });
  return ready;
}

function hydrateCard() {
  const doc = getCardDoc();
  if (!doc || !doc.querySelector('.card')) return false;
  logTransition('hydrate:start', {
    cycle: loadCycleId,
    path: getFrameWindow()?.location?.pathname,
    title: doc.querySelector('.title')?.textContent?.trim() || null
  });
  rebuildImageControls();
  buildStickerControls();
  buildTagControls();
  buildCaptionControls();
  bindCardInteractions();
  applyPreset(presetSelect.value);
  if (imageGroups.length) setSelectedFigure(1);
  logTransition('hydrate:end', {
    cycle: loadCycleId,
    path: getFrameWindow()?.location?.pathname,
    title: doc.querySelector('.title')?.textContent?.trim() || null,
    imageGroups: imageGroups.length
  });
  clearLoadWatchdog();
  expectedFrameUrl = null;
  setPreviewLoading(false);
  return true;
}

async function hydrateCardWhenReady(cycleId) {
  const ready = await waitForFrameAssets(cycleId);
  if (!ready) {
    if (cycleId === loadCycleId) {
      clearLoadWatchdog();
      showImagePlaceholder('Card loading was interrupted.');
      setPreviewLoading(false);
    }
    return;
  }
  let tries = 0;
  const tick = () => {
    if (cycleId !== loadCycleId) return;
    if (hydrateCard()) return;
    tries += 1;
    if (tries < 40) setTimeout(tick, 100);
  };
  requestAnimationFrame(() => requestAnimationFrame(tick));
}

function updateSideUI(entry) {
  const hasFront = !!entry?.frontUrl;
  const hasBack = !!entry?.backUrl;
  frontViewBtn.disabled = !hasFront;
  backViewBtn.disabled = !hasBack;
  frontViewBtn.classList.toggle('is-active', currentSide === 'front');
  backViewBtn.classList.toggle('is-active', currentSide === 'back');

  let warning = '';
  if (previewMode === 'print') {
    if (!hasFront && !hasBack) warning = 'This card does not have a front or back available for Print Mode.';
    else if (!hasFront) warning = 'Front card is missing. Print Mode will show the back only.';
    else if (!hasBack) warning = 'Back card is missing. Print Mode will show the front only.';
  } else {
    if (currentSide === 'front' && !hasBack) warning = 'No back card exists for this card yet.';
    if (currentSide === 'back' && !hasFront) warning = 'No front card exists for this card yet.';
    if (currentSide === 'back' && !hasBack) warning = 'No back card exists for this card yet.';
  }
  sideWarning.hidden = !warning;
  sideWarning.textContent = warning;
}

function loadSelectedCard() {
  frameKeyHandlerAttached = false;
  loadCycleId += 1;
  const entry = getSelectedCardEntry();
  logTransition('load-selected-card', {
    cycle: loadCycleId,
    slug: entry?.slug || null,
    side: currentSide,
    previewMode,
    currentFramePath: getFrameWindow()?.location?.pathname || null
  });
  if (!entry) return;

  clearDynamicPanels();
  updateSideUI(entry);
  if (previewMode === 'print') loadPrintSheet(entry);
  setPreviewLoading(true, `Loading ${currentSide}…`);

  const targetUrl = currentSide === 'back' ? entry.backUrl : entry.frontUrl;
  if (!targetUrl) {
    expectedFrameUrl = null;
    clearLoadWatchdog();
    showImagePlaceholder('This side does not exist for the selected card.');
    setPreviewLoading(false);
    cardFrame.src = 'about:blank';
    setRouteState(entry.slug, currentSide, previewMode);
    stateOutput.textContent = JSON.stringify({
      card: entry.slug,
      side: currentSide,
      previewMode,
      warning: sideWarning.textContent || 'Requested card side is missing.'
    }, null, 2);
    return;
  }

  stateOutput.textContent = JSON.stringify({
    card: entry.slug,
    side: currentSide,
    previewMode,
    status: 'loading'
  }, null, 2);

  expectedFrameUrl = targetUrl;
  startLoadWatchdog(loadCycleId, entry);
  setRouteState(entry.slug, currentSide, previewMode);
  cardFrame.src = targetUrl;
}

function handleArrowKeydown(event) {
  const active = getCardDoc()?.activeElement || document.activeElement;
  const tag = active?.tagName;
  const isEditing = active?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'OUTPUT'].includes(tag);
  if (isEditing) return;

  if (event.shiftKey && (event.key === '+' || event.key === '=')) {
    event.preventDefault();
    nudgeSelectedImageScale(1);
    return;
  }
  if (event.shiftKey && (event.key === '-' || event.key === '_')) {
    event.preventDefault();
    nudgeSelectedImageScale(-1);
    return;
  }

  const mult = (event.shiftKey && event.metaKey) ? 10 : event.shiftKey ? 5 : 1;
  if (event.key === 'ArrowLeft') { event.preventDefault(); nudgeSelectedFigure(-mult, 0); }
  if (event.key === 'ArrowRight') { event.preventDefault(); nudgeSelectedFigure(mult, 0); }
  if (event.key === 'ArrowUp') { event.preventDefault(); nudgeSelectedFigure(0, -mult); }
  if (event.key === 'ArrowDown') { event.preventDefault(); nudgeSelectedFigure(0, mult); }
}

Object.keys(staticControls).forEach(id => {
  document.getElementById(id).addEventListener('input', () => { updateOutputs(); applyControls(); });
});

cardFrame.addEventListener('load', () => {
  const cycleId = loadCycleId;
  const href = getFrameWindow()?.location?.href || null;
  logTransition('iframe-load', {
    cycleId,
    href,
    expectedFrameUrl
  });
  if (!expectedFrameUrl && href === 'about:blank') return;
  if (expectedFrameUrl && href && !href.endsWith(expectedFrameUrl) && !href.includes(expectedFrameUrl)) {
    logTransition('iframe-load:unexpected-href', { cycleId, href, expectedFrameUrl });
  }
  hydrateCardWhenReady(cycleId);
});
[printFrontFrame, printBackFrame].forEach(frame => {
  frame.addEventListener('load', () => {
    requestAnimationFrame(() => resizeFrameToDocument(frame));
  });
});
cardSelect.addEventListener('change', loadSelectedCard);
frontViewBtn.addEventListener('click', () => {
  currentSide = 'front';
  loadSelectedCard();
});
backViewBtn.addEventListener('click', () => {
  currentSide = 'back';
  loadSelectedCard();
});
screenViewBtn.addEventListener('click', () => setPreviewMode('screen'));
printModeBtn.addEventListener('click', () => setPreviewMode('print'));
zoomOutBtn.addEventListener('click', () => setScreenZoom(screenZoom - 0.1));
zoomInBtn.addEventListener('click', () => setScreenZoom(screenZoom + 0.1));
zoomOutLargeBtn.addEventListener('click', () => setScreenZoom(screenZoom - 0.5));
zoomInLargeBtn.addEventListener('click', () => setScreenZoom(screenZoom + 0.5));
zoomOutHundredBtn.addEventListener('click', () => setScreenZoom(screenZoom - 1));
zoomInHundredBtn.addEventListener('click', () => setScreenZoom(screenZoom + 1));
printSheetBtn.addEventListener('click', () => window.print());
presetSelect.addEventListener('change', () => applyPreset(presetSelect.value));
addTagBtn.addEventListener('click', addTag);
copyStateBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(stateOutput.textContent);
  copyStateBtn.textContent = 'Copied';
  setTimeout(() => copyStateBtn.textContent = 'Copy JSON', 900);
});
document.addEventListener('keydown', handleArrowKeydown, true);

async function init() {
  wireStaticEditableOutputs();
  wireZoomEditableOutput();
  updateOutputs();
  try {
    await fetchManifest();
    populateCardSelect();
    updatePreviewModeUI(getSelectedCardEntry());
    loadSelectedCard();
  } catch (error) {
    console.error(error);
    stateOutput.textContent = JSON.stringify({ error: String(error.message || error) }, null, 2);
  }
}

init();
