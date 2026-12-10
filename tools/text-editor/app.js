// ---------------------------------------------------------------------------
// Model
//   state.docs    : { [id]: { name, text, folder, selStart, selEnd, scroll } }   -- files
//   state.folders : { [id]: { name, parent, collapsed } }                        -- folders
//   state.layout  : null | tree of nodes
//                   { type: 'pane', id }                              -- a pane showing file `id`
//                   { type: 'split', dir: 'row'|'col', ratio, a, b }  -- a | b  or  a / b
//   state.focused : id of the file in the focused pane
//   state.cached  : [{ id, name, text, folder, path, reason, at }]     -- deleted files / cleared text
//   state.sidebar : { width }
// A file shows in at most one pane at a time; closing a pane never deletes the file.
// ---------------------------------------------------------------------------
const KEY = 'ganguli-text-editor-panes';
const TABS_KEY = 'ganguli-text-editor-tabs';   // previous tabbed version
const OLD_KEY = 'ganguli-text-editor';         // original single-document version
const ITEM_MIME = 'application/x-te-item';     // drag-and-drop payload for tree items
const CACHE_LIMIT = 100;                       // oldest cached entries drop off past this

const $ = (id) => document.getElementById(id);
const workspace = $('workspace');
const tree = $('tree');
const status = $('status');
const fileInput = $('file');
const mobileQuery = matchMedia('(max-width: 600px)');

const editors = new Map();   // file id -> textarea currently on screen
let saveTimer, posTimer;
let treeSel = null;          // { type: 'file'|'folder', id }: the current (focused) item in the explorer
let treeMulti = new Set();   // keys ("file:id") of a multi-selection (Ctrl/Shift+click); empty = just treeSel
let treeAnchor = null;       // key where a Shift+click range starts
let renaming = false;        // a tree rename input is open
let importTarget = null;     // { folder, pane } for the hidden file input

const FILE_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M9.5 1.5v3h3"/></svg>';
const EYE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
// File-type icons for your own files: { } for JSON, a list for YAML, plain page otherwise.
const JSON_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M5.5 2.5c-1.3 0-1.8.6-1.8 1.8v1.6c0 1-.5 1.6-1.4 2.1.9.5 1.4 1.1 1.4 2.1v1.6c0 1.2.5 1.8 1.8 1.8M10.5 2.5c1.3 0 1.8.6 1.8 1.8v1.6c0 1 .5 1.6 1.4 2.1-.9.5-1.4 1.1-1.4 2.1v1.6c0 1.2-.5 1.8-1.8 1.8"/></svg>';
const YAML_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2.5 3.5h4M4.5 7.5h6M4.5 11.5h8"/><circle cx="2.8" cy="7.5" r=".6" fill="currentColor"/><circle cx="2.8" cy="11.5" r=".6" fill="currentColor"/></svg>';
const SCRATCH_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.6"><path d="M3.5 1.5h6l3 3v10h-9z"/></svg>';
const MD_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><rect x="1" y="3.5" width="14" height="9" rx="1.2"/><path d="M3.5 10.5v-5l2 2.2 2-2.2v5M11 5.5v5M9.3 8.8 11 10.5l1.7-1.7"/></svg>';
function fileIcon(name) {
    if (/\.json$/i.test(name)) return { svg: JSON_ICON, kind: 'json' };
    if (isMarkdownName(name)) return { svg: MD_ICON, kind: 'md' };
    if (/\.ya?ml$/i.test(name)) return { svg: YAML_ICON, kind: 'yaml' };
    return { svg: FILE_ICON, kind: 'text' };
}
// Metadata files: a tag (label with a hole), the usual symbol for "data about this file".
const META_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M1.8 2.8v4.6l7 7 5.4-5.4-7-7H2.8a1 1 0 0 0-1 .8z"/><circle cx="5" cy="5.4" r="1.2" fill="currentColor" stroke="none"/></svg>';
const FOLDER_ICON = '<svg viewBox="0 0 16 16" width="15" height="15"><path d="M1.5 3h4.5l1.5 1.5h7v9h-13z" fill="currentColor"/></svg>';

// ---- Fonts (per pane) ----
// `google` = Google Fonts family spec, loaded only when someone picks that font.
// Word's Calibri/Cambria fall back to their metric-compatible open twins (Carlito/Caladea).
const FONT_GROUPS = [
    ['Code', [
        { id: 'mono', label: 'System Mono (default)', stack: 'ui-monospace, Consolas, Menlo, monospace' },
        { id: 'consolas', label: 'Consolas', stack: "Consolas, 'Courier New', monospace" },
        { id: 'courier', label: 'Courier New', stack: "'Courier New', Courier, monospace" },
        { id: 'fira-code', label: 'Fira Code', stack: "'Fira Code', monospace", google: 'Fira+Code:wght@400;700' },
        { id: 'jetbrains', label: 'JetBrains Mono', stack: "'JetBrains Mono', monospace", google: 'JetBrains+Mono:ital,wght@0,400;0,700;1,400' },
        { id: 'source-code', label: 'Source Code Pro', stack: "'Source Code Pro', monospace", google: 'Source+Code+Pro:ital,wght@0,400;0,700;1,400' },
        { id: 'roboto-mono', label: 'Roboto Mono', stack: "'Roboto Mono', monospace", google: 'Roboto+Mono:ital,wght@0,400;0,700;1,400' },
        { id: 'plex-mono', label: 'IBM Plex Mono', stack: "'IBM Plex Mono', monospace", google: 'IBM+Plex+Mono:ital,wght@0,400;0,700;1,400' },
    ]],
    ['Word', [
        { id: 'aptos', label: 'Aptos', stack: "Aptos, Calibri, Carlito, 'Segoe UI', sans-serif", google: 'Carlito:ital,wght@0,400;0,700;1,400' },
        { id: 'calibri', label: 'Calibri', stack: "Calibri, Carlito, sans-serif", google: 'Carlito:ital,wght@0,400;0,700;1,400' },
        { id: 'cambria', label: 'Cambria', stack: "Cambria, Caladea, Georgia, serif", google: 'Caladea:ital,wght@0,400;0,700;1,400' },
        { id: 'times', label: 'Times New Roman', stack: "'Times New Roman', Times, serif" },
        { id: 'georgia', label: 'Georgia', stack: 'Georgia, serif' },
        { id: 'garamond', label: 'Garamond', stack: "Garamond, 'EB Garamond', serif", google: 'EB+Garamond:ital,wght@0,400;0,700;1,400' },
        { id: 'segoe', label: 'Segoe UI', stack: "'Segoe UI', system-ui, sans-serif" },
        { id: 'book-antiqua', label: 'Book Antiqua', stack: "'Book Antiqua', Palatino, 'Palatino Linotype', serif" },
    ]],
    ['Google Docs', [
        { id: 'arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
        { id: 'roboto', label: 'Roboto', stack: 'Roboto, sans-serif', google: 'Roboto:ital,wght@0,400;0,700;1,400' },
        { id: 'open-sans', label: 'Open Sans', stack: "'Open Sans', sans-serif", google: 'Open+Sans:ital,wght@0,400;0,700;1,400' },
        { id: 'lato', label: 'Lato', stack: 'Lato, sans-serif', google: 'Lato:ital,wght@0,400;0,700;1,400' },
        { id: 'montserrat', label: 'Montserrat', stack: 'Montserrat, sans-serif', google: 'Montserrat:ital,wght@0,400;0,700;1,400' },
        { id: 'nunito', label: 'Nunito', stack: 'Nunito, sans-serif', google: 'Nunito:ital,wght@0,400;0,700;1,400' },
        { id: 'lexend', label: 'Lexend', stack: 'Lexend, sans-serif', google: 'Lexend:wght@400;700' },
        { id: 'merriweather', label: 'Merriweather', stack: 'Merriweather, serif', google: 'Merriweather:ital,wght@0,400;0,700;1,400' },
        { id: 'lora', label: 'Lora', stack: 'Lora, serif', google: 'Lora:ital,wght@0,400;0,700;1,400' },
        { id: 'playfair', label: 'Playfair Display', stack: "'Playfair Display', serif", google: 'Playfair+Display:ital,wght@0,400;0,700;1,400' },
        { id: 'spectral', label: 'Spectral', stack: 'Spectral, serif', google: 'Spectral:ital,wght@0,400;0,700;1,400' },
        { id: 'oswald', label: 'Oswald', stack: 'Oswald, sans-serif', google: 'Oswald:wght@400;700' },
        { id: 'caveat', label: 'Caveat', stack: 'Caveat, cursive', google: 'Caveat:wght@400;700' },
        { id: 'comfortaa', label: 'Comfortaa', stack: 'Comfortaa, sans-serif', google: 'Comfortaa:wght@400;700' },
        { id: 'pacifico', label: 'Pacifico', stack: 'Pacifico, cursive', google: 'Pacifico' },
        { id: 'lobster', label: 'Lobster', stack: 'Lobster, cursive', google: 'Lobster' },
    ]],
    ['Other', [
        { id: 'helvetica', label: 'Helvetica', stack: "Helvetica, 'Helvetica Neue', Arial, sans-serif" },
        { id: 'verdana', label: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
        { id: 'tahoma', label: 'Tahoma', stack: 'Tahoma, Verdana, sans-serif' },
        { id: 'trebuchet', label: 'Trebuchet MS', stack: "'Trebuchet MS', sans-serif" },
        { id: 'comic-sans', label: 'Comic Sans MS', stack: "'Comic Sans MS', 'Comic Neue', cursive", google: 'Comic+Neue:ital,wght@0,400;0,700;1,400' },
        { id: 'impact', label: 'Impact', stack: "Impact, 'Arial Black', sans-serif" },
        { id: 'signika', label: 'Signika (ganguli.dev)', stack: "'Signika', Arial, sans-serif", google: 'Signika:wght@300..700' },
        { id: 'barlow', label: 'Barlow (this editor)', stack: "'Barlow', sans-serif", google: 'Barlow:ital,wght@0,400;0,700;1,400' },
        { id: 'system', label: 'System UI', stack: 'system-ui, sans-serif' },
    ]],
];
const FONTS = new Map(FONT_GROUPS.flatMap(([, list]) => list.map(f => [f.id, f])));
const DEFAULT_FONT = 'mono';
const loadedFonts = new Set();

function fontFor(id) { return FONTS.get(id) || FONTS.get(DEFAULT_FONT); }

function loadFont(id) {
    const f = fontFor(id);
    if (!f.google || loadedFonts.has(f.google)) return;
    loadedFonts.add(f.google);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`;
    document.head.append(link);
}

// ---- Zoom (per file) ----
// Font, colors, and zoom are saved on the file itself (and mirrored into its metadata JSON),
// so they follow the file into whatever pane shows it.
const ZOOM_MIN = 50, ZOOM_MAX = 300, ZOOM_STEP = 10, BASE_FONT_PX = 15;
const zoomOf = (doc) => doc.zoom || 100;

function applyZoom(doc, pane) {
    const z = zoomOf(doc);
    pane.querySelector('textarea').style.fontSize = `${(BASE_FONT_PX * z) / 100}px`;
    const preview = pane.querySelector('.md-preview');
    if (preview) preview.style.fontSize = `${(16 * z) / 100}px`;
    const badge = pane.querySelector('.pane-zoom-level');
    badge.textContent = `${z}%`;
    badge.hidden = z === 100;   // only shown once it's not the default
    pane.querySelector('.zoom-out').disabled = z <= ZOOM_MIN;
    pane.querySelector('.zoom-in').disabled = z >= ZOOM_MAX;
    if (lintViews.has(pane.dataset.id)) lintSoon(pane.dataset.id);
    if (spellViews.has(pane.dataset.id)) spellSoon(pane.dataset.id);
}

// delta in steps (+1 / -1), or null to reset to 100%.
function zoomPane(id, delta) {
    const doc = state.docs[id];
    const pane = workspace.querySelector(`.pane[data-id="${id}"]`);
    if (!doc || !pane) return;
    const z = delta === null ? 100 : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomOf(doc) + delta * ZOOM_STEP));
    if (z === 100) delete doc.zoom; else doc.zoom = z;
    applyZoom(doc, pane);
    syncMeta(id);
    saveNow();
}

const FILE_COLORS = [
    { key: 'backgroundColor', property: '--file-bg', theme: '--steel-950', label: 'Background color' },
    { key: 'textColor', property: '--file-fg', theme: '--text', label: 'Text color' },
];
const normalizeColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
const defaultColor = ({ theme }) => normalizeColor(getComputedStyle(document.documentElement).getPropertyValue(theme).trim());

function applyDocColors(doc, pane) {
    for (const setting of FILE_COLORS) {
        const color = normalizeColor(doc[setting.key]);
        if (color) pane.style.setProperty(setting.property, color);
        else pane.style.removeProperty(setting.property);
        const input = pane.querySelector(`.pane-color[data-setting="${setting.key}"]`);
        if (input) {
            const value = color || defaultColor(setting);
            if (value && input.value !== value) input.value = value;
        }
    }
}

function buildColorInput(id, pane, setting) {
    const input = document.createElement('input');
    input.type = 'color';
    input.className = 'pane-color';
    input.dataset.setting = setting.key;
    input.title = `${setting.label} for this file`;
    input.setAttribute('aria-label', input.title);
    const update = () => {
        const doc = state.docs[id];
        if (!doc) return;
        const color = normalizeColor(input.value);
        const custom = color === defaultColor(setting) ? null : color;
        if ((doc[setting.key] ?? null) === custom) return;
        if (custom) doc[setting.key] = custom;
        else delete doc[setting.key];
        applyDocColors(doc, pane);
        syncMeta(id);
    };
    input.addEventListener('mousedown', e => e.stopPropagation());
    input.addEventListener('input', () => { update(); saveSoon(); });
    input.addEventListener('change', () => { update(); saveNow(); });
    return input;
}

// Re-apply a file's appearance to its pane after its metadata changed.
function applyDocStyle(id) {
    const doc = state.docs[id];
    const pane = workspace.querySelector(`.pane[data-id="${id}"]`);
    if (!doc || !pane) return;
    const ta = pane.querySelector('textarea');
    if (!isMeta(id)) {
        loadFont(doc.font);
        ta.style.fontFamily = fontFor(doc.font).stack;
        const select = pane.querySelector('.pane-font');
        if (select) select.value = fontFor(doc.font).id;
        applyDocColors(doc, pane);
        if (isMarkdownName(doc.name)) applyMarkdownMode(id, pane);
    }
    applyZoom(doc, pane);
}

function buildZoomControls(id) {
    const wrap = document.createElement('span');
    wrap.className = 'pane-zoom';
    const mk = (cls, html, label, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.innerHTML = html;
        b.title = label;
        b.setAttribute('aria-label', label);
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
    };
    wrap.append(
        mk('zoom-out', '&minus;', 'Zoom out (Ctrl+-)', () => zoomPane(id, -1)),
        mk('pane-zoom-level', '', 'Reset zoom (Ctrl+0)', () => zoomPane(id, null)),
        mk('zoom-in', '+', 'Zoom in (Ctrl+=)', () => zoomPane(id, 1)),
    );
    return wrap;
}

function buildFontSelect(id, ta) {
    const doc = state.docs[id];
    const select = document.createElement('select');
    select.className = 'pane-font';
    select.title = 'Font for this file';
    select.setAttribute('aria-label', 'Font for this file');
    for (const [group, list] of FONT_GROUPS) {
        const og = document.createElement('optgroup');
        og.label = group;
        for (const f of list) {
            const opt = document.createElement('option');
            opt.value = f.id;
            opt.textContent = f.label;
            opt.style.fontFamily = f.stack;   // preview, where the browser supports it
            og.append(opt);
        }
        select.append(og);
    }
    select.value = fontFor(doc.font).id;
    select.addEventListener('change', () => {
        if (select.value === DEFAULT_FONT) delete doc.font; else doc.font = select.value;
        loadFont(doc.font);
        ta.style.fontFamily = fontFor(doc.font).stack;
        syncMeta(id);
        if (lintViews.has(id)) lintSoon(id);
        if (spellViews.has(id)) spellSoon(id);
        if (isMarkdownName(doc.name)) applyMarkdownMode(id);
        saveNow();
        ta.focus({ preventScroll: true });
    });
    // Clicking the menu shouldn't steal the header's mousedown-to-focus behaviour.
    select.addEventListener('mousedown', (e) => e.stopPropagation());
    return select;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const makeDoc = (name, text = '', folder = null) => ({ name, text, folder, selStart: 0, selEnd: 0, scroll: 0 });
const leaf = (id) => ({ type: 'pane', id });
const isMobile = () => mobileQuery.matches;

// ---- Explorer selection ----
const keyOf = (item) => item && `${item.type}:${item.id}`;
const itemOfKey = (k) => { const i = k.indexOf(':'); return { type: k.slice(0, i), id: k.slice(i + 1) }; };
// treeChecked: the multi-selection came from the row checkboxes. Those ticks are "sticky":
// opening a file by clicking its name doesn't clear them (only Esc / Clear Selection does).
let treeChecked = false;
function setSel(item) {
    treeSel = item;
    if (!treeChecked) treeMulti.clear();
    treeAnchor = keyOf(item);
}
function clearChecks() {
    treeChecked = false;
    treeMulti.clear();
}
const isSelectedKey = (k) => (treeMulti.size ? treeMulti.has(k) : keyOf(treeSel) === k);
// Everything selected, in explorer order, skipping things that no longer exist.
function selectedItems() {
    const keys = treeMulti.size ? [...treeMulti] : treeSel ? [keyOf(treeSel)] : [];
    return keys.map(itemOfKey).filter(it => (it.type === 'folder' ? state.folders[it.id] : state.docs[it.id]));
}

// Left pane full height, the rest stacked on the right (1 | 2/3).
function defaultLayout(ids) {
    if (!ids.length) return null;
    if (ids.length === 1) return leaf(ids[0]);
    const stack = (rest) => rest.length === 1
        ? leaf(rest[0])
        : { type: 'split', dir: 'col', ratio: 1 / rest.length, a: leaf(rest[0]), b: stack(rest.slice(1)) };
    return { type: 'split', dir: 'row', ratio: 0.5, a: leaf(ids[0]), b: stack(ids.slice(1)) };
}

function fromDocs(list) {
    const docs = {};
    const ids = list.map(d => { const id = newId(); docs[id] = makeDoc(d.name, d.text || ''); return id; });
    return { docs, layout: defaultLayout(ids), focused: ids[0] };
}

// Word completion settings (changed from the Autocomplete panel in the header).
const AC_DEFAULTS = { enabled: true, max: 50, minPrefix: 3, rememberSec: 5, fix: true, fixWords: 5, runOn: false, runOnWords: 25, runOnPause: 6 };
function normalizeAutocomplete(a) {
    const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;
    a = a && typeof a === 'object' ? a : {};
    return {
        enabled: typeof a.enabled === 'boolean' ? a.enabled : AC_DEFAULTS.enabled,
        max: num(a.max, 1, 200, AC_DEFAULTS.max),
        minPrefix: num(a.minPrefix, 1, 10, AC_DEFAULTS.minPrefix),
        rememberSec: num(a.rememberSec, 0, 30, AC_DEFAULTS.rememberSec),
        fix: typeof a.fix === 'boolean' ? a.fix : AC_DEFAULTS.fix,   // offer fixes for misspelled words
        fixWords: num(a.fixWords, 1, 20, AC_DEFAULTS.fixWords),     // keep the fix hint up for this many more words
        runOn: typeof a.runOn === 'boolean' ? a.runOn : AC_DEFAULTS.runOn,   // purple underline on run-on sentences
        runOnWords: num(a.runOnWords, 10, 60, AC_DEFAULTS.runOnWords),     // words a sentence (or a pause-free stretch) may have
        runOnPause: num(a.runOnPause, 0, 15, AC_DEFAULTS.runOnPause),      // extra words allowed per comma, semicolon, dash...
    };
}

// Fill in anything older saved versions didn't have.
function normalize(s) {
    s.docs ||= {};
    s.folders ||= {};
    if (s.layout === undefined) s.layout = null;
    s.cached = Array.isArray(s.cached) ? s.cached : [];
    s.sidebar = { width: s.sidebar?.width ?? 240 };
    s.dictionary = Array.isArray(s.dictionary) ? s.dictionary : [];   // words you added to the spell checker
    s.autocomplete = normalizeAutocomplete(s.autocomplete);
    for (const d of Object.values(s.docs)) if (!d.folder || !s.folders[d.folder]) d.folder = null;
    for (const f of Object.values(s.folders)) if (!f.parent || !s.folders[f.parent]) f.parent = null;
    return s;
}

function load() {
    try {
        const s = JSON.parse(localStorage.getItem(KEY));
        if (s && s.docs) return normalize(s);
    } catch {}
    try {
        const t = JSON.parse(localStorage.getItem(TABS_KEY));
        if (t && Array.isArray(t.tabs) && t.tabs.length) return normalize(fromDocs(t.tabs));
    } catch {}
    const old = localStorage.getItem(OLD_KEY);
    if (old) return normalize(fromDocs([{ name: 'Untitled 1', text: old }, { name: 'Untitled 2' }, { name: 'Untitled 3' }]));
    return normalize(fromDocs([{ name: 'Untitled 1' }, { name: 'Untitled 2' }, { name: 'Untitled 3' }]));
}

let state = load();

// ---- Metadata JSON files ----
// Every regular file has a companion doc { kind: 'meta', owner } whose text is JSON describing
// the file (font, colors, zoom, dates). They're hidden in the explorer unless the wrench is on.
// Editing the JSON updates the real file; changing its appearance in the UI rewrites the JSON.
const isMeta = (id) => state.docs[id]?.kind === 'meta';
const isRegular = (d) => d && d.kind !== 'meta';
const iso = (t) => new Date(t || Date.now()).toISOString();
// "notes.txt" -> "notes.meta.json": drops the file's own extension, and the ".meta" keeps it
// from having the same name as a JSON file (data.json -> data.meta.json, not data.json again).
const metaNameFor = (name) => `${name.replace(/\.[^.\s]+$/, '') || name}.meta.json`;

function metaText(id) {
    const doc = state.docs[id];
    const p = folderPath(doc.folder);
    return JSON.stringify({
        file: p ? `${p}/${doc.name}` : doc.name,
        font: fontFor(doc.font).label.replace(/ \(default\)$/, ''),
        zoom: zoomOf(doc),
        backgroundColor: normalizeColor(doc.backgroundColor),
        textColor: normalizeColor(doc.textColor),
        created: iso(doc.created),
        modified: iso(doc.modified || doc.created),
    }, null, 2) + '\n';
}

function ensureMeta(id) {
    const doc = state.docs[id];
    if (!isRegular(doc) || doc.scratch) return;   // scratch files aren't saved, so no metadata
    doc.created ||= Date.now();
    doc.modified ||= doc.created;
    if (!doc.metaId || !state.docs[doc.metaId]) {
        doc.metaId = newId();
        state.docs[doc.metaId] = { ...makeDoc(metaNameFor(doc.name), '', doc.folder), kind: 'meta', owner: id };
    }
    syncMeta(id, { force: true });
}

// Rewrite a file's metadata JSON from its current settings. Skipped while you're typing in it.
function syncMeta(id, { force = false } = {}) {
    const doc = state.docs[id];
    const meta = doc && state.docs[doc.metaId];
    if (!isRegular(doc) || !meta) return;
    meta.name = metaNameFor(doc.name);
    meta.folder = doc.folder ?? null;
    const ta = editors.get(doc.metaId);
    if (ta && document.activeElement === ta && !force) return;
    meta.text = metaText(id);
    meta.error = null;
    if (ta) {
        const a = ta.selectionStart, b = ta.selectionEnd;
        ta.value = meta.text;
        ta.setSelectionRange(Math.min(a, ta.value.length), Math.min(b, ta.value.length));
        updateCounts(doc.metaId);
        lintNow(doc.metaId);
        updatePaneTitle(doc.metaId);
    }
}

function matchFont(v) {
    const q = String(v).trim().toLowerCase();
    for (const f of FONTS.values()) {
        const label = f.label.toLowerCase();
        if (f.id === q || label === q || label.replace(/ \(.*\)$/, '') === q) return f.id;
    }
    return null;
}

// Apply a metadata doc's (syntactically valid) JSON to its file.
// Returns null, or { message, key } for a setting that doesn't make sense.
function applyMetaText(metaId) {
    const meta = state.docs[metaId];
    const owner = state.docs[meta?.owner];
    if (!owner) return { message: 'This file no longer exists.' };
    let obj;
    try { obj = JSON.parse(meta.text); }
    catch (e) { return { message: `Invalid JSON: ${e.message}` }; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { message: 'Metadata must be a JSON object: { ... }' };

    let font = undefined, zoom = 100;
    if (obj.font !== undefined && obj.font !== null && obj.font !== '') {
        font = matchFont(obj.font);
        if (!font) return { key: 'font', message: `Unknown font "${obj.font}". Use a name from the font menu.` };
    }
    if (obj.zoom !== undefined && obj.zoom !== null) {
        zoom = Number(obj.zoom);
        if (!Number.isFinite(zoom) || zoom < ZOOM_MIN || zoom > ZOOM_MAX) return { key: 'zoom', message: `"zoom" must be a number from ${ZOOM_MIN} to ${ZOOM_MAX}.` };
        zoom = Math.round(zoom);
    }
    const colors = [];
    for (const setting of FILE_COLORS) {
        const value = obj[setting.key];
        const color = normalizeColor(value);
        if (!color && value !== undefined && value !== null && value !== '') {
            return { key: setting.key, message: `"${setting.key}" must be a hex color such as "#ff7a1a", or null for the default.` };
        }
        colors.push([setting.key, color === defaultColor(setting) ? null : color]);
    }
    for (const [key, color] of colors) {
        if (color) owner[key] = color;
        else delete owner[key];
    }
    if (!font || font === DEFAULT_FONT) delete owner.font; else owner.font = font;
    if (zoom === 100) delete owner.zoom; else owner.zoom = zoom;
    applyDocStyle(meta.owner);
    return null;
}


function resetMeta(ownerId) {
    const doc = state.docs[ownerId];
    if (!doc) return;
    delete doc.font;
    delete doc.zoom;
    for (const { key } of FILE_COLORS) delete doc[key];
    applyDocStyle(ownerId);
    syncMeta(ownerId, { force: true });
    saveNow();
}

// Older saves: font/zoom used to live on panes; give them to the file shown there,
// make sure every file has a metadata doc, and drop orphaned ones.
function migrateMeta() {
    (function walk(node) {
        if (!node) return;
        if (node.type === 'pane') {
            const d = state.docs[node.id];
            if (d && node.font && d.font === undefined) d.font = node.font;
            if (d && node.zoom && d.zoom === undefined) d.zoom = node.zoom;
            delete node.font;
            delete node.zoom;
        } else { walk(node.a); walk(node.b); }
    })(state.layout);
    for (const [id, d] of Object.entries(state.docs)) {
        if (d.kind === 'meta' && (!state.docs[d.owner] || state.docs[d.owner].metaId !== id)) {
            if (findLeaf(id)) removeLeaf(id);
            delete state.docs[id];
        }
    }
    Object.keys(state.docs).forEach(id => { if (isRegular(state.docs[id])) ensureMeta(id); });
    state.showMeta = !!state.showMeta;
}

// ---- Names & folders ----
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

function folderPath(fid) {
    const parts = [];
    for (let f = fid, guard = 0; f && state.folders[f] && guard < 100; f = state.folders[f].parent, guard++) {
        parts.unshift(state.folders[f].name);
    }
    return parts.join('/');
}

function takenNames(type, folder, excludeId) {
    const entries = type === 'file'
        ? Object.entries(state.docs).filter(([id, d]) => id !== excludeId && isRegular(d) && (d.folder ?? null) === folder)
        : Object.entries(state.folders).filter(([id, f]) => id !== excludeId && (f.parent ?? null) === folder);
    return new Set(entries.map(([, x]) => x.name.toLowerCase()));
}

// "notes.txt" -> "notes (2).txt" if the name is taken in that folder.
function uniqueName(name, folder, type, excludeId) {
    const taken = takenNames(type, folder, excludeId);
    if (!taken.has(name.toLowerCase())) return name;
    const m = type === 'file' ? name.match(/^(.+?)(\.[^.\s]+)?$/) : null;
    const base = m ? m[1] : name, ext = m?.[2] || '';
    let n = 2;
    while (taken.has(`${base} (${n})${ext}`.toLowerCase())) n++;
    return `${base} (${n})${ext}`;
}

function nextUntitledName(folder, ext = '.txt', base = 'Untitled') {
    const taken = takenNames('file', folder);
    let n = 1;
    while (taken.has(`${base} ${n}${ext}`.toLowerCase())) n++;
    return `${base} ${n}${ext}`;
}

function cleanName(v) {
    return v.replace(/[\/\\]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
}

function isInside(fid, ancestor) {
    for (let f = state.folders[fid]?.parent, guard = 0; f && guard < 100; f = state.folders[f]?.parent, guard++) {
        if (f === ancestor) return true;
    }
    return false;
}

function reveal(fid) {
    for (let f = fid, guard = 0; f && state.folders[f] && guard < 100; f = state.folders[f].parent, guard++) {
        state.folders[f].collapsed = false;
    }
}

// Folder that "New File" etc. should go into, based on the explorer selection.
function targetFolder() {
    if (treeSel?.type === 'folder' && state.folders[treeSel.id]) return treeSel.id;
    if (treeSel?.type === 'file' && state.docs[treeSel.id]) return state.docs[treeSel.id].folder ?? null;
    return null;
}

// ---- Layout tree helpers ----
function paneIds(node = state.layout, out = []) {
    if (!node) return out;
    if (node.type === 'pane') out.push(node.id);
    else { paneIds(node.a, out); paneIds(node.b, out); }
    return out;
}

function findLeaf(id, node = state.layout, parent = null, side = null) {
    if (!node) return null;
    if (node.type === 'pane') return node.id === id ? { node, parent, side } : null;
    return findLeaf(id, node.a, node, 'a') || findLeaf(id, node.b, node, 'b');
}

function findParentOf(target, node = state.layout, parent = null, side = null) {
    if (!node) return undefined;
    if (node === target) return parent ? { parent, side } : null;
    if (node.type !== 'split') return undefined;
    const r = findParentOf(target, node.a, node, 'a');
    return r !== undefined ? r : findParentOf(target, node.b, node, 'b');
}

function replaceNode(parent, side, replacement) {
    if (!parent) state.layout = replacement;
    else parent[side] = replacement;
}

// Take a pane out of the layout. Returns the file id that should get focus next.
function removeLeaf(id) {
    const found = findLeaf(id);
    if (!found) return state.focused;
    if (!found.parent) { state.layout = null; return null; }
    const sibling = found.side === 'a' ? found.parent.b : found.parent.a;
    const grand = findParentOf(found.parent);
    replaceNode(grand?.parent ?? null, grand?.side ?? null, sibling);
    return paneIds(sibling)[0];
}

// ---- Saving ----
function stashAll() {
    for (const [id, ta] of editors) {
        const d = state.docs[id];
        if (!d) continue;
        d.text = ta.value;
        d.selStart = ta.selectionStart;
        d.selEnd = ta.selectionEnd;
        d.scroll = ta.scrollTop;
    }
}

// What actually gets written to storage: everything except scratch files. Windows showing a
// scratch file are saved as empty windows.
function persistable() {
    const scratch = new Set(Object.keys(state.docs).filter(id => state.docs[id].scratch));
    if (!scratch.size) return state;
    const docs = {};
    for (const [id, d] of Object.entries(state.docs)) if (!scratch.has(id)) docs[id] = d;
    const strip = (node) => !node ? node
        : node.type === 'pane' ? (scratch.has(node.id) ? { ...node, id: `empty-${node.id}` } : node)
        : { ...node, a: strip(node.a), b: strip(node.b) };
    return { ...state, docs, layout: strip(state.layout), focused: scratch.has(state.focused) ? null : state.focused };
}
const hasUnsavedScratch = () => Object.values(state.docs).some(d => d.scratch && d.text.trim());

function saveNow() {
    clearTimeout(saveTimer);
    try {
        const json = JSON.stringify(persistable());
        localStorage.setItem(KEY, json);
        status.textContent = 'Autosaved';
        updateStorage(json);
    } catch (err) {
        status.textContent = 'Save failed (storage full)';
        console.error(err);
    }
}

function saveSoon() {
    status.textContent = 'Saving...';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
}

function savePositionSoon() {
    clearTimeout(posTimer);
    posTimer = setTimeout(() => { stashAll(); saveNow(); }, 800);
}

function cacheDoc(doc, text, reason) {
    if (!text.trim()) return;
    state.cached.unshift({
        id: newId(), name: doc.name, text, folder: doc.folder ?? null, path: folderPath(doc.folder),
        font: doc.font, zoom: doc.zoom, backgroundColor: doc.backgroundColor, textColor: doc.textColor, reason, at: Date.now(),
    });
    state.cached.length = Math.min(state.cached.length, CACHE_LIMIT);
    updateCachedButton();
}

// ---- Counting ----
const countWords = (t) => { t = t.trim(); return t ? t.split(/\s+/).length : 0; };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const describe = (t) => `${plural(countWords(t), 'word')} · ${plural(t.length, 'char')}`;

function updateCounts(id) {
    const ta = editors.get(id);
    const pane = ta?.closest('.pane');
    if (!pane) return;
    const text = ta.value;
    pane.querySelector('.pane-count').textContent = describe(text);
    const { selectionStart: a, selectionEnd: b } = ta;
    pane.querySelector('.pane-sel').textContent =
        b > a && document.activeElement === ta ? `Selected: ${describe(text.slice(a, b))}` : '';
}

// ---- Rendering: workspace ----
function render({ stash = true, focus = true } = {}) {
    if (stash) stashAll();
    const ids = paneIds();
    if (!ids.includes(state.focused)) state.focused = ids[0] ?? null;
    editors.clear();
    lintViews.clear();
    spellViews.clear();
    runOnViews.clear();
    hideSpellPopup();
    hideCompletion();
    clearPendingFix();
    workspace.replaceChildren(state.layout ? buildNode(state.layout) : buildEmpty());
    for (const [id, ta] of editors) {
        const d = state.docs[id];
        ta.setSelectionRange(d.selStart || 0, d.selEnd || 0);
        ta.scrollTop = d.scroll || 0;
        updateCounts(id);
    }
    workspace.querySelectorAll('.pane').forEach(p => p.classList.toggle('focused', p.dataset.id === state.focused));
    if (typeof restoreDiagramMode === 'function') restoreDiagramMode();
    queueMicrotask(updateHints);
    renderTree();
    if (focus && state.focused) focusPane(state.focused);
}

// "New File" + "Open File" for the No file selected / No file open screens.
// paneId: the empty window to fill (null when there are no windows at all).
function emptyStateButtons(paneId) {
    const row = document.createElement('div');
    row.className = 'empty-actions';
    const mk = (label, icon, fn) => {
        const b = document.createElement('button');
        b.className = 'btn';
        b.type = 'button';
        b.innerHTML = `${icon}<span></span>`;
        b.lastChild.textContent = label;
        b.addEventListener('click', () => fn(b));
        return b;
    };
    row.append(
        mk('New File', '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M8 7.5v5M5.5 10h5"/></svg>',
            (b) => { if (paneId) setFocused(paneId); showNewFileMenu(b); }),
        mk('Open File', '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><path d="M1.5 13.5v-10h4.5l1.5 1.5h6.5v2.5"/><path d="M1.5 13.5 3.5 7.5h11l-2 6z"/><path d="M9 12.5v-3.5M7.6 10.4 9 9l1.4 1.4"/></svg>',
            () => { if (paneId) setFocused(paneId); importTarget = { folder: targetFolder(), pane: paneId }; fileInput.click(); }),
    );
    return row;
}

function buildEmpty() {
    const el = document.createElement('div');
    el.className = 'empty-state';
    el.innerHTML = '<p>No file open</p><p>Pick a file from the explorer, or</p>';
    el.append(emptyStateButtons(null));
    return el;
}

// Empty windows use ids like "empty-xxxx" instead of a file id.
const newEmptyId = () => `empty-${newId()}`;
const isEmptyPane = (id) => typeof id === 'string' && id.startsWith('empty-');

function buildEmptyPane(id) {
    const pane = document.createElement('section');
    pane.className = 'pane empty-pane';
    pane.dataset.id = id;
    pane.tabIndex = 0;
    pane.setAttribute('aria-label', 'Empty window: no file selected');

    const head = document.createElement('div');
    head.className = 'pane-head';
    const title = document.createElement('span');
    title.className = 'pane-title';
    title.innerHTML = '<span class="pane-name locked empty-name">No file selected</span>';
    const actions = document.createElement('div');
    actions.className = 'pane-actions';
    const mkBtn = (html, label, fn, cls = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.innerHTML = html;
        b.title = label;
        b.setAttribute('aria-label', label);
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
    };
    actions.append(
        mkBtn('<span class="icon-split v"></span>', 'Split left/right (Ctrl+Shift+( )', () => splitPane(id, 'row')),
        mkBtn('<span class="icon-split h"></span>', 'Split top/bottom (Ctrl+Shift+) )', () => splitPane(id, 'col')),
        mkBtn('&times;', 'Close window (Ctrl+Shift+X)', () => closePane(id), 'close'),
    );
    head.append(title, actions);

    const body = document.createElement('div');
    body.className = 'empty-state';
    body.innerHTML = '<p>No file selected</p><p>Pick a file from the explorer, drag one here, or</p>';
    body.append(emptyStateButtons(id));

    pane.addEventListener('mousedown', (e) => { if (!e.target.closest('button')) focusPane(id); });
    pane.addEventListener('focus', () => setFocused(id));

    // Drop a file from the explorer (or your computer) to open it in this window.
    const accepts = (e) => e.dataTransfer.types.includes(ITEM_MIME) || e.dataTransfer.types.includes('Files');
    pane.addEventListener('dragover', (e) => { if (accepts(e)) { e.preventDefault(); pane.classList.add('drop-target'); } });
    pane.addEventListener('dragleave', (e) => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('drop-target'); });
    pane.addEventListener('drop', (e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        pane.classList.remove('drop-target');
        const raw = e.dataTransfer.getData(ITEM_MIME);
        if (raw) { const item = [].concat(JSON.parse(raw)).find(it => it.type === 'file'); if (item) openFile(item.id, { pane: id }); }
        else if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, null, id);
    });

    pane.append(head, body);
    return pane;
}

function buildNode(node) {
    if (node.type === 'pane') return isEmptyPane(node.id) || !state.docs[node.id] ? buildEmptyPane(node.id) : buildPane(node.id);

    const el = document.createElement('div');
    el.className = `split ${node.dir}`;
    const a = document.createElement('div');
    const b = document.createElement('div');
    a.className = b.className = 'child';
    const applyRatio = () => {
        a.style.flex = `${node.ratio} 1 0`;
        b.style.flex = `${1 - node.ratio} 1 0`;
    };
    applyRatio();
    a.append(buildNode(node.a));
    b.append(buildNode(node.b));

    const divider = document.createElement('div');
    divider.className = 'divider';
    divider.setAttribute('role', 'separator');
    divider.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        divider.setPointerCapture(e.pointerId);
        divider.classList.add('dragging');
        const vertical = getComputedStyle(el).flexDirection === 'column';
        const move = (ev) => {
            const r = el.getBoundingClientRect();
            const pos = vertical ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width;
            node.ratio = Math.min(0.9, Math.max(0.1, pos));
            applyRatio();
        };
        const up = () => {
            divider.classList.remove('dragging');
            divider.removeEventListener('pointermove', move);
            divider.removeEventListener('pointerup', up);
            divider.removeEventListener('pointercancel', up);
            saveNow();
        };
        divider.addEventListener('pointermove', move);
        divider.addEventListener('pointerup', up);
        divider.addEventListener('pointercancel', up);
    });
    divider.addEventListener('dblclick', () => { node.ratio = 0.5; applyRatio(); saveNow(); });

    el.append(a, divider, b);
    return el;
}

const COPY_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="9" rx="1"/><path d="M10.5 5.5v-3a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';

// Copy a pane's whole file to the clipboard, with a brief checkmark as feedback.
async function copyPane(id, btn) {
    const text = editors.get(id)?.value ?? state.docs[id]?.text ?? '';
    let ok = true;
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        // Fallback for browsers/contexts without the async clipboard API.
        const tmp = document.createElement('textarea');
        tmp.value = text;
        tmp.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.append(tmp);
        tmp.select();
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        tmp.remove();
    }
    clearTimeout(btn._copyTimer);
    btn.innerHTML = ok ? CHECK_ICON : '!';
    btn.classList.toggle('copied', ok);
    btn.title = ok ? 'Copied!' : 'Copy failed';
    btn._copyTimer = setTimeout(() => {
        btn.innerHTML = COPY_ICON;
        btn.classList.remove('copied');
        btn.title = 'Copy file contents';
    }, 1200);
}

const IMAGE_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.3"/><path d="M1.5 11.5l3.8-3.6 2.7 2.5 2.5-2.4 4 3.8"/></svg>';

// Snapshot: a crop box over the window (whole window by default) that saves a PNG.
function toggleSnapshot(id) {
    const pane = workspace.querySelector(`.pane[data-id="${id}"]`);
    const body = pane?.querySelector('.pane-body');
    const doc = state.docs[id];
    if (!body || !doc || !window.Snapshot) return;
    if (Snapshot.isOpen(body)) { Snapshot.close(); return; }
    const btn = pane.querySelector('.pane-actions .snap');
    setFocused(id);
    hideSpellPopup();
    Snapshot.open({
        container: body,
        filename: doc.name.replace(/\.[^.\s]+$/, '') || 'snapshot',
        onClose: () => {
            btn?.setAttribute('aria-pressed', 'false');
            if (btn?.isConnected) focusPane(id);
            queueMicrotask(updateHints);
        },
    });
    btn?.setAttribute('aria-pressed', 'true');
    updateHints();
}

function buildPane(id) {
    const doc = state.docs[id];
    const pane = document.createElement('section');
    pane.className = 'pane';
    pane.dataset.id = id;

    const head = document.createElement('div');
    head.className = 'pane-head';

    const title = document.createElement('span');
    title.className = 'pane-title';
    const path = document.createElement('span');
    path.className = 'pane-path';
    const name = document.createElement('span');
    name.className = 'pane-name';
    const meta = isMeta(id);
    if (meta) name.classList.add('locked');   // metadata files follow their file's name
    else name.addEventListener('dblclick', () => renamePane(id, name));
    title.append(path, name);

    const count = document.createElement('span');
    count.className = 'pane-count';
    const sel = document.createElement('span');
    sel.className = 'pane-sel';

    const actions = document.createElement('div');
    actions.className = 'pane-actions';
    const mkBtn = (html, label, fn, cls = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.innerHTML = html;
        b.title = label;
        b.setAttribute('aria-label', label);
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
    };
    const copyBtn = mkBtn(COPY_ICON, 'Copy file contents', () => copyPane(id, copyBtn), 'copy');
    actions.append(
        copyBtn,
        mkBtn('<span class="icon-split v"></span>', 'Split left/right (Ctrl+Shift+( )', () => splitPane(id, 'row')),
        mkBtn('<span class="icon-split h"></span>', 'Split top/bottom (Ctrl+Shift+) )', () => splitPane(id, 'col')),
        mkBtn('&times;', 'Close pane (Ctrl+Shift+X). The file stays in the explorer.', () => closePane(id), 'close'),
    );

    head.append(title, count, sel, actions);
    const lintable = meta || isJsonName(doc.name);
    const markdown = !meta && isMarkdownName(doc.name);
    if (markdown) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'md-toggle';
        toggle.innerHTML = `${MD_ICON}<span>Render</span>`;
        toggle.title = 'Toggle rendered Markdown / raw text (Ctrl+Shift+V)';
        toggle.addEventListener('click', (e) => { e.stopPropagation(); toggleMarkdown(id); });
        title.after(toggle);
    }
    if (doc.scratch) {
        const tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'scratch-tag';
        tag.textContent = 'Scratch · not saved';
        tag.title = 'This file only exists until you reload or close the page. Click to keep it as a saved file.';
        tag.addEventListener('click', (e) => { e.stopPropagation(); keepScratch(id); });
        title.after(tag);
    }
    if (lintable) {
        const st = document.createElement('button');
        st.type = 'button';
        st.className = 'pane-lint-status';
        st.addEventListener('click', (e) => { e.stopPropagation(); jumpToProblem(id, 0); });
        count.after(st);
    }
    head.addEventListener('mousedown', (e) => {
        if (name.isContentEditable && e.target === name) return;
        if (!e.target.closest('button')) { e.preventDefault(); focusPane(id); }
    });

    const ta = document.createElement('textarea');
    ta.value = doc.text;
    // Use the browser's spelling suggestions for text; JSON keeps its existing lint checks.
    const useCustomSpelling = CUSTOM_SPELLCHECK && !lintable;
    ta.spellcheck = !lintable && !useCustomSpelling;
    ta.placeholder = 'Start typing...';
    if (lintable) ta.placeholder = '{ }';
    const snapBtn = mkBtn(IMAGE_ICON, 'Snapshot: save this window (or part of it) as a PNG', () => toggleSnapshot(id), 'snap');
    snapBtn.setAttribute('aria-pressed', 'false');
    if (meta) {
        actions.prepend(snapBtn, buildZoomControls(id));
    } else {
        loadFont(doc.font);
        ta.style.fontFamily = fontFor(doc.font).stack;
        const colors = FILE_COLORS.map(setting => buildColorInput(id, pane, setting));
        actions.prepend(snapBtn, buildFontSelect(id, ta), ...colors, buildZoomControls(id));
    }
    ta.addEventListener('focus', () => setFocused(id));
    ta.addEventListener('input', () => {
        doc.text = ta.value;
        if (!meta) {
            doc.modified = Date.now();
            syncMeta(id);
        }
        if (lintable) lintSoon(id);
        if (useCustomSpelling) { spellSoon(id); hideSpellPopup(); }
        if (markdown && doc.mdRender) renderMarkdownSoon(id);
        saveSoon();
        updateCounts(id);
    });
    // When you leave a valid metadata file, tidy it back into standard form.
    if (meta) ta.addEventListener('blur', () => { if (!doc.error) syncMeta(doc.owner, { force: true }); });
    if (lintable) ta.addEventListener('scroll', () => scrollLint(id), { passive: true });
    if (useCustomSpelling) wireSpellHover(id, ta);
    if (!lintable) wireCompletion(id, ta);   // does nothing while turned off in the Autocomplete panel
    ['select', 'keyup', 'mouseup', 'blur'].forEach(ev => ta.addEventListener(ev, () => updateCounts(id)));
    ta.addEventListener('scroll', savePositionSoon, { passive: true });
    ta.addEventListener('keydown', (e) => {
        if (completionKey(id, e)) return;   // Tab / arrows / Esc while a word completion is showing
        if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault();
            ta.setRangeText('\t', ta.selectionStart, ta.selectionEnd, 'end');
            ta.dispatchEvent(new Event('input'));
        }
    });

    // Drop a file from the explorer (or from your computer) onto a pane to open it there.
    const accepts = (e) => e.dataTransfer.types.includes(ITEM_MIME) || e.dataTransfer.types.includes('Files');
    pane.addEventListener('dragover', (e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        pane.classList.add('drop-target');
    });
    pane.addEventListener('dragleave', (e) => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('drop-target'); });
    pane.addEventListener('drop', (e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        pane.classList.remove('drop-target');
        const raw = e.dataTransfer.getData(ITEM_MIME);
        if (raw) {
            const item = [].concat(JSON.parse(raw)).find(it => it.type === 'file');
            if (item) openFile(item.id, { pane: id });
        } else if (e.dataTransfer.files.length) {
            importFiles(e.dataTransfer.files, doc.folder ?? null, id);
        }
    });

    editors.set(id, ta);
    const body = document.createElement('div');
    body.className = 'pane-body';
    if (lintable) body.append(...buildLintLayer(id, ta));
    else if (useCustomSpelling) body.append(buildSpellLayer(id, ta));
    else body.append(ta);
    if (markdown) body.append(buildMarkdownView(id));
    if (!lintable) attachRunOn(id, ta, body);   // purple run-on underlines (when turned on in the Autocomplete panel)
    pane.append(head, body);
    if (!meta) applyDocColors(doc, pane);
    updatePaneTitle(id, pane);
    applyZoom(doc, pane);
    if (markdown) applyMarkdownMode(id, pane);
    if (lintable) requestAnimationFrame(() => lintNow(id));   // needs layout for marker positions
    else if (useCustomSpelling) requestAnimationFrame(() => spellNow(id));
    return pane;
}

function updatePaneTitle(id, pane = workspace.querySelector(`.pane[data-id="${id}"]`)) {
    const doc = state.docs[id];
    if (!pane || !doc) return;
    const p = folderPath(doc.folder);
    pane.querySelector('.pane-path').textContent = p ? `${p}/` : '';
    pane.querySelector('.pane-name').textContent = doc.name;
    pane.querySelector('.pane-title').title = p ? `${p}/${doc.name}` : doc.name;
    pane.querySelector('textarea').setAttribute('aria-label', doc.name);
}

function setFocused(id) {
    queueMicrotask(updateHints);
    if (state.focused !== id) {
        state.focused = id;
        setSel(isEmptyPane(id) ? null : { type: 'file', id });
        savePositionSoon();
        renderTree();
    }
    workspace.querySelectorAll('.pane').forEach(p => p.classList.toggle('focused', p.dataset.id === id));
}

function focusPane(id) {
    const ta = editors.get(id);
    const rendered = ta?.closest('.pane')?.classList.contains('md-rendered');
    const el = rendered ? ta.closest('.pane').querySelector('.md-preview')
        : ta || workspace.querySelector(`.pane[data-id="${id}"]`);
    if (!el) return;
    setFocused(id);
    el.focus({ preventScroll: true });
}

// ---- Markdown: Render toggle ----
// .md files get a "Render" button. On: the window shows the formatted Markdown (kept up to date
// with the file). Off: the raw text with all the ** and # visible. Saved per file (doc.mdRender).
// Rendering uses marked + DOMPurify, kept in ./vendor so it also works offline.
const isMarkdownName = (name) => /\.(md|markdown)$/i.test(name || '');
let markdownLibs = null;
function loadMarkdownLibs() {
    if (window.marked && window.DOMPurify) return Promise.resolve();
    markdownLibs ||= Promise.all(['vendor/marked.min.js', 'vendor/purify.min.js?rev=3.5.1'].map(src => new Promise((ok, fail) => {
        const sc = document.createElement('script');
        sc.src = src;
        sc.onload = ok;
        sc.onerror = () => fail(new Error(`Couldn't load ${src}`));
        document.head.append(sc);
    })));
    return markdownLibs;
}

function buildMarkdownView(id) {
    const view = document.createElement('article');
    view.className = 'md-preview';
    view.tabIndex = 0;
    view.setAttribute('aria-label', 'Rendered Markdown');
    view.addEventListener('focus', () => setFocused(id));
    // Double-click the rendered text to jump back to editing the raw text.
    view.addEventListener('dblclick', () => toggleMarkdown(id, false));
    return view;
}

const mdTimers = new Map();
function renderMarkdownSoon(id) {
    clearTimeout(mdTimers.get(id));
    mdTimers.set(id, setTimeout(() => renderMarkdown(id), 120));
}

const MARKDOWN_SANITIZE = {
    ALLOWED_TAGS: ['a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'input', 'li', 'ol', 'p', 'pre', 'span', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'],
    ALLOWED_ATTR: ['align', 'checked', 'class', 'data-md-image', 'disabled', 'href', 'start', 'title', 'type'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
};

function markdownImageSource(href) {
    if (!href.trim()) return null;
    if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/]+={0,2}$/i.test(href)) return { url: href, remote: false };
    try {
        const url = new URL(href, document.baseURI);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
            return { url: url.href, remote: true };
        }
    } catch { /* Unsupported or malformed image URL. */ }
    return null;
}

function showMarkdownImage({ slot, url, alt, title }) {
    const img = document.createElement('img');
    img.alt = alt;
    if (title) img.title = title;
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    slot.replaceWith(img);
}

function buildSafeMarkdown(text, view) {
    const images = [];
    const renderer = new window.marked.Renderer();
    renderer.html = html => escapeHtml(html);
    // Keep image URLs out of the HTML entirely until the reader opts in.
    // Preserve Marked's already-escaped entities, but prevent any literal markup.
    const escapeImageText = value => value.replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
    renderer.image = (href, title, alt) => {
        const index = images.push(href) - 1;
        return `<span data-md-image="${index}"${title ? ` title="${escapeImageText(title)}"` : ''}>${escapeImageText(alt)}</span>`;
    };
    const html = window.marked.parse(text, { gfm: true, breaks: false, renderer });
    const fragment = window.DOMPurify.sanitize(html, MARKDOWN_SANITIZE);
    for (const link of fragment.querySelectorAll('a[href]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    }
    // Task-list checkboxes are display-only.
    for (const checkbox of fragment.querySelectorAll('input[type="checkbox"]')) checkbox.disabled = true;

    const pending = [];
    for (const slot of fragment.querySelectorAll('[data-md-image]')) {
        const source = markdownImageSource(images[Number(slot.dataset.mdImage)] ?? '');
        const alt = slot.textContent;
        const image = { slot, url: source?.url, alt, title: slot.title };
        if (source && !source.remote) {
            showMarkdownImage(image);
        } else {
            slot.className = 'md-image-placeholder';
            slot.textContent = (source ? 'Remote image blocked' : 'Image unavailable') + (alt ? `: ${alt}` : '');
            if (source) pending.push(image);
        }
    }
    if (pending.length) {
        const notice = document.createElement('div');
        notice.className = 'md-image-notice';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn';
        button.textContent = 'Load remote images';
        button.addEventListener('click', () => {
            pending.forEach(showMarkdownImage);
            notice.remove();
            view.focus({ preventScroll: true });
        });
        notice.append('Remote images are blocked for your privacy. ', button);
        fragment.prepend(notice);
    }
    return fragment;
}

async function renderMarkdown(id, view = workspace.querySelector(`.pane[data-id="${id}"] .md-preview`)) {
    const doc = state.docs[id];
    if (!view || !doc) return;
    try {
        await loadMarkdownLibs();
    } catch (err) {
        view.innerHTML = '<p class="md-error"></p>';
        view.firstChild.textContent = `Couldn't load the Markdown renderer (${err.message}).`;
        return;
    }
    if (!doc.mdRender || state.docs[id] !== doc) return;
    const text = editors.get(id)?.value ?? doc.text;
    if (text.trim()) view.replaceChildren(buildSafeMarkdown(text, view));
    else view.innerHTML = '<p class="md-empty">Nothing to render yet. Turn off Render to write.</p>';
}

function applyMarkdownMode(id, pane = workspace.querySelector(`.pane[data-id="${id}"]`)) {
    const doc = state.docs[id];
    if (!pane || !doc) return;
    const on = !!doc.mdRender;
    pane.classList.toggle('md-rendered', on);
    const toggle = pane.querySelector('.md-toggle');
    toggle?.setAttribute('aria-pressed', on);
    if (toggle) toggle.lastChild.textContent = on ? 'Rendered' : 'Render';
    const preview = pane.querySelector('.md-preview');
    if (preview) {
        // Body and headings both follow the file's font; without one, the site defaults apply.
        const stack = doc.font ? fontFor(doc.font).stack : '';
        preview.style.fontFamily = stack;
        if (stack) preview.style.setProperty('--md-font', stack);
        else preview.style.removeProperty('--md-font');
    }
    if (on) renderMarkdown(id, preview);   // pass the view: the pane may not be on the page yet
}

function toggleMarkdown(id, force) {
    queueMicrotask(updateHints);
    const doc = state.docs[id];
    const pane = workspace.querySelector(`.pane[data-id="${id}"]`);
    const ta = editors.get(id);
    if (!doc || !pane || !ta) return;
    const view = pane.querySelector('.md-preview');
    const on = force === undefined ? !doc.mdRender : force;
    if (on === !!doc.mdRender) return;
    // Keep roughly the same place in the document when switching.
    const from = on ? ta : view;
    const ratio = from.scrollHeight > from.clientHeight ? from.scrollTop / (from.scrollHeight - from.clientHeight) : 0;
    if (on) doc.mdRender = true; else delete doc.mdRender;
    applyMarkdownMode(id, pane);
    const to = on ? view : ta;
    to.focus({ preventScroll: true });
    // Scroll once the newly shown view has its size.
    requestAnimationFrame(() => { to.scrollTop = ratio * (to.scrollHeight - to.clientHeight); });
    saveNow();
}

// ---- Spell check (our own, so suggestions can show on hover) ----
// Misspelled words get an underline drawn on a copy of the text behind the textarea (the same
// trick as the JSON checker). Hover one for a moment to see the top 3 fixes; click to apply.
// Right-click is left as the normal browser menu.
const CUSTOM_SPELLCHECK = false;   // Disabled for now (spell.js is loaded for word completion).
const spellViews = new Map();   // file id -> { ta, backdrop, misses: [{ start, end, word }], timer }
const ignoredWords = new Set();  // "Ignore" (this session only)
const SPELL_HOVER_MS = 350;

function userKnows(word) {
    const dict = state.dictionary;
    return ignoredWords.has(word.toLowerCase()) || dict.includes(word) || dict.includes(word.toLowerCase());
}

// Words worth checking: skips URLs, emails, code (Markdown `code` and ``` blocks), YAML keys,
// ALLCAPS acronyms, camelCase/snake_case identifiers, and anything touching digits.
function findMisspellings(text, name) {
    const skip = [];
    const mark = (re) => { for (const m of text.matchAll(re)) skip.push([m.index, m.index + m[0].length]); };
    mark(/\b(?:https?:\/\/|www\.)\S+/gi);
    mark(/\S+@\S+\.\S+/g);
    if (isMarkdownName(name)) { mark(/```[\s\S]*?(?:```|$)/g); mark(/`[^`\n]*`/g); mark(/\]\([^)]*\)/g); }
    if (/\.ya?ml$/i.test(name)) mark(/^\s*[\w.-]+(?=\s*:)/gm);
    skip.sort((a, b) => a[0] - b[0]);
    const misses = [];
    let si = 0;
    for (const m of text.matchAll(/[A-Za-z\u00C0-\u024F]+(?:['\u2019][A-Za-z\u00C0-\u024F]+)*/g)) {
        const start = m.index, end = start + m[0].length, word = m[0];
        while (si < skip.length && skip[si][1] <= start) si++;
        if (si < skip.length && skip[si][0] < end) continue;
        if (word.length < 2) continue;
        const before = text[start - 1], after = text[end];
        if (/[\w$\\]/.test(before || '') || /[\w$]/.test(after || '')) continue;       // part of an identifier / number
        if (/[a-z][A-Z]/.test(word) || /^[A-Z]{2,}$/.test(word.replace(/['\u2019]s$/, ''))) continue;   // camelCase, ACRONYM
        if (Spell.check(word) || userKnows(word)) continue;
        misses.push({ start, end, word });
        if (misses.length > 2000) break;
    }
    return misses;
}

function buildSpellLayer(id, ta) {
    const area = document.createElement('div');
    area.className = 'lint-area spell-area';
    const backdrop = document.createElement('div');
    backdrop.className = 'lint-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    area.append(backdrop, ta);
    const view = { ta, backdrop, misses: [], timer: 0 };
    spellViews.set(id, view);
    ta.addEventListener('scroll', () => { backdrop.scrollTop = ta.scrollTop; backdrop.scrollLeft = ta.scrollLeft; hideSpellPopup(); }, { passive: true });
    new ResizeObserver(() => { if (spellViews.get(id) === view) spellSoon(id); }).observe(ta);
    return area;
}

function spellSoon(id) {
    const v = spellViews.get(id);
    if (!v) return;
    clearTimeout(v.timer);
    v.timer = setTimeout(() => spellNow(id), 300);
}

function spellNow(id) {
    const v = spellViews.get(id);
    const doc = state.docs[id];
    if (!v || !doc || !v.ta.isConnected || !window.Spell) return;
    if (!Spell.ready) { Spell.load().then(() => spellNow(id)).catch(err => console.warn('Spell check unavailable:', err)); return; }
    const { ta, backdrop } = v;
    const text = ta.value;
    v.misses = findMisspellings(text, doc.name);
    let html = '', pos = 0;
    v.misses.forEach((m, i) => {
        html += escapeHtml(text.slice(pos, m.start)) + `<mark class="spell-mark" data-i="${i}">${escapeHtml(text.slice(m.start, m.end))}</mark>`;
        pos = m.end;
    });
    backdrop.innerHTML = html + escapeHtml(text.slice(pos)) + ' \n';
    const cs = getComputedStyle(ta);
    Object.assign(backdrop.style, {
        font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, tabSize: cs.tabSize,
        padding: cs.padding, width: `${ta.clientWidth}px`, height: `${ta.clientHeight}px`,
    });
    backdrop.scrollTop = ta.scrollTop;
    backdrop.scrollLeft = ta.scrollLeft;
}

function respellAll() { for (const id of spellViews.keys()) spellNow(id); }

// Which misspelling (if any) is under the mouse.
function missAt(id, x, y) {
    const v = spellViews.get(id);
    if (!v) return null;
    for (const markEl of v.backdrop.querySelectorAll('.spell-mark')) {
        for (const r of markEl.getClientRects()) {
            if (x >= r.left && x <= r.right && y >= r.top - 2 && y <= r.bottom + 2) {
                return { miss: v.misses[Number(markEl.dataset.i)], rect: r };
            }
        }
    }
    return null;
}

function wireSpellHover(id, ta) {
    let hoverTimer = 0, current = null, frame = 0;
    ta.addEventListener('mousemove', (e) => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const hit = missAt(id, e.clientX, e.clientY);
            if (hit?.miss === current) return;
            current = hit?.miss || null;
            clearTimeout(hoverTimer);
            if (!hit) { hideSpellPopupSoon(); return; }
            cancelHideSpellPopup();
            hoverTimer = setTimeout(() => showSpellPopup(id, hit.miss, hit.rect), SPELL_HOVER_MS);
        });
    });
    ta.addEventListener('mouseleave', () => { clearTimeout(hoverTimer); current = null; hideSpellPopupSoon(); });
    ta.addEventListener('keydown', (e) => {
        // Ctrl+. on a misspelled word shows its suggestions from the keyboard.
        if ((e.ctrlKey || e.metaKey) && e.key === '.') {
            const v = spellViews.get(id);
            const miss = v?.misses.find(m => ta.selectionStart >= m.start && ta.selectionStart <= m.end);
            if (!miss) return;
            e.preventDefault();
            const markEl = v.backdrop.querySelector(`.spell-mark[data-i="${v.misses.indexOf(miss)}"]`);
            if (markEl) showSpellPopup(id, miss, markEl.getClientRects()[0], { focus: true });
        } else if (e.key !== 'Shift' && e.key !== 'Control') hideSpellPopup();
    });
    // Touch screens have no hover: tapping inside a misspelled word shows the suggestions.
    ta.addEventListener('click', () => {
        if (!matchMedia('(hover: none)').matches) return;
        const v = spellViews.get(id);
        const miss = v?.misses.find(m => ta.selectionStart >= m.start && ta.selectionStart <= m.end);
        const markEl = miss && v.backdrop.querySelector(`.spell-mark[data-i="${v.misses.indexOf(miss)}"]`);
        if (markEl) showSpellPopup(id, miss, markEl.getClientRects()[0]);
    });
}

// ---- The hover popup ----
const spellPop = CUSTOM_SPELLCHECK ? document.createElement('div') : null;
let spellHideTimer = 0;
if (spellPop) {
    spellPop.id = 'spell-pop';
    spellPop.setAttribute('role', 'menu');
    spellPop.hidden = true;
    document.body.append(spellPop);
    spellPop.addEventListener('mouseenter', cancelHideSpellPopup);
    spellPop.addEventListener('mouseleave', hideSpellPopupSoon);
    spellPop.addEventListener('keydown', (e) => {
        const btns = [...spellPop.querySelectorAll('button')];
        const i = btns.indexOf(document.activeElement);
        if (e.key === 'Escape') { const id = spellPop.dataset.pane; hideSpellPopup(); editors.get(id)?.focus(); }
        else if (e.key === 'ArrowDown') btns[(i + 1) % btns.length]?.focus();
        else if (e.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length]?.focus();
        else return;
        e.preventDefault();
    });
    window.addEventListener('blur', hideSpellPopup);
    window.addEventListener('resize', hideSpellPopup);
}

function cancelHideSpellPopup() { clearTimeout(spellHideTimer); }
function hideSpellPopupSoon() { clearTimeout(spellHideTimer); spellHideTimer = setTimeout(hideSpellPopup, 250); }
function hideSpellPopup() { clearTimeout(spellHideTimer); if (spellPop) spellPop.hidden = true; }

function showSpellPopup(id, miss, rect, { focus = false } = {}) {
    if (!miss || !rect) return;
    const suggestions = Spell.suggest(miss.word, 3);
    spellPop.replaceChildren();
    spellPop.dataset.pane = id;
    const head = document.createElement('div');
    head.className = 'spell-word';
    head.textContent = miss.word;
    spellPop.append(head);
    const mk = (label, cls, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.setAttribute('role', 'menuitem');
        b.textContent = label;
        b.addEventListener('mousedown', (e) => e.preventDefault());   // keep the caret where it is
        b.addEventListener('click', () => { hideSpellPopup(); fn(); });
        return b;
    };
    if (suggestions.length) suggestions.forEach(s => spellPop.append(mk(s, 'spell-fix', () => applySpellFix(id, miss, s))));
    else { const none = document.createElement('div'); none.className = 'spell-none'; none.textContent = 'No suggestions'; spellPop.append(none); }
    const sep = document.createElement('hr');
    spellPop.append(sep,
        mk('Add to Dictionary', 'spell-action', () => { state.dictionary.push(miss.word); saveNow(); respellAll(); }),
        mk('Ignore', 'spell-action', () => { ignoredWords.add(miss.word.toLowerCase()); respellAll(); }),
    );
    spellPop.hidden = false;
    const pw = spellPop.offsetWidth, ph = spellPop.offsetHeight;
    const below = rect.bottom + 4 + ph < innerHeight;
    spellPop.style.left = `${Math.max(4, Math.min(rect.left, innerWidth - pw - 4))}px`;
    spellPop.style.top = `${below ? rect.bottom + 4 : Math.max(4, rect.top - ph - 4)}px`;
    if (focus) spellPop.querySelector('button')?.focus();
}

// Replace the word, keeping Ctrl+Z working (execCommand goes through the undo history).
function applySpellFix(id, miss, replacement) {
    const ta = editors.get(id);
    if (!ta || ta.value.slice(miss.start, miss.end) !== miss.word) { spellNow(id); return; }
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(miss.start, miss.end);
    const ok = document.execCommand && document.execCommand('insertText', false, replacement);
    if (!ok) {
        ta.setRangeText(replacement, miss.start, miss.end, 'end');
        ta.dispatchEvent(new Event('input'));
    }
}

// ---- Word completion ----
// While you type a word, count how many dictionary words start with what you have so far. Once that
// drops to the set limit or fewer, list them under the caret: Tab accepts, Up/Down pick, Esc hides.
// Settings live in state.autocomplete (see AC_DEFAULTS):
//   enabled, max (show the list at this many words left or fewer), minPrefix (letters typed first),
//   rememberSec (how long a filled-in word can still be cycled after you move away).
const acCfg = () => state.autocomplete;
const acStats = { lookups: 0, last: null, fixChecks: 0, lastFix: null, runOns: 0, runOnMs: 0 };   // for the panel: last prefix looked up, its count, time taken
// Words Tab filled in lately: { id, start, word, words, index, typed, len (text length then), until }.
// Put the caret back at the end of one (or delete what you typed after it) and Tab cycles it again.
const recentFills = [];
// current: the text now sitting at start..end (what you typed, or the word Tab put in).
// cycling: a word was just accepted; Tab again swaps it for the next option in the same list.
// While cycling, the word just gets an underline with a small tab under it (mark), not the whole list,
// unless that tab was clicked (expanded).
// kind: 'complete' (finishing a word) or 'fix' (replacing a misspelled one); after: how far past the
// word the caret may be for Tab to still cycle it.
const completion = { id: null, kind: 'complete', after: 0, start: 0, end: 0, typed: '', current: '', words: [], index: 0, cycling: false, expanded: false, el: null, mark: null };

function wireCompletion(id, ta) {
    ta.addEventListener('input', (e) => {
        if (!e.inputType?.startsWith('insert') || e.inputType === 'insertFromPaste') {
            hideCompletion();
            if (pendingFix && !pendingFixValid(id)) clearPendingFix();
            if (e.inputType?.startsWith('delete')) restoreFill(id, ta);   // backspaced back to a filled word
            return;
        }
        if (pendingFix && !pendingFixValid(id)) clearPendingFix();
        updateCompletion(id, ta);
        // Just finished a word (space, punctuation, Enter)? If it isn't a real word, offer fixes.
        const sep = e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph' ? '\n' : e.data;
        if (sep && /^[\s.,;:!?)\]}"”]+$/.test(sep)) checkLastWord(id, ta);
    });
    ['blur', 'mousedown', 'scroll'].forEach(ev => ta.addEventListener(ev, () => { hideCompletion(); clearPendingFix(); }, { passive: true }));
    // Arrowing or clicking back onto a filled word shows its marker again.
    ta.addEventListener('keyup', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) && completion.id !== id) restoreFill(id, ta);
    });
    ta.addEventListener('mouseup', () => setTimeout(() => { if (completion.id !== id) restoreFill(id, ta); }));
}

// Remember the word Tab just put in (each Tab restarts its 5 seconds).
function rememberFill(ta) {
    const c = completion;
    pruneFills();
    const i = recentFills.findIndex(f => f.id === c.id && f.start === c.start);
    if (i >= 0) recentFills.splice(i, 1);
    recentFills.push({ id: c.id, kind: c.kind, start: c.start, word: c.current, words: c.words, index: c.index, typed: c.typed, len: ta.value.length, until: Date.now() + acCfg().rememberSec * 1000 });
}

function pruneFills() {
    const now = Date.now();
    for (let i = recentFills.length - 1; i >= 0; i--) if (recentFills[i].until < now) recentFills.splice(i, 1);
}

// The remembered word the caret is in (or just after), if it's still there unchanged.
// Edits earlier in the text shift it, so also look where it would have moved to.
function findFill(id, ta) {
    pruneFills();
    const caret = ta.selectionStart, text = ta.value;
    if (caret !== ta.selectionEnd) return null;
    for (let i = recentFills.length - 1; i >= 0; i--) {
        const f = recentFills[i];
        if (f.id !== id) continue;
        for (const s of new Set([f.start, f.start + text.length - f.len])) {
            const e = s + f.word.length;
            if (s < 0 || caret <= s || caret > e || text.slice(s, e) !== f.word) continue;
            if (/[\w'\u2019]/.test(text[s - 1] || '') || /[\w'\u2019]/.test(text[e] || '')) continue;   // now part of a longer word
            f.start = s;
            f.len = text.length;
            return f;
        }
    }
    return null;
}

// Pick a remembered word back up: show its marker, ready for Tab to move to the next option.
function restoreFill(id, ta) {
    if (!acCfg().enabled || !ta) return false;
    const f = findFill(id, ta);
    if (!f) return false;
    Object.assign(completion, { id, kind: f.kind, start: f.start, end: f.start + f.word.length, after: 0, typed: f.typed, current: f.word, words: f.words, index: f.index, cycling: true, expanded: false });
    showCompletion(ta);
    return true;
}

function updateCompletion(id, ta) {
    if (!window.Spell || !acCfg().enabled) { hideCompletion(); return; }
    const { max, minPrefix } = acCfg();
    if (!Spell.ready) { Spell.load().catch(err => console.warn('Word completion unavailable:', err)); hideCompletion(); return; }
    const end = ta.selectionStart;
    if (end !== ta.selectionEnd) { hideCompletion(); return; }
    const text = ta.value;
    // Only at the end of a word, and not inside identifiers or numbers.
    if (/[\w'\u2019]/.test(text[end] || '')) { hideCompletion(); return; }
    const m = /[A-Za-z]+(?:['\u2019][A-Za-z]*)*$/.exec(text.slice(Math.max(0, end - 60), end));
    const typed = m?.[0] || '';
    const start = end - typed.length;
    if (typed.length < minPrefix || /[\w$\\]/.test(text[start - 1] || '')) { hideCompletion(); return; }
    const t0 = performance.now();
    const { count, words } = Spell.complete(typed, max);
    acStats.lookups++;
    acStats.last = { prefix: typed, count, ms: performance.now() - t0 };
    if (!acPanel.hidden) renderAcStats();
    const lower = typed.toLowerCase();
    const list = count <= max ? words.filter(w => w.toLowerCase() !== lower).map(w => matchCase(typed, w)) : [];
    if (!list.length) { hideCompletion(); return; }
    Object.assign(completion, { id, kind: 'complete', start, end, after: 0, typed, current: typed, words: list, index: 0, cycling: false, expanded: false });
    showCompletion(ta);
}

// ---- Fixing a misspelled word ----
// Runs only when you finish a word (type a space, punctuation or Enter after it) and that word
// isn't in the dictionary. Suggestions come from Spell.suggest(): one-letter-off variants first,
// then a trie search for words further away. The list works like completion: Tab swaps the word,
// Tab again tries the next fix, and the last option puts back what you typed.
const FIX_SUGGESTIONS = 5;
const lastFixCache = { key: '', fixes: null };
function checkLastWord(id, ta) {
    if (!window.Spell || !acCfg().enabled || !acCfg().fix || completion.id === id) return;
    if (!Spell.ready) { Spell.load().catch(() => {}); return; }
    const caret = ta.selectionStart;
    if (caret !== ta.selectionEnd) return;
    const text = ta.value;
    // Step back over what was typed after the word: "lgiht" + ". " still finds "lgiht".
    let end = caret;
    while (end > 0 && caret - end < 4 && /[\s.,;:!?)\]}"”]/.test(text[end - 1])) end--;
    const sepLen = caret - end;
    const m = /[A-Za-z\u00C0-\u024F]+(?:['\u2019][A-Za-z\u00C0-\u024F]+)*$/.exec(text.slice(Math.max(0, end - 60), end));
    if (!m) return;
    const word = m[0], start = end - word.length;
    // Finished another word: count it against the fix hint's lifetime ("word." then " " is one word).
    if (pendingFix && (pendingFix.id !== id || start < pendingFix.start)) clearPendingFix();
    else if (pendingFix && start > pendingFix.start && start !== pendingFix.counted) {
        pendingFix.counted = start;
        if (--pendingFix.wordsLeft <= 0) clearPendingFix();
    }
    if (word.length < 2 || /[\w$\\@\/.`-]/.test(text[start - 1] || '')) return;               // part of an identifier, path, URL, email
    if (/[a-z][A-Z]/.test(word) || /^[A-Z]{2,}$/.test(word.replace(/['\u2019]s$/, ''))) return;   // camelCase, ACRONYM
    if (/^(https?|ftp|file|mailto|ssh|git)$/i.test(word) && text[end] === ':') return;           // "https:" (the // comes next)
    if (Spell.check(word) || userKnows(word)) return;
    if (((text.slice(0, start).match(/```/g) || []).length % 2) === 1) return;                  // inside a code block
    // "teh." then " " asks about the same word twice; reuse the first answer.
    const key = `${id}:${start}:${word}`;
    let fixes = lastFixCache.key === key ? lastFixCache.fixes : null;
    if (!fixes) {
        const t0 = performance.now();
        fixes = Spell.suggest(word, FIX_SUGGESTIONS);
        Object.assign(lastFixCache, { key, fixes });
        acStats.fixChecks++;
        acStats.lastFix = { word, found: fixes.length, ms: performance.now() - t0 };
    }
    if (!acPanel.hidden) renderAcStats();
    if (!fixes.length) return;
    Object.assign(completion, {
        id, kind: 'fix', start, end, after: sepLen, typed: word, current: word,
        words: [...fixes, word], index: 0, cycling: false, expanded: false,   // last option: keep what you typed
    });
    showCompletion(ta);
    showPendingFix(id, ta, { start, end, word, fixes });
}

// ---- The fix hint above a misspelled word ----
// The best fix floats above the word ("⇥ light") from when it's spotted until you've finished a few
// more words (fixWords, default 5), so you can keep typing and still press Tab to fix it. A newer
// misspelling takes over the hint. (The list under the word closes as soon
// as you type; this stays.) Click it to fix, Esc to ignore the word.
let pendingFix = null;   // { id, start, end, word, fixes, wordsLeft, counted }
const fixHint = document.createElement('button');
fixHint.type = 'button';
fixHint.id = 'fix-hint';
fixHint.hidden = true;
fixHint.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus in the editor
fixHint.addEventListener('click', () => { if (pendingFix) applyPendingFix(); });
document.body.append(fixHint);
window.addEventListener('resize', () => clearPendingFix());

function showPendingFix(id, ta, { start, end, word, fixes }) {
    if (pendingFix?.id === id && pendingFix.start === start) return;   // "teh." then " ": already showing
    pendingFix = { id, start, end, word, fixes, wordsLeft: acCfg().fixWords, counted: start };
    const top = document.createElement('b');
    top.textContent = fixes[0];
    fixHint.replaceChildren('⇥ ', top);
    fixHint.title = `“${word}” isn't in the dictionary. Tab (or click) to change it to “${fixes[0]}”; Esc to ignore.`;
    fixHint.hidden = false;
    // Sit just above the word (the list, when open, is below it). On the first line that overlaps
    // the window's title bar, which is fine; only off the top of the screen does it go below.
    const at = caretRect(ta, start);
    const h = fixHint.offsetHeight;
    const above = at.top - h - 1 >= 2;
    fixHint.style.left = `${Math.max(4, Math.min(at.left - 4, innerWidth - fixHint.offsetWidth - 4))}px`;
    fixHint.style.top = `${above ? at.top - h - 1 : at.bottom + 1}px`;
}

function clearPendingFix() {
    pendingFix = null;
    fixHint.hidden = true;
}

// Still there, unchanged? (Typing before it, or into it, cancels the hint.)
function pendingFixValid(id) {
    const ta = editors.get(id);
    return !!(pendingFix && pendingFix.id === id && ta && ta.value.slice(pendingFix.start, pendingFix.end) === pendingFix.word
        && ta.selectionStart >= pendingFix.end);
}

// Tab with the hint up: swap in the best fix, keeping the caret where you are, and leave the
// usual marker so Tab again tries the next fix.
function applyPendingFix() {
    const { id, start, end, word, fixes } = pendingFix;
    clearPendingFix();
    const ta = editors.get(id);
    if (!ta) return;
    Object.assign(completion, {
        id, kind: 'fix', start, end, after: ta.selectionStart - end, typed: word, current: word,
        words: [...fixes, word], index: 0, cycling: false, expanded: false,
    });
    acceptCompletion();
}

// Keep what you typed, and follow its case: "Enc" -> "Encyclopedia", "ENC" -> "ENCYCLOPEDIA".
// Names keep their capital: "pari" -> "Paris".
function matchCase(typed, word) {
    if (typed.length > 1 && typed === typed.toUpperCase()) return word.toUpperCase();
    if (typed === typed.toLowerCase() && word !== word.toLowerCase()) return word;
    return typed + word.slice(typed.length);
}

function showCompletion(ta) {
    if (completion.cycling && !completion.expanded) { showCompletionMark(ta); return; }
    if (completion.mark) completion.mark.hidden = true;
    let pop = completion.el;
    if (!pop) {
        pop = completion.el = document.createElement('div');
        pop.id = 'complete-pop';
        pop.setAttribute('role', 'listbox');
        pop.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus in the editor
        document.body.append(pop);
        window.addEventListener('resize', hideCompletion);
        window.addEventListener('blur', hideCompletion);
    }
    const list = document.createElement('div');   // scrolls when there are many options; the hint stays put
    list.className = 'complete-list';
    const fix = completion.kind === 'fix';
    list.append(...completion.words.map((w, i) => {
        const item = document.createElement('div');
        item.className = 'complete-item';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(i === completion.index));
        if (fix && i === completion.words.length - 1) {
            item.classList.add('complete-keep');   // the misspelled word itself: "keep what I typed"
            item.textContent = `${w} (keep)`;
        } else if (fix) item.textContent = w;
        else {
            const typedPart = document.createElement('span');
            typedPart.className = 'complete-typed';
            typedPart.textContent = w.slice(0, completion.typed.length);
            item.append(typedPart, w.slice(completion.typed.length));
        }
        item.addEventListener('click', () => { completion.index = i; acceptCompletion(); });
        return item;
    }));
    const hint = document.createElement('div');
    hint.className = 'complete-hint';
    hint.textContent = completion.cycling ? 'Tab for next option · Esc to keep'
        : fix ? 'Tab to fix · ↑↓ to choose · Esc to ignore'
        : completion.words.length > 1 ? 'Tab to accept · ↑↓ to choose' : 'Tab to accept';
    const parts = [list, hint];
    if (fix && !completion.cycling) {
        const head = document.createElement('div');
        head.className = 'complete-head';
        head.textContent = completion.typed;   // shown struck through: "not a word"
        head.title = 'Not in the dictionary';
        parts.unshift(head);
    }
    pop.replaceChildren(...parts);
    pop.hidden = false;
    revealCompletionChoice();
    const caret = caretRect(ta, completion.start);
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    const below = caret.bottom + 4 + ph < innerHeight;
    pop.style.left = `${Math.max(4, Math.min(caret.left, innerWidth - pw - 4))}px`;
    pop.style.top = `${below ? caret.bottom + 4 : Math.max(4, caret.top - ph - 4)}px`;
}

// Scroll the list so the highlighted option is visible.
function revealCompletionChoice() {
    completion.el?.querySelector('.complete-item[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

// After Tab put a word in: underline it and hang a small tab under its end ("⇥ 2/7 ▾") so it's
// clear Tab will try the next option. Clicking the tab opens the full list.
function showCompletionMark(ta) {
    if (completion.el) completion.el.hidden = true;
    let mark = completion.mark;
    if (!mark) {
        mark = completion.mark = document.createElement('div');
        mark.id = 'complete-mark';
        const line = document.createElement('div');
        line.className = 'complete-line';
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'complete-chip';
        chip.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus in the editor
        chip.addEventListener('click', () => {
            const t = editors.get(completion.id);
            if (!t) return;
            completion.expanded = true;
            showCompletion(t);
        });
        mark.append(line, chip);
        document.body.append(mark);
    }
    const chip = mark.querySelector('.complete-chip');
    const n = completion.words.length;
    chip.textContent = `⇥ ${completion.index + 1}/${n} ▾`;
    chip.title = `Not the word you wanted? Press Tab for the next option (${completion.index + 1} of ${n}). Click to see them all.`;
    // Underline the word; if it wraps onto the next line, just hang the tab at its end.
    const s = caretRect(ta, completion.start), e = caretRect(ta, completion.end);
    const oneLine = Math.abs(s.top - e.top) < 2;
    const left = oneLine ? s.left : e.left;
    mark.style.left = `${left}px`;
    mark.style.top = `${e.bottom - 2}px`;
    mark.style.width = `${Math.max(0, e.left - left)}px`;
    mark.hidden = false;
}

function hideCompletion() {
    completion.id = null;
    if (completion.el) completion.el.hidden = true;
    if (completion.mark) completion.mark.hidden = true;
}

// Handles keys while the list is showing. Returns true if the key was used.
function completionKey(id, e) {
    const tab = e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey;
    if (completion.id !== id) {
        // No list showing, but a fix hint is floating over a misspelled word behind you.
        if (pendingFix && !pendingFixValid(id)) clearPendingFix();
        if (pendingFix?.id === id && (tab || e.key === 'Escape')) {
            if (tab) applyPendingFix();
            else { ignoredWords.add(pendingFix.word.toLowerCase()); clearPendingFix(); }
            e.preventDefault();
            e.stopPropagation();
            return true;
        }
        // Nothing showing, but Tab on a word filled in the last few seconds picks it back up.
        if (!(tab && restoreFill(id, editors.get(id)))) return false;
    }
    const n = completion.words.length;
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        // Already accepted one: Tab again (caret still at the end of it) moves to the next option.
        if (completion.cycling) {
            const ta = editors.get(id);
            const caret = ta?.selectionStart;
            // (after: a fix can be cycled from just past the space you typed after the word)
            if (caret !== ta?.selectionEnd || caret <= completion.start || caret > completion.end + completion.after) { hideCompletion(); return false; }
            completion.index = (completion.index + 1) % n;
        }
        acceptCompletion();
    } else if (e.key === 'Escape') {
        // Esc on a misspelling: leave it, and don't flag it again this session.
        if (completion.kind === 'fix' && !completion.cycling) { ignoredWords.add(completion.typed.toLowerCase()); clearPendingFix(); }
        // Esc means "keep this word": forget it so Tab goes back to inserting a tab.
        if (completion.cycling) { const i = recentFills.findIndex(f => f.id === id && f.start === completion.start); if (i >= 0) recentFills.splice(i, 1); }
        hideCompletion();
    }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n > 1) {
        completion.index = (completion.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        if (completion.cycling) acceptCompletion();   // after accepting, arrows swap the word straight away
        else if (completion.el) {
            completion.el.querySelectorAll('.complete-item').forEach((el, i) => el.setAttribute('aria-selected', String(i === completion.index)));
            revealCompletionChoice();
        }
    } else {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) && e.key.length > 1 && e.key !== 'Backspace') hideCompletion();
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
}

// Swap the typed letters for the chosen word, keeping Ctrl+Z working.
// If there are other options, keep the list up so Tab can move on to the next one.
function acceptCompletion() {
    const { id, kind, start, end, after, current, typed, words, index, cycling, expanded } = completion;
    const word = words[index];
    if (kind === 'fix' && pendingFix?.start === start) clearPendingFix();   // fixed from the list
    const ta = editors.get(id);
    hideCompletion();
    if (!ta || !word || ta.value.slice(start, end) !== current) return;
    // Where the caret sits past the word (a fix is made after you've typed the space after it).
    const past = ta.selectionStart === ta.selectionEnd ? Math.max(0, ta.selectionStart - end) : 0;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(start, end);
    const ok = document.execCommand && document.execCommand('insertText', false, word);
    if (!ok) {
        ta.setRangeText(word, start, end, 'end');
        ta.dispatchEvent(new Event('input'));
    }
    hideCompletion();   // the insert fires an input event; don't let it offer completions of the new word
    const newEnd = start + word.length;
    if (past) ta.setSelectionRange(newEnd + past, newEnd + past);
    if (words.length < 2) return;   // nothing else to cycle to
    Object.assign(completion, { id, kind, start, end: newEnd, after: after || 0, typed, current: word, words, index, cycling: true, expanded: cycling && expanded });
    rememberFill(ta);
    showCompletion(ta);
}

// ---- Autocomplete panel (header button, top right) ----
// Change the completion settings on the fly, and see what the dictionary loaded.
const acPanel = $('ac-panel');
const acBtn = $('ac-btn');
const acInputs = {
    max: { el: $('ac-max'), out: $('ac-max-out'), fmt: (v) => `${v} word${v === 1 ? '' : 's'}` },
    minPrefix: { el: $('ac-min'), out: $('ac-min-out'), fmt: (v) => `${v} letter${v === 1 ? '' : 's'}` },
    rememberSec: { el: $('ac-remember'), out: $('ac-remember-out'), fmt: (v) => (v ? `${v} s` : 'off') },
    fixWords: { el: $('ac-fix-words'), out: $('ac-fix-words-out'), fmt: (v) => `${v} word${v === 1 ? '' : 's'}` },
    // Run-on detection works on its own, even with word suggestions off (needs: which switch enables it).
    runOnWords: { el: $('ac-runon-words'), out: $('ac-runon-words-out'), fmt: (v) => `${v} words`, needs: 'runOn' },
    runOnPause: { el: $('ac-runon-pause'), out: $('ac-runon-pause-out'), fmt: (v) => (v ? `+${v} each` : 'no extra'), needs: 'runOn' },
};

function renderAcSettings() {
    const cfg = acCfg();
    $('ac-enabled').checked = cfg.enabled;
    $('ac-fix').checked = cfg.fix;
    $('ac-fix').disabled = !cfg.enabled;
    $('ac-runon').checked = cfg.runOn;
    for (const [key, { el, out, fmt, needs = 'enabled' }] of Object.entries(acInputs)) {
        el.value = cfg[key];
        out.textContent = fmt(cfg[key]);
        el.disabled = !cfg[needs];
    }
    acPanel.classList.toggle('off', !cfg.enabled);
    acPanel.classList.toggle('runon-off', !cfg.runOn);
}

function renderAcStats() {
    const s = window.Spell ? Spell.stats() : { state: 'missing' };
    const n = (v) => Number(v || 0).toLocaleString();
    const ms = (v) => (v < 1 ? `${(v * 1000).toFixed(1)} µs` : `${v.toFixed(v < 10 ? 1 : 0)} ms`);
    const status = {
        missing: 'Spell checker script not loaded',
        idle: 'Not loaded yet (loads the first time you type)',
        loading: 'Loading…',
        ready: `Loaded in ${ms(s.loadMs || 0)}`,
        error: `Failed to load: ${s.error}`,
    }[s.state];
    pruneFills();
    const rows = [['Status', status], ['Source', 'en_US Hunspell (SCOWL)']];
    if (s.state === 'ready') {
        rows.push(
            ['Download size', formatBytes(s.bytes)],
            ['Base words in the .dic', n(s.stems)],
            ['Prefix/suffix rules', n(s.affixRules)],
            ['Word forms loaded', n(s.forms)],
            ['Offered as completions', n(s.completable)],
            ['Never suggested', n(s.hidden)],
            ['Completion index built in', s.indexMs ? ms(s.indexMs) : '—'],
            ['Fix-search trie', s.trieNodes ? `${n(s.trieNodes)} nodes · ${formatBytes(s.trieBytes)} · built in ${ms(s.trieMs)}` : 'not built yet (first misspelling)'],
        );
    }
    const last = acStats.last;
    rows.push(
        ['Lookups this session', n(acStats.lookups)],
        ['Last lookup', last
            ? `“${last.prefix}” → ${n(last.count)} word${last.count === 1 ? '' : 's'} ${last.count && last.count <= acCfg().max ? '(list shown)' : '(over limit)'} in ${ms(last.ms)}`
            : '—'],
        ['Words Tab can re-cycle now', n(recentFills.length)],
        ['Misspellings checked', n(acStats.fixChecks)],
        ['Last misspelling', acStats.lastFix
            ? `“${acStats.lastFix.word}” → ${n(acStats.lastFix.found)} fix${acStats.lastFix.found === 1 ? '' : 'es'} in ${ms(acStats.lastFix.ms)}`
            : '—'],
    );
    if (acCfg().runOn) rows.push(['Run-on sentences flagged', `${n(acStats.runOns)} (checked in ${ms(acStats.runOnMs)})`]);
    if (s.lastFuzzy) rows.push(['Last trie search', `“${s.lastFuzzy.word}”: ${n(s.lastFuzzy.visited)} nodes visited, ${ms(s.lastFuzzy.ms)}`]);
    $('ac-stats').replaceChildren(...rows.flatMap(([k, v]) => {
        const dt = document.createElement('dt'); dt.textContent = k;
        const dd = document.createElement('dd'); dd.textContent = v;
        return [dt, dd];
    }));
    $('ac-load').hidden = !window.Spell || s.state === 'ready' || s.state === 'loading';
}

function formatBytes(b) {
    return b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`;
}

function openAcPanel() {
    renderAcSettings();
    renderAcStats();
    acPanel.style.top = `${Math.round(document.querySelector('header').getBoundingClientRect().bottom + 6)}px`;
    acPanel.hidden = false;
    acBtn.setAttribute('aria-expanded', 'true');
    acBtn.setAttribute('aria-pressed', 'true');
    if (window.Spell && Spell.stats().state === 'loading') Spell.load().then(renderAcStats, renderAcStats);
    $('ac-enabled').focus();
}

function closeAcPanel({ refocus = false } = {}) {
    if (acPanel.hidden) return;
    acPanel.hidden = true;
    acBtn.setAttribute('aria-expanded', 'false');
    acBtn.setAttribute('aria-pressed', 'false');
    if (refocus) acBtn.focus();
}

acBtn.addEventListener('click', () => (acPanel.hidden ? openAcPanel() : closeAcPanel()));
$('ac-close').addEventListener('click', () => closeAcPanel({ refocus: true }));
$('ac-fix').addEventListener('change', (e) => {
    acCfg().fix = e.target.checked;
    if (completion.kind === 'fix') hideCompletion();
    clearPendingFix();
    saveSoon();
});
$('ac-enabled').addEventListener('change', (e) => {
    acCfg().enabled = e.target.checked;
    if (!e.target.checked) { hideCompletion(); clearPendingFix(); recentFills.length = 0; }
    renderAcSettings();
    renderAcStats();
    saveSoon();
});
for (const [key, { el, out, fmt }] of Object.entries(acInputs)) {
    el.addEventListener('input', () => {
        acCfg()[key] = Number(el.value);
        out.textContent = fmt(Number(el.value));
        hideCompletion();
        if (key.startsWith('runOn')) runOnAll();   // see the underlines change as you drag
        renderAcStats();
        saveSoon();
    });
}
$('ac-runon').addEventListener('change', (e) => {
    acCfg().runOn = e.target.checked;
    runOnAll();
    renderAcSettings();
    renderAcStats();
    saveSoon();
});
$('ac-reset').addEventListener('click', () => {
    state.autocomplete = { ...AC_DEFAULTS };
    hideCompletion();
    renderAcSettings();
    renderAcStats();
    saveSoon();
});
$('ac-load').addEventListener('click', () => {
    if (!window.Spell) return;
    const p = Spell.load();
    renderAcStats();
    p.then(renderAcStats, renderAcStats);
});
acPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAcPanel({ refocus: true }); }
});
// Click anywhere else closes it (so you can click into a file and try the new settings right away).
document.addEventListener('pointerdown', (e) => {
    if (!acPanel.hidden && !acPanel.contains(e.target) && !acBtn.contains(e.target)) closeAcPanel();
});

// Screen position of a character in a textarea, by laying out a hidden copy of its text.
function caretRect(ta, pos) {
    const cs = getComputedStyle(ta);
    const mirror = document.createElement('div');
    for (const p of ['font', 'letterSpacing', 'lineHeight', 'tabSize', 'padding', 'border', 'boxSizing', 'textTransform', 'wordSpacing', 'textIndent']) mirror.style[p] = cs[p];
    Object.assign(mirror.style, {
        position: 'fixed', visibility: 'hidden', top: '0', left: '0', overflow: 'hidden',
        width: `${ta.offsetWidth}px`, whiteSpace: cs.whiteSpace === 'pre' ? 'pre' : 'pre-wrap',
        overflowWrap: cs.overflowWrap, wordBreak: cs.wordBreak,
    });
    mirror.textContent = ta.value.slice(0, pos);
    const mark = document.createElement('span');
    mark.textContent = '\u200b';
    mirror.append(mark);
    document.body.append(mirror);
    const r = ta.getBoundingClientRect();
    const top = r.top + mark.offsetTop - ta.scrollTop;
    const left = r.left + mark.offsetLeft - ta.scrollLeft;
    const height = mark.offsetHeight || parseFloat(cs.lineHeight) || 16;
    mirror.remove();
    return { left, top, bottom: top + height };
}

// ---- Run-on sentence detection ----
// A purple underline on sentences that go on too long. Commas and other pauses buy a sentence some
// extra room, but only for a while:
//   - a sentence may have runOnWords words, plus runOnPause more for each pause in it (commas,
//     dashes, parentheses; semicolons and colons count double), up to twice runOnWords; and
//   - however many pauses it has, no stretch between two of them may run longer than runOnWords.
// So "a, b, c" lists and asides are fine, but a comma early on doesn't excuse 30 words without a breath.
// Drawn on a see-through copy of the text laid over the textarea, so the textarea itself is untouched.
const runOnViews = new Map();   // file id -> { ta, layer, marks, timer }

function findRunOns(text, { limit, perPause }) {
    const marks = [];
    // Code blocks don't have sentences.
    const code = [];
    for (const m of text.matchAll(/```[\s\S]*?(?:```|$)/g)) code.push([m.index, m.index + m[0].length]);
    const inCode = (i) => code.some(([a, b]) => i >= a && i < b);
    // Sentences end at . ! ? (plus any closing quote/bracket) or at a line break.
    for (const s of text.matchAll(/[^.!?\n]+(?:[.!?]+["'\u201d\u2019)\]]*)?/g)) {
        const base = s.index;
        if (inCode(base)) continue;
        let words = 0, pauses = 0, run = 0, runStart = -1, first = -1, last = -1;
        const stretches = [];
        const endRun = () => { if (run > limit) stretches.push({ start: runStart, end: last, words: run }); run = 0; };
        // Words, and the things that give a sentence a breather: , ; : ( ) and dashes (not hyphens in words).
        for (const t of s[0].matchAll(/[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019-][A-Za-z0-9\u00C0-\u024F]+)*|[,;:()\u2013\u2014]|\s--?\s/g)) {
            const at = base + t.index, tok = t[0];
            if (/[A-Za-z0-9\u00C0-\u024F]/.test(tok)) {
                words++;
                if (run++ === 0) runStart = at;
                if (first < 0) first = at;
                last = at + tok.length;
            } else {
                if (tok !== ')') pauses += (tok === ';' || tok === ':') ? 2 : 1;   // ( and ) are one aside
                endRun();
            }
        }
        endRun();
        if (!words) continue;
        const budget = Math.min(limit + pauses * perPause, limit * 2);
        if (words > budget) {
            marks.push({ start: first, end: last, why: `Run-on? ${words} words in this sentence. With ${pauses} pause${pauses === 1 ? '' : 's'} (commas etc.) the limit is ${budget}.` });
        } else {
            for (const r of stretches) marks.push({ start: r.start, end: r.end, why: `Run-on? ${r.words} words in a row without a comma or other pause (limit ${limit}).` });
        }
    }
    return marks;
}

function attachRunOn(id, ta, body) {
    const layer = document.createElement('div');
    layer.className = 'runon-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.hidden = true;
    body.append(layer);
    const view = { ta, layer, marks: [], timer: 0 };
    runOnViews.set(id, view);
    ta.addEventListener('input', () => runOnSoon(id));
    ta.addEventListener('scroll', () => { layer.scrollTop = ta.scrollTop; layer.scrollLeft = ta.scrollLeft; }, { passive: true });
    // Re-wrap when the size, font or zoom changes.
    new ResizeObserver(() => { if (runOnViews.get(id) === view) runOnSoon(id); }).observe(ta);
    new MutationObserver(() => runOnSoon(id)).observe(ta, { attributes: true, attributeFilter: ['style'] });
    // Say why, when hovering an underline.
    let frame = 0;
    ta.addEventListener('mousemove', (e) => {
        if (frame || !view.marks.length) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            let why = '';
            for (const el of layer.querySelectorAll('.runon-mark')) {
                if ([...el.getClientRects()].some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) {
                    why = view.marks[Number(el.dataset.i)]?.why || '';
                    break;
                }
            }
            if (ta.title !== why) ta.title = why;
        });
    });
    requestAnimationFrame(() => runOnNow(id));
}

function runOnSoon(id) {
    const v = runOnViews.get(id);
    if (!v) return;
    clearTimeout(v.timer);
    v.timer = setTimeout(() => runOnNow(id), 250);
}

function runOnNow(id) {
    const v = runOnViews.get(id);
    if (!v || !v.ta.isConnected) return;
    const { ta, layer } = v;
    const cfg = acCfg();
    if (!cfg.enabled || !cfg.runOn) {
        if (!layer.hidden) { layer.hidden = true; layer.textContent = ''; v.marks = []; ta.title = ''; }
        return;
    }
    const text = ta.value;
    const t0 = performance.now();
    v.marks = findRunOns(text, { limit: cfg.runOnWords, perPause: cfg.runOnPause });
    acStats.runOnMs = performance.now() - t0;
    acStats.runOns = [...runOnViews.values()].reduce((n, x) => n + x.marks.length, 0);
    let html = '', pos = 0;
    v.marks.forEach((m, i) => {
        html += escapeHtml(text.slice(pos, m.start)) + `<mark class="runon-mark" data-i="${i}">${escapeHtml(text.slice(m.start, m.end))}</mark>`;
        pos = m.end;
    });
    layer.innerHTML = html + escapeHtml(text.slice(pos)) + ' \n';
    // Same box, font and wrapping as the textarea, laid exactly over it.
    const cs = getComputedStyle(ta);
    Object.assign(layer.style, {
        left: `${ta.offsetLeft}px`, top: `${ta.offsetTop}px`, width: `${ta.clientWidth}px`, height: `${ta.clientHeight}px`,
        font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, tabSize: cs.tabSize, padding: cs.padding,
    });
    layer.hidden = false;
    layer.scrollTop = ta.scrollTop;
    layer.scrollLeft = ta.scrollLeft;
    if (!acPanel.hidden) renderAcStats();
}

function runOnAll() { for (const id of runOnViews.keys()) runOnNow(id); }
if (document.fonts) document.fonts.addEventListener('loadingdone', () => runOnAll());

// ---- JSON checking ----
// A small hand-written JSON parser that reports *where* things are wrong (and keeps going
// past the common mistakes so you see several at once). Problems are drawn as a warning
// icon in a gutter beside the line, plus a wavy underline at the exact spot.
const isJsonName = (name) => /\.json$/i.test(name || '');
const WARN_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.6 15.2 14.4H.8z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M8 6v4.2" stroke="#16181a" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="12.3" r="1" fill="#16181a"/></svg>';
const OK_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function lintJSON(text) {
    const problems = [];
    const n = text.length;
    let i = 0;
    class Stop extends Error {}
    const report = (start, end, message, severity = 'error') => {
        if (problems.length < 200) problems.push({ start, end: Math.max(end, start + 1), message, severity });
    };
    const fail = (start, end, message) => { report(start, end, message); throw new Stop(); };
    const eof = (what) => fail(Math.max(0, n - 1), n, `Unexpected end of file${what ? `: ${what}` : ''}`);

    function ws() {
        while (i < n) {
            const c = text[i];
            if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
            if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
                const s = i;
                if (text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; }
                else { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; }
                report(s, i, "Comments aren't allowed in JSON");
                continue;
            }
            break;
        }
    }

    function string() {
        const s = i;
        const quote = text[i];
        if (quote === "'") report(s, s + 1, 'JSON strings must use double quotes (")');
        i++;
        while (i < n) {
            const c = text[i];
            if (c === quote) { i++; return text.slice(s, i); }
            if (c === '\\') {
                const e = text[i + 1];
                if ('"\\/bfnrt'.includes(e) || (quote === "'" && e === "'")) i += 2;
                else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.substr(i + 2, 4))) i += 6;
                else { report(i, i + 2, `Invalid escape "\\${e ?? ''}"`); i += 2; }
                continue;
            }
            if (c === '\n') fail(s, i, 'Unterminated string: missing closing quote');
            if (c < ' ') report(i, i + 1, 'Control characters must be escaped in strings');
            i++;
        }
        fail(s, n, 'Unterminated string: missing closing quote');
    }

    function word() {
        const s = i;
        while (i < n && /[\w$]/.test(text[i])) i++;
        return text.slice(s, i);
    }

    function number() {
        const s = i;
        const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 512));
        if (!m || m[0] === '-') { i++; word(); fail(s, i, 'Invalid number'); }
        i += m[0].length;
        if (i < n && /[\w.]/.test(text[i])) {
            word(); while (i < n && /[\w.]/.test(text[i])) i++;
            fail(s, i, /^-?0\d/.test(text.slice(s, i)) ? 'Numbers can\u2019t have leading zeros' : 'Invalid number');
        }
    }

    function value() {
        ws();
        if (i >= n) eof('expected a value');
        const c = text[i];
        if (c === '{') return object();
        if (c === '[') return array();
        if (c === '"' || c === "'") return string();
        if (c === '-' || (c >= '0' && c <= '9')) return number();
        if (/[A-Za-z_$]/.test(c)) {
            const s = i, w = word();
            if (w === 'true' || w === 'false' || w === 'null') return;
            const hints = { True: 'true', False: 'false', None: 'null', NULL: 'null', Null: 'null', TRUE: 'true', FALSE: 'false' };
            if (hints[w]) fail(s, i, `Use lowercase ${hints[w]} instead of ${w}`);
            if (w === 'undefined' || w === 'NaN' || w === 'Infinity') fail(s, i, `${w} isn't valid JSON`);
            fail(s, i, `Unexpected "${w}": text values need double quotes`);
        }
        fail(i, i + 1, c === ',' ? 'Unexpected comma: expected a value' : `Unexpected character "${c}"`);
    }

    // Shared by arrays and objects: after an item, expect "," or the closer.
    function afterItem(close, itemEnd, startsItem) {
        ws();
        if (text[i] === ',') {
            const comma = i;
            i++;
            ws();
            if (text[i] === close) { report(comma, comma + 1, 'Trailing comma: remove this comma'); i++; return 'done'; }
            return 'next';
        }
        if (text[i] === close) { i++; return 'done'; }
        if (i >= n) eof(`missing "${close}"`);
        if (startsItem(text[i])) { report(Math.max(0, itemEnd - 1), itemEnd, 'Missing comma after this'); return 'next'; }
        fail(i, i + 1, `Expected "," or "${close}" but found "${text[i]}"`);
    }

    function array() {
        i++;
        ws();
        if (text[i] === ']') { i++; return; }
        for (;;) {
            value();
            if (afterItem(']', i, (c) => /[\[{"'\-\dA-Za-z]/.test(c)) === 'done') return;
        }
    }

    function object() {
        i++;
        ws();
        if (text[i] === '}') { i++; return; }
        const keys = new Set();
        for (;;) {
            ws();
            if (i >= n) eof('missing "}"');
            const ks = i;
            let key;
            if (text[i] === '"' || text[i] === "'") {
                const raw = string();
                try { key = JSON.parse(raw[0] === '"' ? raw : `"${raw.slice(1, -1)}"`); } catch { key = raw; }
            } else if (/[A-Za-z_$]/.test(text[i])) {
                key = word();
                report(ks, i, 'Property names must be in double quotes');
            } else {
                fail(i, i + 1, text[i] === ',' ? 'Unexpected comma' : 'Expected a property name in double quotes');
            }
            if (keys.has(key)) report(ks, i, `Duplicate key "${key}"`, 'warning');
            keys.add(key);
            ws();
            if (text[i] === ':') i++;
            else if (text[i] === '=') { report(i, i + 1, 'Use ":" between a key and its value, not "="'); i++; }
            else if (i >= n) eof('expected ":"');
            else fail(i, i + 1, `Expected ":" after "${key}"`);
            value();
            if (afterItem('}', i, (c) => c === '"' || c === "'" || /[A-Za-z_$]/.test(c)) === 'done') return;
        }
    }

    ws();
    if (i >= n) return { problems, empty: true };
    try {
        value();
        ws();
        if (i < n) report(i, i + 1, 'Extra content after the JSON value (only one top-level value is allowed)');
    } catch (e) {
        if (!(e instanceof Stop)) throw e;
    }
    problems.sort((a, b) => a.start - b.start);
    return { problems, empty: false };
}

// ---- Lint rendering: backdrop (underlines) + gutter (warning icons) ----
const lintViews = new Map();   // file id -> { ta, backdrop, gutter, inner, problems, timer }
const escapeHtml = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function buildLintLayer(id, ta) {
    const gutter = document.createElement('div');
    gutter.className = 'lint-gutter';
    const inner = document.createElement('div');
    inner.className = 'lint-gutter-inner';
    gutter.append(inner);
    const area = document.createElement('div');
    area.className = 'lint-area';
    const backdrop = document.createElement('div');
    backdrop.className = 'lint-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    area.append(backdrop, ta);
    const view = { ta, backdrop, gutter, inner, problems: [], timer: 0 };
    lintViews.set(id, view);
    new ResizeObserver(() => { if (lintViews.get(id) === view) lintSoon(id); }).observe(ta);
    return [gutter, area];
}

function lintSoon(id) {
    const v = lintViews.get(id);
    if (!v) return;
    clearTimeout(v.timer);
    v.timer = setTimeout(() => lintNow(id), 150);
}

function lineCol(text, pos) {
    const before = text.slice(0, pos);
    const line = before.split('\n').length;
    return { line, col: pos - before.lastIndexOf('\n') };
}

function lintNow(id) {
    const v = lintViews.get(id);
    const doc = state.docs[id];
    if (!v || !doc || !v.ta.isConnected) return;
    const { ta, backdrop, inner } = v;
    const text = ta.value;
    const { problems, empty } = lintJSON(text);

    // Metadata files: once the syntax is fine, check the settings themselves.
    if (isMeta(id)) {
        let semantic = null;
        if (!empty && !problems.some(p => p.severity === 'error')) semantic = applyMetaText(id);
        else if (empty) semantic = { message: 'Empty file' };
        doc.error = problems.some(p => p.severity === 'error') ? 'syntax' : semantic ? semantic.message : null;
        if (semantic && !empty) {
            const m = semantic.key && new RegExp(`"${semantic.key}"\\s*:\\s*`).exec(text);
            const start = m ? m.index : 0;
            const end = m ? (text.indexOf('\n', start) < 0 ? text.length : text.indexOf('\n', start)) : Math.min(text.length, 1);
            problems.push({ start, end, message: semantic.message, severity: 'error' });
        }
    }
    v.problems = problems;

    // Backdrop: same text, invisible, with marks under problem ranges and an anchor at the
    // start of each problem line (to measure where to put its gutter icon).
    const lineStarts = new Map();   // line start offset -> problems on that line
    for (const p of problems) {
        const ls = text.lastIndexOf('\n', p.start - 1) + 1;
        if (!lineStarts.has(ls)) lineStarts.set(ls, []);
        lineStarts.get(ls).push(p);
    }
    const events = [];
    for (const ls of lineStarts.keys()) events.push({ at: ls, type: 'anchor', ls });
    let lastEnd = -1;
    for (const p of problems) {
        const start = Math.max(p.start, lastEnd), end = Math.min(Math.max(p.end, start + 1), text.length + 1);
        if (start >= end) continue;
        events.push({ at: start, type: 'open', sev: p.severity }, { at: end, type: 'close' });
        lastEnd = end;
    }
    events.sort((a, b) => a.at - b.at || (a.type === 'close' ? -1 : b.type === 'close' ? 1 : 0));
    let html = '', pos = 0;
    const padded = text + ' ';   // gives end-of-file problems something to underline
    for (const e of events) {
        html += escapeHtml(padded.slice(pos, e.at));
        pos = e.at;
        if (e.type === 'anchor') html += `<span class="lint-anchor" data-ls="${e.ls}"></span>`;
        else if (e.type === 'open') html += `<mark class="lint-mark ${e.sev}">`;
        else html += '</mark>';
    }
    html += escapeHtml(padded.slice(pos)) + '\n';
    backdrop.innerHTML = html;

    // Match the textarea's text box exactly.
    const cs = getComputedStyle(ta);
    Object.assign(backdrop.style, {
        font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, tabSize: cs.tabSize,
        padding: cs.padding, width: `${ta.clientWidth}px`, height: `${ta.clientHeight}px`,
    });

    // Gutter: one warning icon per problem line.
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    inner.replaceChildren();
    for (const anchor of backdrop.querySelectorAll('.lint-anchor')) {
        const list = lineStarts.get(Number(anchor.dataset.ls));
        const worst = list.some(p => p.severity === 'error') ? 'error' : 'warning';
        const { line } = lineCol(text, list[0].start);
        const icon = document.createElement('button');
        icon.type = 'button';
        icon.className = `lint-marker ${worst}`;
        icon.innerHTML = WARN_ICON;
        // An empty inline span's box is the font's height, centred in the line box; recover the line's top.
        const lineTop = anchor.offsetTop - (lineHeight - anchor.offsetHeight) / 2;
        icon.style.top = `${lineTop + (lineHeight - 18) / 2}px`;
        icon.title = list.map(p => `Line ${line}, col ${lineCol(text, p.start).col}: ${p.message}`).join('\n');
        icon.setAttribute('aria-label', icon.title);
        icon.addEventListener('mousedown', (e) => e.preventDefault());
        icon.addEventListener('click', () => jumpToProblem(id, problems.indexOf(list[0])));
        inner.append(icon);
    }
    scrollLint(id);

    // Header status.
    const st = workspace.querySelector(`.pane[data-id="${id}"] .pane-lint-status`);
    if (st) {
        const errors = problems.filter(p => p.severity === 'error').length;
        const warnings = problems.length - errors;
        st.classList.toggle('error', errors > 0);
        st.classList.toggle('warning', !errors && warnings > 0);
        st.disabled = !problems.length;
        if (!problems.length) {
            st.innerHTML = `${OK_ICON}<span>${empty ? 'Empty' : isMeta(id) ? 'Valid: settings applied' : 'Valid JSON'}</span>`;
            st.title = '';
        } else {
            const parts = [errors && plural(errors, 'error'), warnings && plural(warnings, 'warning')].filter(Boolean).join(', ');
            const first = problems[0];
            st.innerHTML = `${WARN_ICON}<span></span>`;
            st.lastChild.textContent = `${parts}: line ${lineCol(text, first.start).line}: ${first.message}`;
            st.title = `${problems.map(p => `Line ${lineCol(text, p.start).line}: ${p.message}`).join('\n')}\n\nClick to jump to the first problem.`;
        }
    }
}

function scrollLint(id) {
    const v = lintViews.get(id);
    if (!v) return;
    v.backdrop.scrollTop = v.ta.scrollTop;
    v.backdrop.scrollLeft = v.ta.scrollLeft;
    v.inner.style.transform = `translateY(${-v.ta.scrollTop}px)`;
}

function jumpToProblem(id, index) {
    const v = lintViews.get(id);
    const p = v?.problems[index];
    if (!p) return;
    const { ta } = v;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(p.start, Math.min(p.end, ta.value.length));
    const anchor = v.backdrop.querySelector(`.lint-anchor[data-ls="${ta.value.lastIndexOf('\n', p.start - 1) + 1}"]`);
    if (anchor) ta.scrollTop = Math.max(0, anchor.offsetTop - ta.clientHeight / 3);
    scrollLint(id);
}

// ---- File & pane operations ----
// Show a file: focus it if it's already in a pane, else put it in the focused pane
// (or a given pane, or a new split to the side).
function openFile(id, { side = false, pane = null, focus = true } = {}) {
    if (!state.docs[id]) return;
    stashAll();
    setSel({ type: 'file', id });
    reveal(state.docs[id].folder);
    if (!findLeaf(id)) {
        const target = findLeaf(pane && findLeaf(pane) ? pane : state.focused) || findLeaf(paneIds()[0]);
        if (!target) state.layout = leaf(id);
        else if (side) replaceNode(target.parent, target.side, { type: 'split', dir: 'row', ratio: 0.5, a: target.node, b: leaf(id) });
        else target.node.id = id;
    }
    state.focused = id;
    render({ stash: false, focus });
    saveNow();
    if (isMobile()) setSidebar(false);
}

// ---- New-file types ----
// "New File" asks which kind; YAML and JSON start from a small template.
// Menu order: Text, Markdown, Scratch, then the data formats.
const FILE_TYPES = {
    txt: { label: 'Text', ext: '.txt', template: () => '' },
    md: {
        label: 'Markdown File', ext: '.md',
        template: (title) => [
            `# ${title}`,
            '',
            'Write here. Use **bold**, *italic*, and [links](https://example.com).',
            '',
            '## Notes',
            '',
            '- First point',
            '- Second point',
            '',
            '- [ ] A to-do',
            '',
        ].join('\n'),
    },
    // Scratch: a plain text file that's never saved (gone on reload).
    scratch: { label: 'Scratch', hint: 'not saved', ext: '', base: 'Scratch', scratch: true, template: () => '' },
    yaml: {
        label: 'YAML File', ext: '.yaml',
        template: (title) => [
            `# ${title}`,
            `title: ${title}`,
            'description: ""',
            'version: 1',
            'tags:',
            '  - example',
            'settings:',
            '  enabled: true',
            '  count: 0',
            '',
        ].join('\n'),
    },
    json: {
        label: 'JSON File', ext: '.json',
        template: (title) => JSON.stringify({
            title,
            description: '',
            version: 1,
            tags: ['example'],
            settings: { enabled: true, count: 0 },
        }, null, 2) + '\n',
    },
};

// Show the "which kind of file?" menu at a point, or under an element.
function showNewFileMenu(at, folder = targetFolder()) {
    let x, y;
    if (at instanceof Element) {
        const r = at.getBoundingClientRect();
        x = r.left; y = r.bottom + 2;
    } else ({ x, y } = at);
    showMenu(x, y, Object.entries(FILE_TYPES).map(([type, t]) => ({
        label: t.label, key: t.hint || t.ext, fn: () => createFile(folder, { type }),
    })));
}

// Alt+N: open the menu by the explorer's New File button, or over the focused pane.
function promptNewFile() {
    if (sidebarVisible()) return showNewFileMenu($('new-file'));
    const anchor = workspace.querySelector('.pane.focused .pane-head') || workspace;
    showNewFileMenu(anchor);
}

function createFile(folder = targetFolder(), { rename = true, type = 'txt' } = {}) {
    const kind = FILE_TYPES[type] || FILE_TYPES.txt;
    const id = newId();
    const name = nextUntitledName(folder, kind.ext, kind.base);
    state.docs[id] = makeDoc(name, kind.template(kind.ext ? name.slice(0, -kind.ext.length) : name), folder);
    if (kind.scratch) state.docs[id].scratch = true;   // lives in memory only
    ensureMeta(id);
    openFile(id);
    if (rename && sidebarVisible()) startRename('file', id);
    return id;
}

function createFolder(parent = targetFolder()) {
    const id = newId();
    state.folders[id] = { name: uniqueName('New Folder', parent, 'folder'), parent, collapsed: false };
    reveal(parent);
    setSel({ type: 'folder', id });
    if (!sidebarVisible()) setSidebar(true);
    renderTree();
    saveNow();
    startRename('folder', id);
    return id;
}

// Splitting opens an empty window ("No file selected"); pick a file for it from the
// explorer, drag one in, or make a new one from its button.
function splitPane(id, dir) {
    const found = findLeaf(id);
    if (!found) return;
    stashAll();
    const nid = newEmptyId();
    replaceNode(found.parent, found.side, { type: 'split', dir, ratio: 0.5, a: found.node, b: leaf(nid) });
    state.focused = nid;
    setSel(null);
    render({ stash: false });
    saveNow();
}

function closePane(id) {
    stashAll();
    const next = removeLeaf(id);
    if (state.focused === id) state.focused = next;
    render({ stash: false });
    saveNow();
}

// Turn a scratch file into a normal, saved file.
function keepScratch(id) {
    const doc = state.docs[id];
    if (!doc?.scratch) return;
    stashAll();
    delete doc.scratch;
    // "Scratch 2" becomes a normal text file, "Untitled 2.txt"; anything you renamed it to is kept.
    if (/^scratch \d+$/i.test(doc.name)) doc.name = uniqueName(`${doc.name.replace(/^scratch/i, 'Untitled')}.txt`, doc.folder ?? null, 'file', id);
    ensureMeta(id);
    render({ stash: false });
    saveNow();
}

function deleteFile(id, { save = true } = {}) {
    const doc = state.docs[id];
    if (!isRegular(doc)) return;   // metadata files go away with their file
    stashAll();
    if (doc.scratch) {
        if (save && doc.text.trim() && !confirm(`"${doc.name}" is a scratch file. It isn't saved, so deleting it can't be undone. Delete it?`)) return;
    } else {
        if (diagramPane === id) AsciiDiagram.close();
        cacheDoc(doc, doc.text, 'deleted');
    }
    for (const gone of [id, doc.metaId]) {
        if (!gone || !state.docs[gone]) continue;
        if (findLeaf(gone)) {
            const next = removeLeaf(gone);
            if (state.focused === gone) state.focused = next;
        }
        delete state.docs[gone];
        if (treeSel?.id === gone) setSel(null);
    }
    if (state.focused && !state.docs[state.focused]) state.focused = paneIds()[0] ?? null;
    if (save) { render({ stash: false, focus: false }); saveNow(); }
}

function deleteFolder(fid, { confirmed = false, save = true } = {}) {
    const folder = state.folders[fid];
    if (!folder) return;
    const folderIds = Object.keys(state.folders).filter(f => f === fid || isInside(f, fid));
    const fileIds = Object.keys(state.docs).filter(d => isRegular(state.docs[d]) && folderIds.includes(state.docs[d].folder));
    if (!confirmed && fileIds.length && !confirm(`Delete folder "${folder.name}" and the ${plural(fileIds.length, 'file')} inside it?\nFiles with text will go to the Trash.`)) return;
    stashAll();
    fileIds.forEach(id => deleteFile(id, { save: false }));
    folderIds.forEach(f => delete state.folders[f]);
    if (treeSel && folderIds.includes(treeSel.id)) setSel(null);
    if (!save) return;
    render({ stash: false, focus: false });
    saveNow();
    tree.focus();
}

function deleteItem(item) {
    if (isMeta(item.id)) return;
    if (item.type === 'file') { deleteFile(item.id); tree.focus(); }
    else deleteFolder(item.id);
}

function moveItem(item, folder, { save = true } = {}) {
    if (item.type === 'folder') {
        const f = state.folders[item.id];
        if (!f || item.id === folder || (folder && isInside(folder, item.id)) || f.parent === folder) return false;
        f.parent = folder;
        f.name = uniqueName(f.name, folder, 'folder', item.id);
    } else {
        const d = state.docs[item.id];
        if (!isRegular(d) || (d.folder ?? null) === folder) return false;
        d.folder = folder;
        d.name = uniqueName(d.name, folder, 'file', item.id);
    }
    if (!save) return true;
    syncAllMeta();
    reveal(folder);
    setSel(item);
    render({ focus: false });
    saveNow();
    return true;
}

function syncAllMeta() {
    Object.keys(state.docs).forEach(id => { if (isRegular(state.docs[id])) syncMeta(id); });
}

function setName(type, id, value) {
    const v = cleanName(value);
    if (!v) return;
    if (type === 'file') {
        const d = state.docs[id];
        if (!isRegular(d)) return;
        const wasJson = isJsonName(d.name), wasMd = isMarkdownName(d.name);
        d.name = uniqueName(v, d.folder ?? null, 'file', id);
        syncMeta(id);
        if (findLeaf(id) && (wasJson !== isJsonName(d.name) || wasMd !== isMarkdownName(d.name))) render({ focus: false });
        updatePaneTitle(id);
        updatePaneTitle(d.metaId);
    } else {
        const f = state.folders[id];
        if (f) f.name = uniqueName(v, f.parent ?? null, 'folder', id);
        syncAllMeta();
        paneIds().forEach(pid => updatePaneTitle(pid));
    }
    saveNow();
}

async function importFiles(files, folder = targetFolder(), pane = null) {
    let first = null;
    for (const file of files) {
        const text = await file.text();
        const id = newId();
        state.docs[id] = makeDoc(uniqueName(file.name, folder, 'file'), text, folder);
        ensureMeta(id);
        first ??= id;
    }
    if (first) openFile(first, { pane });
    else renderTree();
    saveNow();
}

// Rename from the pane header (double-click the name).
function renamePane(id, nameEl) {
    nameEl.contentEditable = 'true';
    nameEl.focus();
    document.getSelection().selectAllChildren(nameEl);
    let done = false;
    const finish = (commit) => {
        if (done) return;
        done = true;
        nameEl.contentEditable = 'false';
        if (commit) setName('file', id, nameEl.textContent);
        updatePaneTitle(id);
        renderTree();
        focusPane(id);
    };
    nameEl.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    nameEl.addEventListener('blur', () => finish(true), { once: true });
}

// Move focus to the nearest pane in a direction (Alt+Arrow).
function moveFocus(dx, dy) {
    const cur = workspace.querySelector(`.pane[data-id="${state.focused}"]`);
    if (!cur) return;
    const c = cur.getBoundingClientRect();
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best = null, bestScore = Infinity;
    for (const p of workspace.querySelectorAll('.pane')) {
        if (p === cur) continue;
        const r = p.getBoundingClientRect();
        const px = r.left + r.width / 2, py = r.top + r.height / 2;
        if (dx > 0 && r.left < c.right - 1) continue;
        if (dx < 0 && r.right > c.left + 1) continue;
        if (dy > 0 && r.top < c.bottom - 1) continue;
        if (dy < 0 && r.bottom > c.top + 1) continue;
        const along = dx ? Math.abs(px - cx) : Math.abs(py - cy);
        const across = dx ? Math.abs(py - cy) : Math.abs(px - cx);
        const score = along + across * 2;
        if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) focusPane(best.dataset.id);
}

// ---- Rendering: explorer tree ----
function renderTree() {
    if (renaming) return;
    const hadFocus = tree.contains(document.activeElement);
    const open = new Set(paneIds());
    const rows = [];

    const walk = (folder, depth) => {
        const folders = Object.entries(state.folders)
            .filter(([, f]) => (f.parent ?? null) === folder)
            .map(([id, f]) => ({ id, ...f })).sort(byName);
        const files = Object.entries(state.docs)
            .filter(([, d]) => isRegular(d) && (d.folder ?? null) === folder)
            .map(([id, d]) => ({ id, name: d.name, metaId: d.metaId })).sort(byName);
        for (const f of folders) {
            rows.push(makeRow('folder', f.id, f.name, depth, { expanded: !f.collapsed }));
            if (!f.collapsed) walk(f.id, depth + 1);
        }
        for (const d of files) {
            rows.push(makeRow('file', d.id, d.name, depth, { open: open.has(d.id), active: d.id === state.focused }));
            // Wrench on: each file's metadata JSON sits right under it.
            const m = state.docs[d.metaId];
            if (state.showMeta && m) {
                rows.push(makeRow('file', d.metaId, m.name, depth + 1, { open: open.has(d.metaId), active: d.metaId === state.focused, meta: true }));
            }
        }
    };
    walk(null, 0);

    if (!rows.length) {
        const empty = document.createElement('div');
        empty.className = 'tree-empty';
        empty.textContent = 'No files yet. Use the buttons above or right-click here to create one.';
        tree.replaceChildren(empty);
        return;
    }
    tree.replaceChildren(...rows);
    updateSelectionCount();
    rows.forEach(r => r.querySelector('.check')?.setAttribute('aria-checked', treeMulti.has(keyOf(itemOf(r)))));
    const selected = rowFor(treeSel) || tree.querySelector('.tree-row.selected') || rows[0];
    selected.tabIndex = 0;
    if (hadFocus) selected.focus({ preventScroll: true });
    selected.scrollIntoView({ block: 'nearest' });
    updateCachedButton();
}

function makeRow(type, id, name, depth, { expanded, open, active, meta } = {}) {
    const row = document.createElement('div');
    row.className = 'tree-row';
    row.setAttribute('role', 'treeitem');
    row.dataset.type = type;
    row.dataset.id = id;
    row.style.setProperty('--depth', depth);
    row.tabIndex = -1;
    row.draggable = !meta;
    if (meta) row.classList.add('meta');
    const isSel = isSelectedKey(`${type}:${id}`);
    row.classList.toggle('selected', isSel);
    row.setAttribute('aria-selected', isSel);
    if (active) row.classList.add('active');
    if (type === 'folder') row.setAttribute('aria-expanded', expanded);

    const chev = document.createElement('span');
    chev.className = 'chev';
    chev.textContent = type === 'folder' ? '▶' : '';
    const ico = document.createElement('span');
    ico.className = 'ico';
    if (type === 'folder') ico.innerHTML = FOLDER_ICON;
    else if (meta) ico.innerHTML = META_ICON;
    else if (state.docs[id]?.scratch) {
        ico.innerHTML = SCRATCH_ICON;
        row.classList.add('scratch');
        row.title = 'Scratch file: not saved, gone when you reload';
    } else {
        const fi = fileIcon(name);
        ico.innerHTML = fi.svg;
        row.dataset.kind = fi.kind;
    }
    if (meta) ico.title = 'Metadata for the file above';
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = name;
    const check = document.createElement('span');
    check.className = 'check';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-label', `Select ${name}`);
    check.title = 'Select (Shift+click a box to select a range)';
    row.append(check, chev, ico, label);
    if (open) {
        const eye = document.createElement('span');
        eye.className = 'open-eye';
        eye.title = 'Visible in a pane';
        eye.setAttribute('aria-label', 'Visible in a pane');
        eye.innerHTML = EYE_ICON;
        row.append(eye);
    }
    return row;
}

function rowFor(item) {
    return item && tree.querySelector(`.tree-row[data-type="${item.type}"][data-id="${item.id}"]`);
}

function itemOf(row) {
    return row ? { type: row.dataset.type, id: row.dataset.id } : null;
}

function selectRow(row) {
    if (!row) return;
    setSel(itemOf(row));
    paintSelection(row);
}

function updateSelectionCount() {
    const count = treeMulti.size;
    $('selection-count').textContent = count > 1 || (treeChecked && count) ? `${count} selected` : '';
}

// Checkbox click: tick/untick one item; the ticks stay while you open files by name.
function toggleCheck(row) {
    const k = keyOf(itemOf(row));
    if (!treeChecked) { treeMulti.clear(); treeChecked = true; }
    if (treeMulti.has(k)) treeMulti.delete(k); else treeMulti.add(k);
    treeAnchor = k;
    if (!treeMulti.size) treeChecked = false;
    paintSelection(row);   // focus moves to the explorer
}

// Refresh the selected look of every row; `current` gets keyboard focus.
function paintSelection(current = rowFor(treeSel)) {
    const rows = tree.querySelectorAll('.tree-row');
    rows.forEach(r => {
        const k = keyOf(itemOf(r));
        const on = isSelectedKey(k);
        r.classList.toggle('selected', on);
        r.setAttribute('aria-selected', on);
        r.querySelector('.check')?.setAttribute('aria-checked', treeMulti.has(k));
        r.tabIndex = r === current ? 0 : -1;
    });
    updateSelectionCount();
    if (current) {
        current.focus({ preventScroll: true });
        current.scrollIntoView({ block: 'nearest' });
    }
}

// Ctrl+click: add/remove one item. Shift+click: range from the anchor (Ctrl+Shift adds the range).
function toggleInSelection(row) {
    const k = keyOf(itemOf(row));
    if (!treeMulti.size && treeSel) treeMulti.add(keyOf(treeSel));
    if (treeMulti.has(k)) treeMulti.delete(k); else treeMulti.add(k);
    treeAnchor = k;
    if (treeMulti.size <= 1 && !treeChecked) {
        // Down to one (or none): that's a plain single selection again.
        treeSel = treeMulti.size ? itemOfKey([...treeMulti][0]) : null;
        treeMulti.clear();
        paintSelection(rowFor(treeSel) || row);
        return;
    }
    treeSel = itemOf(row);
    paintSelection(row);
}

function selectRange(row, { add = false } = {}) {
    const rows = [...tree.querySelectorAll('.tree-row')];
    const from = rows.findIndex(r => keyOf(itemOf(r)) === treeAnchor);
    const to = rows.indexOf(row);
    if (from < 0) { selectRow(row); return; }
    if (!add) treeMulti.clear();
    else if (!treeMulti.size && treeSel) treeMulti.add(keyOf(treeSel));
    const [a, b] = from < to ? [from, to] : [to, from];
    for (let i = a; i <= b; i++) treeMulti.add(keyOf(itemOf(rows[i])));
    treeSel = itemOf(row);
    if (treeMulti.size === 1) treeMulti.clear();
    paintSelection(row);
}

// Delete everything selected (files to the Trash; metadata files are skipped).
function deleteSelection() {
    const items = selectedItems().filter(it => !(it.type === 'file' && isMeta(it.id)));
    if (!items.length) return;
    if (items.length === 1) { deleteItem(items[0]); return; }
    const folders = items.filter(it => it.type === 'folder').length;
    const files = items.length - folders;
    const what = [files && plural(files, 'file'), folders && plural(folders, 'folder')].filter(Boolean).join(' and ');
    if (!confirm(`Delete ${what}${folders ? ' (and everything inside)' : ''}?\nFiles with text will go to the Trash.`)) return;
    stashAll();
    for (const it of items) {
        if (it.type === 'file') deleteFile(it.id, { save: false });
        else if (state.folders[it.id]) deleteFolder(it.id, { confirmed: true, save: false });
    }
    clearChecks();
    setSel(null);
    render({ stash: false, focus: false });
    saveNow();
    tree.focus();
}

function moveSelection(items, folder) {
    const moved = [];
    for (const it of items) if (moveItem(it, folder, { save: false })) moved.push(it);
    if (!moved.length) return;
    syncAllMeta();
    reveal(folder);
    setSel(moved[moved.length - 1]);
    if (moved.length > 1) moved.forEach(it => treeMulti.add(keyOf(it)));
    render({ focus: false });
    saveNow();
}

function toggleFolder(id, open) {
    const f = state.folders[id];
    if (!f) return;
    f.collapsed = open === undefined ? !f.collapsed : !open;
    setSel({ type: 'folder', id });
    renderTree();
    rowFor(treeSel)?.focus({ preventScroll: true });
    saveNow();
}

function startRename(type, id) {
    if (type === 'file' && isMeta(id)) return;   // named after its file
    if (!sidebarVisible()) setSidebar(true);
    reveal(type === 'file' ? state.docs[id]?.folder : state.folders[id]?.parent);
    setSel({ type, id });
    renaming = false;
    renderTree();
    const row = rowFor(treeSel);
    if (!row) return;
    const label = row.querySelector('.name');
    const input = document.createElement('input');
    input.value = label.textContent;
    input.setAttribute('aria-label', `Rename ${label.textContent}`);
    label.replaceWith(input);
    row.draggable = false;
    renaming = true;
    input.focus();
    // Select the name without the extension, like most file explorers.
    const dot = type === 'file' ? input.value.lastIndexOf('.') : -1;
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);

    let done = false;
    const finish = (commit) => {
        if (done) return;
        done = true;
        renaming = false;
        if (commit) setName(type, id, input.value);
        renderTree();
        rowFor({ type, id })?.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
}

// Tree mouse interactions.
tree.addEventListener('click', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const row = e.target.closest('.tree-row');
    if (!row) {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        clearChecks();
        setSel(null);
        paintSelection(null);
        return;
    }
    const item = itemOf(row);
    const ctrl = e.ctrlKey || e.metaKey;
    // The box: select (focus stays in the explorer). Shift+box ticks a range.
    if (e.target.closest('.check')) {
        if (e.shiftKey) { treeChecked = true; selectRange(row, { add: true }); }
        else toggleCheck(row);
        return;
    }
    if (e.shiftKey) { selectRange(row, { add: ctrl }); return; }
    if (ctrl) { toggleInSelection(row); return; }
    // The name: open it in the current window (ticked boxes are left alone).
    setSel(item);
    if (item.type === 'folder') toggleFolder(item.id);
    else openFile(item.id, { side: e.altKey });
});

// Tree keyboard navigation.
tree.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const rows = [...tree.querySelectorAll('.tree-row')];
    if (!rows.length) return;
    const cur = e.target.closest?.('.tree-row') || rowFor(treeSel) || rows[0];
    const i = rows.indexOf(cur);
    const item = itemOf(cur);
    const isFolder = item.type === 'folder';
    const expanded = isFolder && !state.folders[item.id]?.collapsed;
    // Shift+movement extends the selection from the anchor.
    const go = (r) => (e.shiftKey ? selectRange(r) : selectRow(r));
    switch (e.key) {
        case 'ArrowDown': go(rows[Math.min(rows.length - 1, i + 1)]); break;
        case 'ArrowUp': go(rows[Math.max(0, i - 1)]); break;
        case 'Home': go(rows[0]); break;
        case 'End': go(rows[rows.length - 1]); break;
        case 'a': case 'A':
            if (!(e.ctrlKey || e.metaKey)) return;
            treeMulti = new Set(rows.map(r => keyOf(itemOf(r))));
            if (treeMulti.size === 1) treeMulti.clear();
            paintSelection(cur);
            break;
        case 'Escape':
            if (!treeMulti.size) { focusWindow(); break; }   // nothing to clear: back to the window
            clearChecks();
            setSel(item);
            paintSelection(cur);
            break;
        case 'ArrowRight':
            if (isFolder && !expanded) toggleFolder(item.id, true);
            else if (isFolder) selectRow(rows[i + 1]);
            break;
        case 'ArrowLeft': {
            if (isFolder && expanded) { toggleFolder(item.id, false); break; }
            const parent = isFolder ? state.folders[item.id]?.parent : state.docs[item.id]?.folder;
            if (parent) selectRow(rowFor({ type: 'folder', id: parent }));
            break;
        }
        case 'Enter':
        case ' ':
            if (isFolder) toggleFolder(item.id);
            else openFile(item.id, { side: e.altKey });
            break;
        case 'F2': startRename(item.type, item.id); break;
        case 'Delete': deleteSelection(); break;
        default: return;
    }
    e.preventDefault();
});

// Tree drag & drop: move items between folders, or import files from your computer.
let dropHighlight = null;
function clearDropHighlight() {
    dropHighlight?.classList.remove('drop-target');
    tree.classList.remove('drop-target');
    dropHighlight = null;
}
// Folder a drop at this element would go into (a file row means "its folder").
function dropFolderAt(el) {
    const row = el.closest?.('.tree-row');
    if (!row) return null;
    return row.dataset.type === 'folder' ? row.dataset.id : (state.docs[row.dataset.id]?.folder ?? null);
}
tree.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('.tree-row');
    if (!row || renaming || row.classList.contains('meta')) { e.preventDefault(); return; }
    // Dragging a selected row drags the whole selection; otherwise just that row.
    if (!isSelectedKey(keyOf(itemOf(row)))) selectRow(row);
    const items = selectedItems().filter(it => !(it.type === 'file' && isMeta(it.id)));
    e.dataTransfer.setData(ITEM_MIME, JSON.stringify(items.length ? items : [itemOf(row)]));
    e.dataTransfer.effectAllowed = 'move';
});
tree.addEventListener('dragover', (e) => {
    const types = e.dataTransfer.types;
    if (!types.includes(ITEM_MIME) && !types.includes('Files')) return;
    e.preventDefault();
    const folder = dropFolderAt(e.target);
    clearDropHighlight();
    if (folder) { dropHighlight = rowFor({ type: 'folder', id: folder }); dropHighlight?.classList.add('drop-target'); }
    else tree.classList.add('drop-target');
});
tree.addEventListener('dragleave', (e) => { if (!tree.contains(e.relatedTarget)) clearDropHighlight(); });
tree.addEventListener('dragend', clearDropHighlight);
tree.addEventListener('drop', (e) => {
    e.preventDefault();
    clearDropHighlight();
    const folder = dropFolderAt(e.target);
    const raw = e.dataTransfer.getData(ITEM_MIME);
    if (raw) { const data = JSON.parse(raw); moveSelection(Array.isArray(data) ? data : [data], folder); }
    else if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, folder);
});
// Don't let a stray file drop navigate away from the editor.
window.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });

// ---- Context menu ----
const ctx = $('ctx');
function showMenu(x, y, items) {
    ctx.replaceChildren(...items.map(it => {
        if (it === '-') return document.createElement('hr');
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        if (it.danger) b.className = 'danger';
        b.innerHTML = `<span></span>${it.key ? `<kbd>${it.key}</kbd>` : ''}`;
        b.firstChild.textContent = it.label;
        b.addEventListener('click', () => { hideMenu(); it.fn(); });
        return b;
    }));
    ctx.hidden = false;
    const r = ctx.getBoundingClientRect();
    ctx.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
    ctx.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
    ctx.querySelector('button')?.focus();
}
function hideMenu() { ctx.hidden = true; }
document.addEventListener('pointerdown', (e) => { if (!ctx.hidden && !ctx.contains(e.target)) hideMenu(); });
window.addEventListener('blur', hideMenu);
window.addEventListener('resize', hideMenu);
ctx.addEventListener('keydown', (e) => {
    const btns = [...ctx.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { hideMenu(); rowFor(treeSel)?.focus(); }
    else if (e.key === 'ArrowDown') btns[(i + 1) % btns.length].focus();
    else if (e.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length].focus();
    else return;
    e.preventDefault();
});

tree.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const row = e.target.closest('.tree-row');
    if (renaming) return;
    if (!row) {
        setSel(null);
        renderTree();
        showMenu(e.clientX, e.clientY, [
            { label: 'New File...', key: 'Alt+N', fn: () => showNewFileMenu({ x: e.clientX, y: e.clientY }, null) },
            { label: 'New Folder', key: 'Alt+Shift+N', fn: () => createFolder(null) },
        ]);
        return;
    }
    if (treeMulti.size > 1 && isSelectedKey(keyOf(itemOf(row)))) {
        const items = selectedItems();
        const files = items.filter(it => it.type === 'file' && !isMeta(it.id));
        const deletable = items.filter(it => !(it.type === 'file' && isMeta(it.id))).length;
        showMenu(e.clientX, e.clientY, [
            { label: `Open ${plural(files.length, 'file')} to the Side`, fn: () => files.forEach(f => openFile(f.id, { side: true, focus: false })) },
            { label: `Download ${plural(files.length, 'file')}`, fn: () => { stashAll(); files.forEach(f => downloadText(state.docs[f.id].name, state.docs[f.id].text)); } },
            { label: 'Clear Selection', key: 'Esc', fn: () => { clearChecks(); setSel(itemOf(row)); paintSelection(row); } },
            '-',
            { label: `Delete ${plural(deletable, 'item')}`, key: 'Del', danger: true, fn: deleteSelection },
        ]);
        return;
    }
    selectRow(row);
    const item = itemOf(row);
    if (item.type === 'file' && isMeta(item.id)) {
        const m = state.docs[item.id];
        showMenu(e.clientX, e.clientY, [
            { label: 'Open', fn: () => openFile(item.id) },
            { label: 'Open to the Side', key: 'Alt+Click', fn: () => openFile(item.id, { side: true }) },
            '-',
            { label: 'Reset to Defaults', fn: () => resetMeta(m.owner) },
            { label: 'Download', fn: () => { stashAll(); downloadText(m.name, m.text); } },
        ]);
    } else if (item.type === 'file') {
        const doc = state.docs[item.id];
        showMenu(e.clientX, e.clientY, [
            { label: 'Open', fn: () => openFile(item.id) },
            { label: 'Open to the Side', key: 'Alt+Click', fn: () => openFile(item.id, { side: true }) },
            '-',
            { label: 'New File Here...', fn: () => showNewFileMenu({ x: e.clientX, y: e.clientY }, doc.folder ?? null) },
            { label: 'Rename', key: 'F2', fn: () => startRename('file', item.id) },
            ...(doc.scratch ? [{ label: 'Keep as Saved File', fn: () => keepScratch(item.id) }] : []),
            ...(doc.metaId ? [{ label: 'Edit Metadata (JSON)', fn: () => openFile(doc.metaId, { side: true }) }] : []),
            { label: 'Download', fn: () => { stashAll(); downloadText(doc.name, doc.text); } },
            '-',
            { label: 'Delete', key: 'Del', danger: true, fn: () => deleteItem(item) },
        ]);
    } else {
        showMenu(e.clientX, e.clientY, [
            { label: 'New File Here...', fn: () => showNewFileMenu({ x: e.clientX, y: e.clientY }, item.id) },
            { label: 'New Folder Here', fn: () => createFolder(item.id) },
            { label: 'Import Files Here...', fn: () => { importTarget = { folder: item.id }; fileInput.click(); } },
            '-',
            { label: 'Rename', key: 'F2', fn: () => startRename('folder', item.id) },
            { label: 'Delete Folder', key: 'Del', danger: true, fn: () => deleteItem(item) },
        ]);
    }
});

// ---- Sidebar ----
const sidebarToggle = $('sidebar-toggle');
const sidebarVisible = () => !document.body.classList.contains('side-closed');
function setSidebar(open) {
    document.body.classList.toggle('side-closed', !open);
    sidebarToggle.setAttribute('aria-pressed', open);
}
function applySidebarWidth() {
    document.documentElement.style.setProperty('--side-w', `${state.sidebar.width || 240}px`);
}
sidebarToggle.addEventListener('click', () => setSidebar(!sidebarVisible()));
$('new-file').addEventListener('click', (e) => showNewFileMenu(e.currentTarget));
$('new-folder').addEventListener('click', () => createFolder());
const metaToggle = $('toggle-meta');
function setShowMeta(on) {
    state.showMeta = on;
    metaToggle.setAttribute('aria-pressed', on);
    metaToggle.title = on ? 'Hide metadata JSON files' : 'Show metadata JSON files (font, colors, zoom, dates)';
    renderTree();
    saveNow();
}
metaToggle.addEventListener('click', () => setShowMeta(!state.showMeta));
$('collapse-all').addEventListener('click', () => {
    Object.values(state.folders).forEach(f => { f.collapsed = true; });
    renderTree();
    saveNow();
});
// On phones the explorer floats over the editor; dismissing it won't tap through.
$('sidebar-scrim').addEventListener('click', () => {
    setSidebar(false);
    sidebarToggle.focus({ preventScroll: true });
});

const resizer = $('side-resizer');
resizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add('dragging');
    const left = $('sidebar').getBoundingClientRect().left;
    const move = (ev) => {
        state.sidebar.width = Math.round(Math.min(520, Math.max(160, ev.clientX - left)));
        applySidebarWidth();
    };
    const up = () => {
        resizer.classList.remove('dragging');
        resizer.removeEventListener('pointermove', move);
        resizer.removeEventListener('pointerup', up);
        saveNow();
    };
    resizer.addEventListener('pointermove', move);
    resizer.addEventListener('pointerup', up);
});
resizer.addEventListener('dblclick', () => { state.sidebar.width = 240; applySidebarWidth(); saveNow(); });

// ---- Keyboard shortcuts ----
// ---- Focus: explorer vs window ----
// Keys go to whichever side has focus: in the explorer, Ctrl/Shift select files (Ctrl+A,
// Shift+arrows); in a window they edit text. Ctrl+Shift+E jumps between the two.
const sidebarEl = $('sidebar');
const inExplorer = () => sidebarEl.contains(document.activeElement);

function focusExplorer() {
    if (!sidebarVisible()) setSidebar(true);
    const row = rowFor(treeSel) || tree.querySelector('.tree-row');
    (row || tree).focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
    updateHints();
}

function focusWindow() {
    const id = paneIds().includes(state.focused) ? state.focused : paneIds()[0];
    if (id) focusPane(id);
    if (isMobile()) setSidebar(false);
}

// Show which side is active: the explorer gets highlighted, the window's highlight dims.
// ---- Bottom bar: short hints for whatever has focus ----
// Edit these freely. Text in `backticks` is shown as a key.
const HINTS = {
    explorer:   'Click to open · `Ctrl`/`Shift`+click to select · `F2` rename · `Del` delete · `Ctrl+Shift+E` back to the window',
    text:       '`Ctrl+S` download · `Ctrl+Shift+(` / `)` split · `Alt+Arrows` switch window',
    markdown:   '`Ctrl+Shift+V` render · `Ctrl+S` download · `Ctrl+Shift+(` / `)` split',
    mdRendered: 'Read-only view · double-click or `Ctrl+Shift+V` to edit',
    json:       'Problems get a warning icon, click it to jump there · `Ctrl+S` download',
    meta:       'This file\u2019s settings (font, zoom) · changes apply as you type',
    empty:      'Pick a file in the explorer or drag one here · `Alt+N` new file · `Ctrl+O` open',
    none:       '`Alt+N` new file · `Ctrl+O` open · `Ctrl+B` show/hide files',
    snapshot:   'Drag to choose an area · drag the corners to resize · `Enter` save PNG · `Ctrl+C` copy · `Esc` cancel',
    diagram:    'Drag shapes in from the sidebar · `V` `A` `L` `T` `P` `E` tools · `Del` delete · `Ctrl+Z` undo',
};

function hintContext() {
    if (document.activeElement?.closest?.('.snap-overlay')) return 'snapshot';
    if (diagramPane) return 'diagram';
    if (inExplorer()) return 'explorer';
    const id = state.focused;
    const doc = state.docs[id];
    if (!id || !paneIds().length) return 'none';
    if (isEmptyPane(id) || !doc) return 'empty';
    if (isMeta(id)) return 'meta';
    if (isJsonName(doc.name)) return 'json';
    if (isMarkdownName(doc.name)) return doc.mdRender ? 'mdRendered' : 'markdown';
    return 'text';
}

function updateHints() {
    const el = $('hints');
    if (!el) return;
    const key = hintContext();
    if (el.dataset.ctx === key) return;
    el.dataset.ctx = key;
    el.innerHTML = escapeHtml(HINTS[key] || '').replace(/`([^`]+)`/g, '<kbd>$1</kbd>');
}

document.addEventListener('focusin', () => { document.body.classList.toggle('explorer-focus', inExplorer()); updateHints(); });
document.addEventListener('focusout', () => setTimeout(() => { document.body.classList.toggle('explorer-focus', inExplorer()); updateHints(); }));

document.addEventListener('keydown', (e) => {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    const paneId = document.activeElement?.closest?.('.pane')?.dataset.id;
    // Window-only shortcuts (split, close, move focus) do nothing while the explorer has focus.
    const windowKeys = !inExplorer();
    if (ctrl && e.shiftKey && e.code === 'KeyE') { e.preventDefault(); inExplorer() ? focusWindow() : focusExplorer(); }
    else if (windowKeys && ctrl && e.shiftKey && e.code === 'KeyV' && paneId && isMarkdownName(state.docs[paneId]?.name)) { e.preventDefault(); toggleMarkdown(paneId); }
    else if (ctrl && !e.shiftKey && k.toLowerCase() === 's') { e.preventDefault(); download(); }
    else if (ctrl && !e.shiftKey && !e.altKey && k.toLowerCase() === 'o') { e.preventDefault(); openFromComputer(); }
    // Ctrl+= / Ctrl+- / Ctrl+0 zoom the focused pane instead of the whole page.
    else if (ctrl && paneId && !e.altKey && (e.code === 'Equal' || e.code === 'NumpadAdd')) { e.preventDefault(); zoomPane(paneId, 1); }
    else if (ctrl && paneId && !e.altKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) { e.preventDefault(); zoomPane(paneId, -1); }
    else if (ctrl && paneId && !e.altKey && !e.shiftKey && (e.code === 'Digit0' || e.code === 'Numpad0')) { e.preventDefault(); zoomPane(paneId, null); }
    else if (ctrl && !e.shiftKey && k.toLowerCase() === 'b') { e.preventDefault(); setSidebar(!sidebarVisible()); }
    else if (e.altKey && !ctrl && e.code === 'KeyN') { e.preventDefault(); e.shiftKey ? createFolder() : promptNewFile(); }
    else if (windowKeys && ctrl && e.shiftKey && (k === '(' || e.code === 'Digit9')) { e.preventDefault(); state.focused ? splitPane(state.focused, 'row') : promptNewFile(); }
    else if (windowKeys && ctrl && e.shiftKey && (k === ')' || e.code === 'Digit0')) { e.preventDefault(); state.focused ? splitPane(state.focused, 'col') : promptNewFile(); }
    else if (windowKeys && ctrl && e.shiftKey && k.toLowerCase() === 'x') { if (state.focused) { e.preventDefault(); closePane(state.focused); } }
    else if (windowKeys && e.altKey && !ctrl && k.startsWith('Arrow')) {
        e.preventDefault();
        moveFocus(k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0);
    }
});

// Ctrl+scroll over a pane zooms just that pane.
workspace.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
    const id = e.target.closest?.('.pane')?.dataset.id;
    if (!id) return;
    e.preventDefault();
    zoomPane(id, e.deltaY < 0 ? 1 : -1);
}, { passive: false });

document.addEventListener('selectionchange', () => {
    const ta = document.activeElement;
    if (ta?.tagName !== 'TEXTAREA') return;
    const id = ta.closest('.pane')?.dataset.id;
    if (id) { updateCounts(id); savePositionSoon(); }
});

// ---- Toolbar ----
function download() {
    const doc = state.docs[state.focused];
    const ta = editors.get(state.focused);
    if (doc && ta) downloadText(doc.name, ta.value);
}

function downloadText(name, text) {
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.txt`;
    a.click();
    URL.revokeObjectURL(url);
}

$('download').addEventListener('click', download);

// ---- ASCII diagrams (diagram mode) ----
// The Diagram button switches the focused window into diagram mode: the file's text stays visible as
// the grid's background (read-only, no typing) and you draw on top of it. The sidebar swaps the file
// explorer for diagram tools. Leaving diagram mode writes the drawing into the file as one edit
// so you can undo it in the text editor. One window at a time.
let diagramPane = null;          // file id of the window in diagram mode
let sidebarWasOpen = true;       // restore the explorer's visibility afterwards

$('diagram-btn').addEventListener('click', () => {
    if (diagramPane && diagramPane === state.focused) { AsciiDiagram.close(); return; }   // toggle off and save
    let id = editors.has(state.focused) && !isMeta(state.focused) ? state.focused : null;
    if (!id) {
        id = createFile(targetFolder(), { rename: false });
        state.docs[id].name = uniqueName(nextUntitledName(state.docs[id].folder ?? null, '.txt', 'Diagram'), state.docs[id].folder ?? null, 'file', id);
        syncMeta(id);
        updatePaneTitle(id);
        renderTree();
    }
    enterDiagramMode(id);
});

function enterDiagramMode(id) {
    const doc = state.docs[id];
    if (isMarkdownName(doc.name) && doc.mdRender) toggleMarkdown(id, false);
    const ta = editors.get(id);
    const pane = ta?.closest('.pane');
    if (!pane) return;
    hideSpellPopup();
    if (!diagramPane) sidebarWasOpen = sidebarVisible();
    AsciiDiagram.open({
        container: pane.querySelector('.pane-body'),
        side: $('sidebar'),
        baseText: ta.value,
        owner: id,
        caretLine: ta.value.slice(0, ta.selectionStart).split('\n').length - 1,
        onApply: (text) => applyDiagram(id, text),
        onClose: () => exitDiagramMode(id),
        onFocus: () => setFocused(id),
    });
    diagramPane = id;
    pane.classList.add('dg-mode');
    document.body.classList.add('dg-active');
    setSidebar(true);
    $('diagram-btn').setAttribute('aria-pressed', 'true');
    setFocused(id);
    updateHints();
}

function exitDiagramMode(id) {
    workspace.querySelector(`.pane[data-id="${id}"]`)?.classList.remove('dg-mode');
    if (diagramPane === id) {
        diagramPane = null;
        document.body.classList.remove('dg-active');
        setSidebar(sidebarWasOpen);
        $('diagram-btn').setAttribute('aria-pressed', 'false');
    }
    focusPane(id);
    updateHints();
}

// When the pane is still open, insert the whole drawing as one native undo step.
function applyDiagram(id, text) {
    const doc = state.docs[id];
    const ta = editors.get(id);
    if (!doc || (ta?.value ?? doc.text) === text) return;
    if (ta) {
        ta.focus({ preventScroll: true });
        ta.select();
        if (!(document.execCommand && document.execCommand('insertText', false, text))) ta.value = text;
        if (doc.text !== ta.value) ta.dispatchEvent(new Event('input'));
        ta.setSelectionRange(0, 0);
        ta.scrollTop = 0;
    } else {
        // Closing or replacing the pane removes its textarea, but the file still exists.
        doc.text = text;
        doc.modified = Date.now();
        syncMeta(id);
    }
    saveNow();
}

// After windows are rebuilt, put diagram mode back into its window (or end it if that window closed).
function restoreDiagramMode() {
    if (!diagramPane) return;
    const pane = workspace.querySelector(`.pane[data-id="${diagramPane}"]`);
    if (!pane) { AsciiDiagram.close('closed'); return; }
    pane.classList.add('dg-mode');
    AsciiDiagram.remount(pane.querySelector('.pane-body'), $('sidebar'));
}

// Open files from your computer: the folder-with-arrow icon in the explorer header, or Ctrl+O.
function openFromComputer() { importTarget = null; fileInput.click(); }
$('open').addEventListener('click', openFromComputer);
fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    // From an empty window's "Open File": the first file opens in that window.
    if (files.length) await importFiles(files, importTarget ? importTarget.folder : targetFolder(), importTarget?.pane ?? null);
    importTarget = null;
});

// Clear asks for an explicit "Yes, I'm sure" before wiping the focused file.
const confirmClear = $('confirm-clear');
const confirmMsg = $('confirm-clear-msg');
const confirmYes = $('confirm-clear-yes');
let clearTarget = null;

$('clear').addEventListener('click', () => {
    const ta = editors.get(state.focused);
    if (!ta) return;
    if (!ta.value || isMeta(state.focused)) { ta.focus(); return; }
    clearTarget = state.focused;
    const name = state.docs[clearTarget].name;
    confirmMsg.textContent = `This will delete all text in "${name}". A copy is kept in the Trash.`;
    confirmYes.textContent = `Yes, I'm sure I want to delete ${name}`;
    confirmClear.showModal();
});
$('confirm-clear-cancel').addEventListener('click', () => confirmClear.close());
confirmClear.addEventListener('click', (e) => { if (e.target === confirmClear) confirmClear.close(); });
confirmClear.addEventListener('close', () => { if (clearTarget) focusPane(clearTarget); clearTarget = null; });
confirmYes.addEventListener('click', () => {
    const ta = editors.get(clearTarget);
    const doc = state.docs[clearTarget];
    if (ta && doc) {
        cacheDoc(doc, ta.value, 'cleared');
        ta.value = '';
        doc.text = '';
        doc.selStart = doc.selEnd = doc.scroll = 0;
        saveNow();
        updateCounts(clearTarget);
    }
    confirmClear.close();
});

// ---- Trash (deleted files and cleared text; stored as state.cached) ----
const cachedPanel = $('cached-panel');
const cachedList = $('cached-list');
const cachedBtn = $('cached-btn');
const cachedEmpty = $('cached-empty');

function updateCachedButton() {
    cachedBtn.textContent = state.cached.length ? `Trash (${state.cached.length})` : 'Trash';
}

// ---- Storage meter (explorer footer) ----
// Browsers give each site roughly 5 MB of localStorage (counted in characters), so this
// counts characters of everything the editor saves and shows it against that limit.
const STORAGE_LIMIT = 5 * 1024 * 1024;
// B under 1 KB, KB under 1 MB, then MB.
function fmtSize(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// Storage = everything the editor keeps in localStorage (wiped if you clear site data).
// The bar breaks it down so the parts always add up to the total:
//   Files    - your files' text, folders, layout, settings
//   Metadata - the per-file JSON (font, zoom, dates)
//   Trash    - deleted files and cleared text
// ---- Storage warning ----
// A warning icon next to "Storage" glows until it's clicked once; clicking it explains that
// LocalStorage isn't safe long-term storage. Having read it is remembered (state.storageNoticeSeen).
const storageWarn = $('storage-warn');
const storageNote = $('storage-note');
storageWarn.classList.toggle('glow', !state.storageNoticeSeen);
storageWarn.addEventListener('click', () => {
    storageNote.showModal();
    if (!state.storageNoticeSeen) {
        state.storageNoticeSeen = true;
        storageWarn.classList.remove('glow');
        saveNow();
    }
});
$('storage-note-ok').addEventListener('click', () => storageNote.close());
storageNote.addEventListener('click', (e) => { if (e.target === storageNote) storageNote.close(); });

// ---- Desktop-only notice ----
// Shown on every launch when the window is taller than wide (phones in portrait).
const desktopNote = $('desktop-note');
$('desktop-note-ok').addEventListener('click', () => desktopNote.close());
desktopNote.addEventListener('click', (e) => { if (e.target === desktopNote) desktopNote.close(); });
if (innerHeight > innerWidth) desktopNote.showModal();

function updateStorage(json = JSON.stringify(state)) {
    const total = KEY.length + json.length;
    let meta = 0;
    for (const [id, d] of Object.entries(state.docs)) {
        if (d.kind === 'meta') meta += id.length + JSON.stringify(d).length + 4;   // "id":{...},
    }
    const trash = state.cached.length ? JSON.stringify(state.cached).length : 0;
    const files = Math.max(0, total - meta - trash);
    const pct = Math.min(100, (total / STORAGE_LIMIT) * 100);
    const widthOf = (n) => `${n ? Math.max(0.75, (n / STORAGE_LIMIT) * 100) : 0}%`;
    $('storage-used').textContent = `${fmtSize(total)} / 5 MB`;
    $('storage-files').textContent = fmtSize(files);
    $('storage-meta').textContent = fmtSize(meta);
    $('storage-trash').textContent = fmtSize(trash);
    $('storage-fill-files').style.width = widthOf(files);
    $('storage-fill-meta').style.width = widthOf(meta);
    $('storage-fill-trash').style.width = widthOf(trash);
    $('storage').classList.toggle('high', pct > 70 && pct <= 90);
    $('storage').classList.toggle('full', pct > 90);
    $('storage').title = `${fmtSize(total)} saved in this browser (${pct.toFixed(1)}% of the ~5 MB limit). `
        + `All of it is wiped if you clear site data.\n`
        + `Files: ${fmtSize(files)} · Metadata: ${fmtSize(meta)} · Trash: ${fmtSize(trash)} (${state.cached.length} ${state.cached.length === 1 ? 'item' : 'items'})`;
}

function timeAgo(t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hr${h === 1 ? '' : 's'} ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderCached() {
    updateCachedButton();
    cachedEmpty.disabled = !state.cached.length;
    if (!state.cached.length) {
        cachedList.innerHTML = '<li class="empty">Trash is empty.</li>';
        return;
    }
    const reasons = { cleared: 'Cleared', deleted: 'Deleted', closed: 'Closed' };
    cachedList.replaceChildren(...state.cached.map(entry => {
        const li = document.createElement('li');
        const meta = document.createElement('div');
        meta.className = 'meta';
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = entry.path ? `${entry.path}/${entry.name}` : entry.name;
        const info = document.createElement('span');
        info.className = 'info';
        info.textContent = `${reasons[entry.reason] || 'Cached'} ${timeAgo(entry.at)} · ${describe(entry.text)}`;
        meta.append(name, info);

        const preview = document.createElement('div');
        preview.className = 'preview';
        preview.textContent = entry.text.slice(0, 400);

        const row = document.createElement('div');
        row.className = 'row';
        const mk = (label, fn, cls = '') => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `btn ${cls}`;
            b.textContent = label;
            b.addEventListener('click', fn);
            return b;
        };
        row.append(
            mk('Restore', () => restoreCached(entry.id)),
            mk('Download', () => downloadText(entry.name, entry.text)),
            mk('Delete Forever', () => {
                if (!confirm(`Permanently delete "${entry.name}"?`)) return;
                state.cached = state.cached.filter(c => c.id !== entry.id);
                saveNow();
                renderCached();
            }, 'danger'),
        );
        li.append(meta, preview, row);
        return li;
    }));
}

// Restore as a file in its original folder (or the top level if that folder is gone).
function restoreCached(entryId) {
    const entry = state.cached.find(c => c.id === entryId);
    if (!entry) return;
    state.cached = state.cached.filter(c => c.id !== entryId);
    cachedPanel.close();
    const folder = entry.folder && state.folders[entry.folder] ? entry.folder : null;
    const id = newId();
    state.docs[id] = makeDoc(uniqueName(entry.name, folder, 'file'), entry.text, folder);
    if (entry.font) state.docs[id].font = entry.font;
    if (entry.zoom) state.docs[id].zoom = entry.zoom;
    for (const { key } of FILE_COLORS) {
        const color = normalizeColor(entry[key]);
        if (color) state.docs[id][key] = color;
    }
    ensureMeta(id);
    openFile(id);
    renderCached();
}

cachedBtn.addEventListener('click', () => { renderCached(); cachedPanel.showModal(); });
$('cached-close').addEventListener('click', () => cachedPanel.close());
cachedPanel.addEventListener('click', (e) => { if (e.target === cachedPanel) cachedPanel.close(); });
cachedPanel.addEventListener('close', () => { if (state.focused) focusPane(state.focused); });
cachedEmpty.addEventListener('click', () => {
    if (!state.cached.length) return;
    if (!confirm(`Permanently delete all ${state.cached.length} ${state.cached.length === 1 ? 'item' : 'items'} in the Trash?`)) return;
    state.cached = [];
    saveNow();
    renderCached();
});

// ---- Persistence hooks ----
const flush = () => { stashAll(); saveNow(); };
window.addEventListener('beforeunload', (e) => {
    flush();
    if (hasUnsavedScratch()) { e.preventDefault(); e.returnValue = ''; }   // "Leave site? Changes may not be saved"
});
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

// Another browser tab of the editor saved: adopt its state unless we have typing pending.
window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue || status.textContent === 'Saving...' || renaming) return;
    try {
        const incoming = JSON.parse(e.newValue);
        if (!incoming?.docs) return;
        const keep = incoming.docs[state.focused] ? state.focused : incoming.focused;
        const scratch = Object.entries(state.docs).filter(([, d]) => d.scratch);
        state = normalize({ ...incoming, focused: keep });
        for (const [id, d] of scratch) state.docs[id] = d;   // scratch files live only in this tab
        migrateMeta();
        if (cachedPanel.open) renderCached();
        render({ stash: false, focus: false });
    } catch {}
});

// Offline support: cache the page and fonts.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/tools/text-editor/sw.js', { scope: '/tools/text-editor/' })
        .catch(err => console.warn('Service worker failed:', err));
}

// ---- Init ----
migrateMeta();
metaToggle.setAttribute('aria-pressed', state.showMeta);
applySidebarWidth();
setSidebar(true);
if (state.focused) setSel({ type: 'file', id: state.focused });
updateCachedButton();
saveNow();   // also fills in the storage meter
// Data from older editor versions was migrated into KEY above; drop the leftovers so
// nothing unaccounted-for sits in storage.
if (status.textContent === 'Autosaved') {
    [TABS_KEY, OLD_KEY, 'ganguli-text-editor-spellcheck'].forEach(k => localStorage.removeItem(k));
}
render({ stash: false });
