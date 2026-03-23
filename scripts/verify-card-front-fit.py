#!/usr/bin/env python3
import re
import subprocess
import sys
from pathlib import Path


def read(path):
    return Path(path).read_text()


def parse_in(css, name, default=None):
    m = re.search(rf'{re.escape(name)}\s*:\s*([0-9.]+)in\s*;', css)
    if m:
        return float(m.group(1))
    return default


def parse_px(css, name, default=None):
    m = re.search(rf'{re.escape(name)}\s*:\s*([0-9.]+)px\s*;', css)
    if m:
        return float(m.group(1)) / 96.0
    return default


def block(css, selector):
    m = re.search(rf'{re.escape(selector)}\s*\{{(.*?)\}}', css, re.S)
    return m.group(1) if m else ''


def sips_size(path):
    out = subprocess.check_output(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', str(path)], text=True)
    w = int(re.search(r'pixelWidth:\s*(\d+)', out).group(1))
    h = int(re.search(r'pixelHeight:\s*(\d+)', out).group(1))
    return w, h


def estimate(folder):
    folder = Path(folder)
    css = read(folder / 'card-front.css')
    html = read(folder / 'card-front.html')

    card_h = parse_in(css, '--card-h', 3.5)
    pad = parse_in(css, '--pad', 0.11)
    bottom_safe = parse_in(css, '--bottom-safe', 0.16)
    content_h = card_h - pad - (pad + bottom_safe)

    title_css = block(css, '.title')
    title_fs = parse_in(title_css, 'font-size', 0.14)
    title_lh = parse_px(title_css, 'line-height', None)
    if title_lh is None:
        m = re.search(r'line-height\s*:\s*([0-9.]+)\s*;', title_css)
        title_lh = title_fs * float(m.group(1)) if m else title_fs
    title_mb = parse_in(title_css, 'margin-bottom', 0.02)
    title_h = title_lh + title_mb

    subtitle_h = 0
    if '<div class="subtitle">' in html:
        sub_css = block(css, '.subtitle')
        sub_fs = parse_in(sub_css, 'font-size', 0.07)
        m = re.search(r'line-height\s*:\s*([0-9.]+)\s*;', sub_css)
        sub_lh = sub_fs * float(m.group(1)) if m else sub_fs
        sub_mb = parse_in(sub_css, 'margin-bottom', 0.03)
        subtitle_h = sub_lh + sub_mb

    meta_row_h = 0
    if 'class="meta-row"' in html:
        meta_css = block(css, '.meta-row')
        meta_mb = parse_in(meta_css, 'margin-bottom', 0.04)
        sticker_css = block(css, '.sticker')
        sticker_w = parse_in(sticker_css, 'width', 0.19)
        sticker_pad = parse_in(sticker_css, 'padding', 0.018)
        sticker_h = sticker_w + (2 * sticker_pad)
        tag_css = block(css, '.tag')
        tag_fs = parse_in(tag_css, 'font-size', 0.06)
        m = re.search(r'padding\s*:\s*([0-9.]+)in\s+([0-9.]+)in\s*;', tag_css)
        tag_h = tag_fs + (2 * float(m.group(1))) if m else tag_fs + 0.05
        meta_row_h = max(sticker_h, tag_h) + meta_mb

    gallery_css = block(css, '.gallery')
    gallery_gap = parse_in(gallery_css, 'gap', 0.05)
    fig_css = block(css, '.figure')
    fig_gap = parse_in(fig_css, 'gap', 0.02)
    cap_css = block(css, '.caption')
    cap_fs = parse_in(cap_css, 'font-size', 0.064)
    m = re.search(r'line-height\s*:\s*([0-9.]+)\s*;', cap_css)
    cap_lh = cap_fs * float(m.group(1)) if m else cap_fs
    wrap_css = block(css, '.image-wrap')
    wrap_min_h = parse_in(wrap_css, 'min-height', 0.92)

    image_count = html.count('<figure class="figure')
    gallery_h = image_count * (wrap_min_h + fig_gap + cap_lh) + max(0, image_count - 1) * gallery_gap

    total = title_h + subtitle_h + meta_row_h + gallery_h
    print(f'Folder: {folder}')
    print(f'Available content height: {content_h:.3f}in')
    print(f'Estimated used height:     {total:.3f}in')
    print(f'Remaining:                 {content_h - total:.3f}in')
    if total > content_h:
        print('STATUS: OVERFLOW RISK')
        overflow = total - content_h
        per_image = overflow / max(1, image_count)
        print(f'Suggestion: reduce each image block by ~{per_image:.3f}in or reduce title/meta spacing.')
    else:
        print('STATUS: likely fits')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print('Usage: verify-card-front-fit.py <card-folder>')
        sys.exit(1)
    estimate(sys.argv[1])
