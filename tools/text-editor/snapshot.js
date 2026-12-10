// Scrawlify window snapshots: pick an area of a window (the whole window by default) and save it
// as a PNG or copy it as an image.
//
// The image is drawn by hand onto a canvas from the live page: the browser tells us where every
// word sits (Range.getClientRects), and we draw it there with the same computed font and color. So
// the PNG matches what you see, including the file's font, colors, zoom, wrapping, and scroll position.
// Textareas don't expose their layout, so they get an invisible copy with the same styles to measure.
(() => {
'use strict';

const MIN = 16;          // smallest crop, in CSS pixels
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
let active = null;       // { container, overlay, close }

// ---------- Crop overlay ----------

function open({ container, filename = 'snapshot', onClose }) {
    close();
    const overlay = document.createElement('div');
    overlay.className = 'snap-overlay';
    overlay.tabIndex = -1;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Snapshot: drag to choose an area, Enter to save as PNG, Escape to cancel');

    const box = document.createElement('div');
    box.className = 'snap-box';
    for (const dir of HANDLES) {
        const h = document.createElement('div');
        h.className = `snap-handle ${dir}`;
        h.dataset.dir = dir;
        box.append(h);
    }
    const size = document.createElement('div');
    size.className = 'snap-size';
    box.append(size);

    const bar = document.createElement('div');
    bar.className = 'snap-bar';
    const mkBtn = (label, title, fn, cls = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${cls}`.trim();
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
        return b;
    };
    const msg = document.createElement('span');
    msg.className = 'snap-msg';
    msg.setAttribute('aria-live', 'polite');
    const saveBtn = mkBtn('Save PNG', 'Save the selected area as a PNG (Enter)', () => save(), 'primary');
    const copyBtn = mkBtn('Copy', 'Copy the selected area as an image (Ctrl+C)', () => copy());
    bar.append(
        mkBtn('Whole window', 'Select the whole window', () => { r = full(); layout(); }),
        copyBtn, saveBtn,
        mkBtn('Cancel', 'Cancel (Esc)', () => close()),
        msg,
    );
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());

    overlay.append(box, bar);
    container.append(overlay);

    const W = () => overlay.clientWidth;
    const H = () => overlay.clientHeight;
    const full = () => ({ x: 0, y: 0, w: W(), h: H() });
    let r = full();
    let isFull = true;   // keep covering the whole window if it resizes

    function layout() {
        const w = W(), h = H();
        if (isFull) r = full();
        r.w = Math.min(Math.max(r.w, Math.min(MIN, w)), w);
        r.h = Math.min(Math.max(r.h, Math.min(MIN, h)), h);
        r.x = Math.min(Math.max(r.x, 0), w - r.w);
        r.y = Math.min(Math.max(r.y, 0), h - r.h);
        isFull = r.x <= 0 && r.y <= 0 && r.w >= w && r.h >= h;
        Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
        size.textContent = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    }

    // Drag a handle to resize, drag inside to move, drag outside to draw a new area.
    let drag = null;
    overlay.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        overlay.focus({ preventScroll: true });
        const o = overlay.getBoundingClientRect();
        const px = e.clientX - o.left, py = e.clientY - o.top;
        const dir = e.target.closest('.snap-handle')?.dataset.dir;
        const mode = dir ? 'resize' : box.contains(e.target) ? 'move' : 'new';
        drag = { mode, dir, px, py, start: { ...r }, o };
        overlay.setPointerCapture(e.pointerId);
        overlay.classList.add('dragging');
    });
    overlay.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const w = W(), h = H();
        const clampX = (v) => Math.min(Math.max(v, 0), w);
        const clampY = (v) => Math.min(Math.max(v, 0), h);
        const x = clampX(e.clientX - drag.o.left), y = clampY(e.clientY - drag.o.top);
        const dx = x - drag.px, dy = y - drag.py, s = drag.start;
        isFull = false;
        if (drag.mode === 'move') {
            r = { ...s, x: Math.min(Math.max(s.x + dx, 0), w - s.w), y: Math.min(Math.max(s.y + dy, 0), h - s.h) };
        } else if (drag.mode === 'new') {
            r = { x: Math.min(drag.px, x), y: Math.min(drag.py, y), w: Math.abs(x - drag.px), h: Math.abs(y - drag.py) };
        } else {
            const d = drag.dir;
            let { x: l, y: t } = s, rt = s.x + s.w, bt = s.y + s.h;
            if (d.includes('w')) l = Math.min(clampX(s.x + dx), rt - MIN);
            if (d.includes('e')) rt = Math.max(clampX(rt + dx), l + MIN);
            if (d.includes('n')) t = Math.min(clampY(s.y + dy), bt - MIN);
            if (d.includes('s')) bt = Math.max(clampY(bt + dy), t + MIN);
            r = { x: l, y: t, w: rt - l, h: bt - t };
        }
        if (drag.mode !== 'new' || (r.w >= MIN && r.h >= MIN)) layout();
        else Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    });
    const endDrag = () => {
        if (!drag) return;
        // A click (or a tiny drag) outside the box keeps the previous area.
        if (drag.mode === 'new' && (r.w < MIN || r.h < MIN)) r = drag.start;
        drag = null;
        overlay.classList.remove('dragging');
        layout();
    };
    overlay.addEventListener('pointerup', endDrag);
    overlay.addEventListener('pointercancel', endDrag);

    // Scrolling still scrolls the text underneath, so you can frame the part you want.
    overlay.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) return;   // Ctrl+wheel zoom is handled by the editor
        const target = scrollableAt(container, overlay, e.clientX, e.clientY);
        if (!target) return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? target.clientHeight : 1;
        target.scrollBy({ left: e.deltaX * unit, top: e.deltaY * unit });
    }, { passive: false });

    overlay.addEventListener('keydown', (e) => {
        const ctrl = e.ctrlKey || e.metaKey;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
        else if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); e.stopPropagation(); save(); }
        else if (ctrl && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); e.stopPropagation(); copy(); }
        else if (!ctrl && !e.altKey && e.key.startsWith('Arrow') && !e.target.closest('button')) {
            e.preventDefault(); e.stopPropagation();
            const step = e.shiftKey ? 10 : 1;
            isFull = false;
            if (e.key === 'ArrowLeft') r.x -= step;
            if (e.key === 'ArrowRight') r.x += step;
            if (e.key === 'ArrowUp') r.y -= step;
            if (e.key === 'ArrowDown') r.y += step;
            layout();
        }
    });

    const ro = new ResizeObserver(() => layout());
    ro.observe(overlay);

    // Where the selection is on screen right now.
    const region = () => {
        const b = box.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
    };
    let busy = false;
    const say = (text, err = false) => { msg.textContent = text; msg.classList.toggle('err', err); };

    async function save() {
        if (busy) return;
        busy = true;
        say('Rendering…');
        try {
            const blob = await toPng(container, region(), overlay);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${filename}.png`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            close();
        } catch (err) {
            say(`Couldn't save: ${err.message}`, true);
        } finally { busy = false; }
    }

    async function copy() {
        if (busy) return;
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
            say('Copying images isn\u2019t supported in this browser. Use Save PNG.', true);
            return;
        }
        busy = true;
        say('Rendering…');
        try {
            // Hand the clipboard a promise right away: Safari needs write() inside the click.
            const blob = toPng(container, region(), overlay);
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            say('Copied!');
            setTimeout(close, 600);
        } catch (err) {
            say(`Couldn't copy: ${err.message}`, true);
        } finally { busy = false; }
    }

    const state = {
        container,
        overlay,
        close() {
            ro.disconnect();
            overlay.remove();
            if (active === state) active = null;
            onClose?.();
        },
    };
    active = state;
    layout();
    overlay.focus({ preventScroll: true });
    return state;
}

function close() { active?.close(); }
const isOpen = (container) => !!active && active.container === container && active.overlay.isConnected;

// The scrollable element (textarea, preview, code block…) under the pointer, ignoring the overlay.
function scrollableAt(container, overlay, x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
        if (overlay.contains(el) || !container.contains(el)) continue;
        for (let e = el; e && e !== container.parentElement; e = e.parentElement) {
            const cs = getComputedStyle(e);
            const canY = /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight;
            const canX = /(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth;
            if (canY || canX || e.tagName === 'TEXTAREA') return e;
        }
        return null;
    }
    return null;
}

// ---------- Painting the page onto a canvas ----------

async function toPng(root, region, skip) {
    if (region.w < 1 || region.h < 1) throw new Error('the area is empty');
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = await paint(root, region, skip);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('the image is too large');
    return blob;
}

async function paint(root, region, skip) {
    // Render at (at least) 2x so text stays crisp when the PNG is viewed elsewhere.
    let scale = Math.max(2, window.devicePixelRatio || 1);
    const MAX_SIDE = 16384, MAX_AREA = 120e6;
    scale = Math.min(scale, MAX_SIDE / region.w, MAX_SIDE / region.h, Math.sqrt(MAX_AREA / (region.w * region.h)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(region.w * scale));
    canvas.height = Math.max(1, Math.round(region.h * scale));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale);

    // Start from the first solid background behind the window.
    for (let e = root; e; e = e.parentElement) {
        const bg = getComputedStyle(e).backgroundColor;
        if (!isClear(bg)) { ctx.fillStyle = bg; ctx.fillRect(region.x, region.y, region.w, region.h); break; }
    }
    const view = { l: region.x, t: region.y, r: region.x + region.w, b: region.y + region.h };
    await walk(ctx, root, view, { root, skip });
    return canvas;
}

const isClear = (c) => !c || c === 'transparent' || /^rgba\(.*,\s*0(?:\.0*)?\)$/.test(c) || /\/\s*0%?\s*\)$/.test(c);
const R = (d) => ({ l: d.left, t: d.top, r: d.right, b: d.bottom });
const inter = (a, b) => {
    const l = Math.max(a.l, b.l), t = Math.max(a.t, b.t), r = Math.min(a.r, b.r), bt = Math.min(a.b, b.b);
    return r > l && bt > t ? { l, t, r, b: bt } : null;
};
// An element's padding box: where its scrolled content is visible.
function clientBox(el) {
    const b = el.getBoundingClientRect();
    const l = b.left + el.clientLeft, t = b.top + el.clientTop;
    return { l, t, r: l + el.clientWidth, b: t + el.clientHeight };
}
function withClip(ctx, c, fn) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(c.l, c.t, c.r - c.l, c.b - c.t);
    ctx.clip();
    try { return fn(); } finally { ctx.restore(); }
}

async function walk(ctx, el, clip, P) {
    if (el === P.skip) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || Number(cs.opacity) === 0) return;
    const shown = cs.visibility === 'visible';
    const clips = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
    const bounds = R(el.getBoundingClientRect());
    // Skip things that are off-screen (only safe when nothing inside can stick out).
    if (!inter(bounds, clip) && (clips || !el.firstElementChild) && cs.display !== 'contents') return;

    if (shown) drawBox(ctx, el, cs, clip);
    if (el instanceof SVGSVGElement) { if (shown) await drawSvg(ctx, el, cs, clip); return; }
    const tag = el.tagName;
    if (tag === 'TEXTAREA') { if (shown) drawTextarea(ctx, el, cs, clip, P); return; }
    if (tag === 'IMG') { if (shown) await drawImg(ctx, el, clip); return; }
    if (tag === 'CANVAS') { if (shown) withClip(ctx, clip, () => { const b = el.getBoundingClientRect(); try { ctx.drawImage(el, b.left, b.top, b.width, b.height); } catch { /* unreadable canvas */ } }); return; }
    if (tag === 'INPUT') {
        if (shown && (el.type === 'checkbox' || el.type === 'radio')) drawCheck(ctx, el, cs, clip);
        else if (shown && el.value) drawLooseText(ctx, el, cs, clip, el.value);
        return;
    }
    if (tag === 'SELECT') { if (shown) drawLooseText(ctx, el, cs, clip, el.selectedOptions[0]?.textContent || ''); return; }
    if (shown && cs.display === 'list-item') drawMarker(ctx, el, cs, clip);

    const inner = clips ? inter(clip, clientBox(el)) : clip;
    if (!inner) return;
    for (const n of el.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) {
            if (shown) drawText(ctx, n, styleOf(cs, decorations(el, P.root)), inner);
        } else if (n.nodeType === Node.ELEMENT_NODE) {
            await walk(ctx, n, inner, P);
        }
    }
}

// Background and border of one element (each line fragment, for inline elements like `code`).
function drawBox(ctx, el, cs, clip) {
    const bg = cs.backgroundColor;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({
        w: parseFloat(cs[`border${s}Width`]) || 0,
        style: cs[`border${s}Style`],
        color: cs[`border${s}Color`],
    }));
    sides.forEach((s) => { if (s.style === 'none' || s.style === 'hidden' || isClear(s.color)) s.w = 0; });
    if (isClear(bg) && !sides.some((s) => s.w)) return;
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const rects = cs.display === 'inline' ? [...el.getClientRects()] : [el.getBoundingClientRect()];
    withClip(ctx, clip, () => rects.forEach((b, i) => {
        if (!b.width || !b.height) return;
        const first = i === 0, last = i === rects.length - 1;
        if (!isClear(bg)) {
            ctx.fillStyle = bg;
            ctx.beginPath();
            if (radius && ctx.roundRect) ctx.roundRect(b.left, b.top, b.width, b.height, radius);
            else ctx.rect(b.left, b.top, b.width, b.height);
            ctx.fill();
        }
        const [t, r, btm, l] = sides;
        const same = sides.every((s) => s.w === t.w && s.color === t.color && s.style === t.style);
        if (same && t.w && rects.length === 1 && (radius || t.style === 'dashed' || t.style === 'dotted')) {
            ctx.strokeStyle = t.color;
            ctx.lineWidth = t.w;
            ctx.setLineDash(t.style === 'dashed' ? [t.w * 3, t.w * 2] : t.style === 'dotted' ? [t.w, t.w] : []);
            ctx.beginPath();
            const h = t.w / 2;
            if (radius && ctx.roundRect) ctx.roundRect(b.left + h, b.top + h, b.width - t.w, b.height - t.w, Math.max(0, radius - h));
            else ctx.rect(b.left + h, b.top + h, b.width - t.w, b.height - t.w);
            ctx.stroke();
            ctx.setLineDash([]);
            return;
        }
        const side = (s, x, y, w, h) => { if (s.w) { ctx.fillStyle = s.color; ctx.fillRect(x, y, w, h); } };
        side(t, b.left, b.top, b.width, t.w);
        side(btm, b.left, b.bottom - btm.w, b.width, btm.w);
        if (first) side(l, b.left, b.top, l.w, b.height);
        if (last) side(r, b.right - r.w, b.top, r.w, b.height);
    }));
}

const fontOf = (cs) => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
function styleOf(cs, deco = []) {
    return {
        font: fontOf(cs),
        color: cs.color,
        letterSpacing: cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing,
        transform: cs.textTransform,
        fontSize: parseFloat(cs.fontSize) || 16,
        deco,
    };
}

// Underlines/strike-throughs come from the nearest inline ancestors (links, lint marks, <del>…).
function decorations(el, root) {
    const out = [];
    for (let e = el; e && e !== root; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const line = cs.textDecorationLine;
        if (line && line !== 'none') {
            out.push({
                underline: line.includes('underline'),
                through: line.includes('line-through'),
                style: cs.textDecorationStyle,
                color: cs.textDecorationColor,
                offset: parseFloat(cs.textUnderlineOffset) || 0,
            });
        }
        if (!cs.display.startsWith('inline')) break;
    }
    return out;
}

function transformText(s, t) {
    if (t === 'uppercase') return s.toUpperCase();
    if (t === 'lowercase') return s.toLowerCase();
    if (t === 'capitalize') return s.replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    return s;
}

const metricsCache = new Map();
function metrics(ctx, font) {
    let m = metricsCache.get(font);
    if (!m) {
        const t = ctx.measureText('Hg');
        m = {
            asc: t.fontBoundingBoxAscent ?? t.actualBoundingBoxAscent,
            desc: t.fontBoundingBoxDescent ?? t.actualBoundingBoxDescent,
        };
        metricsCache.set(font, m);
    }
    return m;
}
// Where the text baseline falls inside a glyph box reported by the browser.
const baselineIn = (rect, m) => rect.top + (rect.height - (m.asc + m.desc)) / 2 + m.asc;

function setFont(ctx, st) {
    ctx.font = st.font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = st.letterSpacing;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
}

// Draw one text node word by word at the positions the browser laid it out.
function drawText(ctx, node, st, clip) {
    const text = node.data;
    if (!/\S/.test(text)) return;
    const ink = !isClear(st.color);
    const deco = st.deco.filter((d) => !isClear(d.color) && (d.underline || d.through));
    if (!ink && !deco.length) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (!inter(R(range.getBoundingClientRect()), clip)) return;

    withClip(ctx, clip, () => {
        setFont(ctx, st);
        ctx.fillStyle = st.color;
        const m = metrics(ctx, st.font);
        const put = (str, r) => {
            if (r.bottom < clip.t || r.top > clip.b || r.right < clip.l || r.left > clip.r) return;
            const y = baselineIn(r, m);
            if (ink) ctx.fillText(transformText(str, st.transform), r.left, y);
            for (const d of deco) drawDecoration(ctx, d, r, y, m, st.fontSize);
        };
        const re = /\S+/g;
        let match;
        while ((match = re.exec(text))) {
            const start = match.index, word = match[0];
            range.setStart(node, start);
            range.setEnd(node, start + word.length);
            const rects = [...range.getClientRects()].filter((r) => r.width || r.height);
            if (rects.length === 1) { put(word, rects[0]); continue; }
            if (!rects.length) continue;
            // The word wraps across lines: place it character by character.
            let i = start;
            for (const ch of word) {
                range.setStart(node, i);
                range.setEnd(node, i + ch.length);
                const cr = range.getClientRects()[0];
                if (cr) put(ch, cr);
                i += ch.length;
            }
        }
    });
}

function drawDecoration(ctx, d, r, baseline, m, fontSize) {
    const thick = Math.max(1, fontSize / 15);
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.lineWidth = thick;
    const lines = [];
    if (d.underline) lines.push(baseline + Math.max(thick, m.desc * 0.3) + d.offset);
    if (d.through) lines.push(baseline - m.asc * 0.3);
    for (const y of lines) {
        ctx.beginPath();
        if (d.style === 'wavy') {
            const amp = Math.max(1, thick), step = amp * 2;
            ctx.moveTo(r.left, y);
            for (let x = r.left, up = true; x < r.right; x += step, up = !up) {
                ctx.quadraticCurveTo(x + step / 2, y + (up ? -amp : amp) * 1.5, Math.min(x + step, r.right), y);
            }
        } else {
            ctx.setLineDash(d.style === 'dashed' ? [thick * 3, thick * 2] : d.style === 'dotted' ? [thick, thick] : []);
            ctx.moveTo(r.left, y);
            ctx.lineTo(r.right, y);
        }
        ctx.stroke();
    }
    ctx.restore();
}

// Textareas: lay the same text out in an invisible twin with identical styles, scrolled the
// same way, and draw the twin's words.
const MIRROR_PROPS = [
    'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'fontStretch', 'fontKerning',
    'fontFeatureSettings', 'fontVariationSettings', 'letterSpacing', 'wordSpacing', 'lineHeight',
    'textTransform', 'textIndent', 'textAlign', 'tabSize', 'whiteSpace', 'overflowWrap', 'wordBreak',
    'hyphens', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
];
function drawTextarea(ctx, ta, cs, clip) {
    let text = ta.value, st = styleOf(cs);
    if (!text) {
        if (!ta.placeholder) return;
        text = ta.placeholder;
        let color = cs.color;
        try { color = getComputedStyle(ta, '::placeholder').color || color; } catch { /* old browsers */ }
        st = { ...st, color };
    }
    const inner = inter(clip, clientBox(ta));
    if (!inner) return;
    const b = ta.getBoundingClientRect();
    const mirror = document.createElement('div');
    for (const p of MIRROR_PROPS) mirror.style[p] = cs[p];
    const bw = (s) => parseFloat(cs[`border${s}Width`]) || 0;
    Object.assign(mirror.style, {
        position: 'fixed', left: `${b.left}px`, top: `${b.top}px`, margin: '0',
        boxSizing: 'border-box', borderStyle: 'solid', borderColor: 'transparent',
        width: `${ta.clientWidth + bw('Left') + bw('Right')}px`,
        height: `${ta.clientHeight + bw('Top') + bw('Bottom')}px`,
        overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none', zIndex: '-1',
    });
    // One text node per line, so off-screen lines are skipped cheaply.
    const lines = text.split('\n');
    lines.forEach((line, i) => mirror.append(document.createTextNode(i < lines.length - 1 ? `${line}\n` : line)));
    mirror.append(document.createTextNode('\u200b'));
    document.body.append(mirror);
    try {
        mirror.scrollTop = ta.scrollTop;
        mirror.scrollLeft = ta.scrollLeft;
        for (const n of mirror.childNodes) drawText(ctx, n, st, inner);
    } finally {
        mirror.remove();
    }
}

// Text inside form controls we don't otherwise draw (rare inside a window).
function drawLooseText(ctx, el, cs, clip, value) {
    const box = inter(clip, clientBox(el));
    if (!box || !value) return;
    withClip(ctx, box, () => {
        const st = styleOf(cs);
        setFont(ctx, st);
        ctx.fillStyle = st.color;
        const m = metrics(ctx, st.font);
        const b = clientBox(el);
        const y = b.t + (b.b - b.t - (m.asc + m.desc)) / 2 + m.asc;
        ctx.fillText(value, b.l + (parseFloat(cs.paddingLeft) || 0), y);
    });
}

function drawCheck(ctx, el, cs, clip) {
    const b = el.getBoundingClientRect();
    if (!b.width) return;
    const accent = cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : '#3b82f6';
    withClip(ctx, clip, () => {
        const s = Math.min(b.width, b.height), x = b.left + (b.width - s) / 2, y = b.top + (b.height - s) / 2;
        ctx.globalAlpha = el.disabled ? 0.8 : 1;
        ctx.beginPath();
        if (el.type === 'radio') ctx.arc(x + s / 2, y + s / 2, s / 2 - 0.5, 0, Math.PI * 2);
        else if (ctx.roundRect) ctx.roundRect(x + 0.5, y + 0.5, s - 1, s - 1, 2);
        else ctx.rect(x + 0.5, y + 0.5, s - 1, s - 1);
        ctx.fillStyle = el.checked ? accent : '#fff';
        ctx.fill();
        ctx.strokeStyle = el.checked ? accent : '#767676';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (el.checked && el.type === 'checkbox') {
            ctx.beginPath();
            ctx.moveTo(x + s * 0.22, y + s * 0.52);
            ctx.lineTo(x + s * 0.42, y + s * 0.72);
            ctx.lineTo(x + s * 0.78, y + s * 0.3);
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = Math.max(1.5, s / 7);
            ctx.lineCap = ctx.lineJoin = 'round';
            ctx.stroke();
        } else if (el.checked) {
            ctx.beginPath();
            ctx.arc(x + s / 2, y + s / 2, s / 4, 0, Math.PI * 2);
            ctx.fillStyle = '#fff';
            ctx.fill();
        }
    });
}

// List bullets/numbers aren't in the DOM (::marker), so draw them next to the item's first line.
const toAlpha = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s; };
const toRoman = (n) => {
    const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let s = '';
    for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
    return s;
};
function drawMarker(ctx, li, cs, clip) {
    const type = cs.listStyleType;
    if (!type || type === 'none' || cs.listStylePosition === 'inside') return;
    let label;
    const bullets = { disc: '•', circle: '◦', square: '▪' };
    if (bullets[type]) label = bullets[type];
    else {
        const list = li.parentElement;
        let n = list?.tagName === 'OL' && list.hasAttribute('start') ? Number(list.getAttribute('start')) || 1 : 1;
        for (let s = li.previousElementSibling; s; s = s.previousElementSibling) if (getComputedStyle(s).display === 'list-item') n++;
        if (li.hasAttribute('value')) n = Number(li.getAttribute('value')) || n;
        label = /alpha|latin/.test(type) ? toAlpha(n) : /roman/.test(type) ? toRoman(n) : String(n);
        if (type.startsWith('upper')) label = label.toUpperCase();
        label += '.';
    }
    // Baseline of the item's first line of text.
    const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT, { acceptNode: (n) => /\S/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const first = walker.nextNode();
    const st = styleOf(cs);
    withClip(ctx, clip, () => {
        setFont(ctx, st);
        let y;
        if (first) {
            const range = document.createRange();
            range.selectNodeContents(first);
            const rect = range.getClientRects()[0];
            const pcs = getComputedStyle(first.parentElement);
            ctx.font = fontOf(pcs);
            if (rect) y = baselineIn(rect, metrics(ctx, fontOf(pcs)));
            ctx.font = st.font;
        }
        const b = li.getBoundingClientRect();
        if (y === undefined) { const m = metrics(ctx, st.font); y = b.top + m.asc; }
        ctx.fillStyle = cs.color;
        ctx.textAlign = 'right';
        ctx.fillText(`${label} `, b.left, y);
    });
}

const loadImage = (src, cors = false) => new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) { img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer'; }
    const timer = setTimeout(() => reject(new Error('timeout')), 5000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('load failed')); };
    img.src = src;
});
function sameOrigin(src) {
    if (/^(data|blob):/i.test(src)) return true;
    try { return new URL(src, location.href).origin === location.origin; } catch { return false; }
}

async function drawImg(ctx, img, clip) {
    const b = img.getBoundingClientRect();
    if (!b.width || !b.height || !inter(R(b), clip)) return;
    let src = img.complete && img.naturalWidth ? img : null;
    // Images from other sites would make the canvas unreadable; reload them with CORS if the host allows it.
    if (src && !sameOrigin(img.currentSrc || img.src)) {
        try { src = await loadImage(img.currentSrc || img.src, true); } catch { src = null; }
    }
    withClip(ctx, clip, () => {
        if (src) { ctx.drawImage(src, b.left, b.top, b.width, b.height); return; }
        // Couldn't capture it: leave a labeled placeholder where it was.
        ctx.strokeStyle = 'rgba(160,170,180,0.7)';
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(b.left + 0.5, b.top + 0.5, b.width - 1, b.height - 1);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(160,170,180,0.9)';
        ctx.font = '12px sans-serif';
        ctx.fillText('image', b.left + 6, b.top + 16);
    });
}

async function drawSvg(ctx, svg, cs, clip) {
    const b = svg.getBoundingClientRect();
    if (!b.width || !b.height || !inter(R(b), clip)) return;
    const clone = svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', b.width);
    clone.setAttribute('height', b.height);
    clone.style.color = cs.color;   // so currentColor matches
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    try {
        const img = await loadImage(url);
        withClip(ctx, clip, () => ctx.drawImage(img, b.left, b.top, b.width, b.height));
    } catch { /* skip icons that won't render */ }
}

window.Snapshot = { open, close, isOpen };
})();
