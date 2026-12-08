// diagram.js: ASCII diagram editor for the text editor.
//
// A grid of characters you build diagrams on: drag shapes (box, text, circle, database,
// diamond, person, cloud) from the palette, draw arrows, sketch with a pencil, then insert the
// result into the file you're editing as plain text.
//
// It isn't a pop-up: in diagram mode the window shows the file's text as the grid's background
// (read-only) and you draw on top of it; the tools/shapes/properties go in the sidebar.
//   AsciiDiagram.open({ container, side, baseText, owner, caretLine, onApply(text), onClose(reason), onFocus() })
//       onApply gets the whole file with the drawing stamped into it.
//   AsciiDiagram.remount(container, side)   -> move into a rebuilt window
//   AsciiDiagram.close(reason)              -> leave diagram mode ('cancel', 'apply', ...)
//
// The diagram stays in memory until you clear it, so closing and reopening continues where you were.
(function () {
    'use strict';

    const MIN_COLS = 100, MIN_ROWS = 40, MAX_COLS = 400, MAX_ROWS = 200;
    const SHAPE_MIME = 'text/x-ascii-shape';

    const MICROCONTROLLER = [
        '.-------------.',
        '|o   _|_|_   o|',
        '|o   .---.   o|',
        '|o  =| # |=  o|',
        "|o   '---'   o|",
        '|o    [:]    o|',
        '|o  []   []  o|',
        "'-----| |-----'",
        "      '-'",
    ];

    const SENSOR = [
        '.------------.',
        '|         (O)|  )))',
        '|  *         |',
        "'------------'",
    ];

    // ---- Shape catalogue ----
    // w/h: default size; min: smallest size when resizing; text: default label.
    // Order here is the palette order. Every shape has a screenshot preview in assets/shapes/<type>.png
    // (regenerate them with dev/make-shape-previews.mjs after changing how a shape draws).
    const SHAPES = {
        box: { label: 'Box', w: 14, h: 5, min: [3, 2], text: '', resizable: true },
        rounded: { label: 'Rounded', w: 14, h: 5, min: [4, 3], text: '', resizable: true },
        text: { label: 'Text', text: 'Text', palette: false },   // placed with the Text tool, not the palette
        circle: { label: 'Circle', w: 11, h: 5, min: [5, 3], text: '', resizable: true },
        diamond: { label: 'Diamond', w: 12, h: 5, min: [4, 3], text: '?', resizable: true },
        db: { label: 'Database', w: 15, h: 9, min: [10, 5], text: 'DB', resizable: true },
        server: { label: 'Server', w: 15, h: 9, min: [9, 5], text: 'Server', resizable: true },
        cloud: { label: 'Cloud', w: 22, h: 6, min: [14, 5], text: '', resizable: true },
        queue: { label: 'Queue', w: 18, h: 3, min: [8, 3], text: 'Queue', resizable: true },
        note: { label: 'Note', w: 14, h: 5, min: [6, 3], text: 'Note', resizable: true },
        person: { label: 'Person', text: '' },
        browser: { label: 'Browser', w: 26, h: 7, min: [14, 4], text: 'example.com', resizable: true },
        phone: { label: 'Phone', w: 11, h: 10, min: [9, 7], text: 'App', resizable: true },
        laptop: { label: 'Laptop', w: 20, h: 7, min: [12, 4], text: '', resizable: true },
        lb: { label: 'Load Bal.', w: 13, h: 5, min: [9, 5], text: 'LB', resizable: true },
        firewall: { label: 'Firewall', w: 18, h: 5, min: [8, 3], text: 'Firewall', resizable: true },
        folder: { label: 'Folder', w: 16, h: 5, min: [8, 4], text: '', resizable: true },
        vault: { label: 'Vault', w: 15, h: 7, min: [11, 7], text: 'Vault', resizable: true },
        docker: { label: 'Docker', text: '' },
        microcontroller: { label: 'micro controller', w: MICROCONTROLLER[0].length, h: MICROCONTROLLER.length + 1, text: 'ESP32' },
        router: { label: 'Router', text: '' },
        sensor: { label: 'Sensor', w: SENSOR[1].length, h: SENSOR.length, text: 'SENSOR' },
        bulb: { label: 'Bulb', text: '' },
        git: { label: 'Git', text: '' },
        line: { label: 'Arrow' },
    };
    for (const [type, spec] of Object.entries(SHAPES)) spec.img = `assets/shapes/${type}.png`;
    const CLOUD_DEFAULT = { w: 18, h: 5 };   // size for clouds saved before clouds were resizable
    const PERSON = [' O ', '/|\\', '/ \\'];
    // Docker whale silhouette with the logo's 5-3-1 stack of containers.
    const DOCKER = [
        '              ###',
        '      ### ### ###       /\\',
        '  ### ### ### ### ###  /  \\___',
        ".---------------------'       `-.",
        " \\    o                    __.-'",
        "  \\  _.-'               _.'",
        "   `-._             _.-'",
        "       `-----------'",
    ];
    const ROUTER = [
        ' |                   |',
        ' |       .---.       |',
        ' |        .-.        |',
        '.+-------------------+.',
        '| * * *  [ ][ ][ ][ ] |',
        "'---------------------'",
    ];
    const BULB = [
        ' \\   |   /',
        '    .-.',
        '-- ( w ) --',
        '    \\_/',
        '    [=]',
        "     '",
    ];
    const GIT = [
        '+------------+',
        ...[
            '\\',
            ' \\',
            '  \\',
            '  (O)',
            '   |\\',
            '   o \\',
            '   | (O)',
            '   |    \\',
            '   o     o',
            '   |',
            '   o',
        ].map(row => `| ${row.padEnd(10)} |`),
        '+------------+',
    ];
    const FIXED_ART = { docker: DOCKER, router: ROUTER, bulb: BULB, git: GIT };

    // ---- Diagram state ----
    let objs = [];           // shapes + lines, bottom to top
    let paint = {};          // pencil layer: "x,y" -> char (drawn on top)
    let nextId = 1;
    let selected = null;     // id
    let tool = 'select';     // select | line | pencil | eraser
    let pencilChar = '*';
    let history = [], future = [];
    let onInsert = null;

    // ---- DOM (built on first open) ----
    let dlg, stage, pre, overlay, propsEl, sizeNote, pencilInput, toolButtons = {};   // dlg: the editor's root element
    let onClose = null, onFocus = null;
    let sideEl = null;     // tools + shapes + properties, shown in the sidebar
    let baseLines = [];    // the file's text (tabs expanded), drawn underneath everything
    let baseRaw = [];      // the same lines exactly as in the file (kept for lines nothing touched)
    let owner = null;      // which file the current drawing belongs to
    let mounted = false;   // in diagram mode (even while its window is being rebuilt)
    let cw = 8, chh = 18, cols = MIN_COLS, rows = MIN_ROWS;

    const byId = (id) => objs.find(o => o.id === id);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    // ---------------------------------------------------------------------------------
    // Drawing: each shape writes characters into a grid through put(x, y, ch).
    // ---------------------------------------------------------------------------------
    function textSize(text) {
        const lines = String(text ?? '').split('\n');
        return { w: Math.max(1, ...lines.map(l => l.length)), h: lines.length };
    }

    // Size of shapes whose size comes from their content.
    function sizeOf(o) {
        if (o.type === 'text') return textSize(o.text);
        const art = FIXED_ART[o.type];
        if (art) return { w: Math.max(...art.map(row => row.length)), h: art.length + (o.text ? 1 : 0) };
        if (o.type === 'person') return { w: Math.max(5, (o.text || '').length), h: o.text ? 4 : 3 };
        if (o.type === 'cloud') return { w: o.w ?? CLOUD_DEFAULT.w, h: o.h ?? CLOUD_DEFAULT.h };
        if (o.type === 'line') {
            const cells = linePath(o);
            const xs = cells.map(c => c.x), ys = cells.map(c => c.y);
            const x = Math.min(...xs), y = Math.min(...ys);
            return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
        }
        return { w: o.w, h: o.h };
    }

    function bbox(o) {
        const s = sizeOf(o);
        return o.type === 'line' ? s : { x: o.x, y: o.y, w: s.w, h: s.h };
    }

    // Centered label lines inside a region (truncated to fit).
    function drawLabel(put, text, x0, y0, w, h) {
        if (!text || w <= 0 || h <= 0) return;
        const lines = String(text).split('\n').slice(0, h).map(l => l.slice(0, w));
        const top = y0 + Math.floor((h - lines.length) / 2);
        lines.forEach((l, i) => {
            const left = x0 + Math.floor((w - l.length) / 2);
            [...l].forEach((ch, j) => put(left + j, top + i, ch));
        });
    }

    function fillRow(put, y, from, to) { for (let x = from; x <= to; x++) put(x, y, ' '); }

    // A line/arrow is a right-angled route with up to three segments:
    //   orient 'h': across to x = mid, down/up, across to the end   (corners at (mid, y1) and (mid, y2))
    //   orient 'v': down/up to y = mid, across, down/up to the end  (corners at (x1, mid) and (x2, mid))
    // Dragging the bend handle changes `mid`, which moves both + corners. Older lines stored
    // route 'hv'/'vh' (a single corner); those map onto mid = the end point.
    function lineGeom(o) {
        const orient = o.orient || (o.route === 'vh' ? 'v' : 'h');
        const mid = o.mid ?? (orient === 'h' ? o.x2 : o.y2);
        const pts = orient === 'h'
            ? [[o.x1, o.y1], [mid, o.y1], [mid, o.y2], [o.x2, o.y2]]
            : [[o.x1, o.y1], [o.x1, mid], [o.x2, mid], [o.x2, o.y2]];
        return { orient, mid, pts };
    }

    // Where the bend handle sits: the middle of the segment between the two corners.
    function bendPoint(o) {
        const { orient, mid } = lineGeom(o);
        return orient === 'h' ? { x: mid, y: Math.round((o.y1 + o.y2) / 2) } : { x: Math.round((o.x1 + o.x2) / 2), y: mid };
    }

    // Straight line at any angle (o.style === 'straight'): each cell gets the character for the
    // step that reaches it: - across, | up/down, \ down-right/up-left, / up-right/down-left.
    function straightPath(o) {
        const { x1, y1, x2, y2 } = o;
        const ratio = Math.abs(x2 - x1) / Math.max(1, Math.abs(y2 - y1));
        const nearDiagonal = ratio >= 0.5 && ratio <= 2 && x1 !== x2 && y1 !== y2;
        const pts = [];
        if (nearDiagonal) {
            // One slash per row reads cleanly (no doubled // where the line shifts sideways).
            const sy = y1 < y2 ? 1 : -1;
            for (let y = y1; ; y += sy) {
                pts.push([Math.round(x1 + (y - y1) * (x2 - x1) / (y2 - y1)), y]);
                if (y === y2) break;
            }
        } else {
            // Shallow or steep: step cell by cell (Bresenham), mixing in - or |.
            let x = x1, y = y1;
            const dx = Math.abs(x2 - x1), dy = -Math.abs(y2 - y1), sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
            let err = dx + dy;
            for (;;) {
                pts.push([x, y]);
                if (x === x2 && y === y2) break;
                const e2 = 2 * err;
                if (e2 >= dy) { err += dy; x += sx; }
                if (e2 <= dx) { err += dx; y += sy; }
            }
        }
        if (pts.length === 1) return [{ x: x1, y: y1, ch: o.arrowEnd || o.arrowStart ? '*' : '.' }];
        // Near 45° every cell uses the slash; shallow lines mix in -, steep ones mix in |.
        const diag = (x2 - x1) * (y2 - y1) > 0 ? '\\' : '/';
        const charFor = (a, b) => {
            if (nearDiagonal) return diag;
            const mx = b[0] - a[0], my = b[1] - a[1];
            if (!my) return '-';
            if (!mx) return '|';
            return diag;
        };
        const cells = pts.map((p, k) => ({ x: p[0], y: p[1], ch: k === 0 ? charFor(pts[0], pts[1]) : charFor(pts[k - 1], p) }));
        // Arrowheads point along the line's main direction.
        const across = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
        if (o.arrowEnd) cells[cells.length - 1].ch = across ? (x2 > x1 ? '>' : '<') : (y2 > y1 ? 'v' : '^');
        if (o.arrowStart) cells[0].ch = across ? (x2 > x1 ? '<' : '>') : (y2 > y1 ? '^' : 'v');
        return cells;
    }

    // The cells of a line. o.char (e.g. '*' or '#') draws the whole line with one character;
    // arrowheads are kept only if they're turned on.
    function linePath(o) {
        const cells = o.style === 'straight' ? straightPath(o) : anglePath(o);
        if (!o.char) return cells;
        return cells.map((c, i) => {
            const isHead = (i === 0 && o.arrowStart) || (i === cells.length - 1 && o.arrowEnd);
            return isHead && cells.length > 1 ? c : { ...c, ch: o.char };
        });
    }

    // Right-angled route: - and | along the way, + at every corner, arrowheads at the ends.
    function anglePath(o) {
        const { pts } = lineGeom(o);
        let [cx, cy] = pts[0];
        const steps = [{ x: cx, y: cy, dir: null }];
        for (let i = 1; i < pts.length; i++) {
            const [tx, ty] = pts[i];
            while (cx !== tx || cy !== ty) {
                let dir;
                if (cx !== tx) { const st = Math.sign(tx - cx); cx += st; dir = st > 0 ? 'R' : 'L'; }
                else { const st = Math.sign(ty - cy); cy += st; dir = st > 0 ? 'D' : 'U'; }
                steps.push({ x: cx, y: cy, dir });
            }
        }
        if (steps.length === 1) return [{ x: cx, y: cy, ch: o.arrowEnd || o.arrowStart ? '*' : '+' }];
        const horiz = (d) => d === 'R' || d === 'L';
        const cells = steps.map((st, k) => {
            const dIn = k === 0 ? steps[1].dir : st.dir;
            const dOut = k === steps.length - 1 ? st.dir : steps[k + 1].dir;
            const ch = horiz(dIn) && horiz(dOut) ? '-' : !horiz(dIn) && !horiz(dOut) ? '|' : '+';
            return { x: st.x, y: st.y, ch };
        });
        const head = { R: '>', L: '<', D: 'v', U: '^' };
        const tail = { R: '<', L: '>', D: '^', U: 'v' };
        if (o.arrowStart) cells[0].ch = tail[steps[1].dir];
        if (o.arrowEnd) cells[cells.length - 1].ch = head[steps[steps.length - 1].dir];
        return cells;
    }

    function drawShape(o, put) {
        const { x, y } = o;
        switch (o.type) {
            case 'box': {
                const { w, h } = o;
                for (let i = 0; i < w; i++) { put(x + i, y, '-'); put(x + i, y + h - 1, '-'); }
                for (let j = 0; j < h; j++) { put(x, y + j, '|'); put(x + w - 1, y + j, '|'); }
                put(x, y, '+'); put(x + w - 1, y, '+'); put(x, y + h - 1, '+'); put(x + w - 1, y + h - 1, '+');
                for (let j = 1; j < h - 1; j++) fillRow(put, y + j, x + 1, x + w - 2);
                drawLabel(put, o.text, x + 1, y + 1, w - 2, h - 2);
                break;
            }
            case 'text': {
                String(o.text ?? '').split('\n').forEach((l, j) => [...l].forEach((ch, i) => put(x + i, y + j, ch)));
                break;
            }
            case 'circle': {
                const { w, h } = o;
                const d = Math.max(0, Math.min(Math.floor((h - 2) / 2), Math.floor((w - 3) / 4), 3));
                for (let r = 0; r < h; r++) {
                    let l, rr, a, b;
                    if (r === 0) { l = d; rr = w - 1 - d; a = '.'; b = '.'; for (let i = l + 1; i < rr; i++) put(x + i, y, '-'); }
                    else if (r === h - 1) { l = d; rr = w - 1 - d; a = "'"; b = "'"; for (let i = l + 1; i < rr; i++) put(x + i, y + r, '-'); }
                    else if (r <= d) { l = d - r; rr = w - 1 - l; a = '/'; b = '\\'; }
                    else if (r >= h - 1 - d) { l = d - (h - 1 - r); rr = w - 1 - l; a = '\\'; b = '/'; }
                    else { l = 0; rr = w - 1; a = '|'; b = '|'; }
                    put(x + l, y + r, a); put(x + rr, y + r, b);
                    if (r > 0 && r < h - 1) fillRow(put, y + r, x + l + 1, x + rr - 1);
                }
                drawLabel(put, o.text, x + 1, y + 1, w - 2, h - 2);
                break;
            }
            case 'db': {
                // Stacked cylinder with curves: a rounded lid, smile-shaped rings between bands
                // ('-.___.-'), a rounded bottom. Only the top band has the status dot.
                // Height is 3 + 2 per band.
                const { w, h } = o;
                const bands = Math.max(1, Math.floor((h - 3) / 2));
                // '-._____.-' from column l to r (inclusive)
                const smile = (yy, l, r) => {
                    put(x + l, yy, "'"); put(x + l + 1, yy, '-'); put(x + l + 2, yy, '.');
                    for (let i = l + 3; i <= r - 3; i++) put(x + i, yy, '_');
                    put(x + r - 2, yy, '.'); put(x + r - 1, yy, '-'); put(x + r, yy, "'");
                };
                // lid:   _.-----._
                //      .'         '.
                put(x + 2, y, '_'); put(x + 3, y, '.'); for (let i = 4; i <= w - 5; i++) put(x + i, y, '-'); put(x + w - 4, y, '.'); put(x + w - 3, y, '_');
                put(x, y + 1, '.'); put(x + 1, y + 1, "'"); fillRow(put, y + 1, x + 2, x + w - 3); put(x + w - 2, y + 1, "'"); put(x + w - 1, y + 1, '.');
                put(x, y + 2, '|'); smile(y + 2, 1, w - 2); put(x + w - 1, y + 2, '|');
                const labels = String(o.text || '').split('\n');
                for (let b = 0; b < bands; b++) {
                    const row = y + 3 + b * 2;
                    put(x, row, '|'); fillRow(put, row, x + 1, x + w - 2); put(x + w - 1, row, '|');
                    if (b === 0) put(x + w - 3, row, 'o');
                    if (labels[b]) drawLabel(put, labels[b], x + 1, row, w - 5, 1);
                    if (b < bands - 1) { put(x, row + 1, '|'); fillRow(put, row + 1, x + 1, x + w - 2); smile(row + 1, 1, w - 2); put(x + w - 1, row + 1, '|'); }
                    else smile(row + 1, 1, w - 2);   // rounded bottom
                }
                break;
            }
            case 'server': {
                // Server rack: angled top, then units (a row of lights + a divider).
                const { w, h } = o;
                const units = Math.max(1, Math.floor((h - 3) / 2));
                const divider = (yy) => { put(x, yy, '+'); for (let i = 1; i < w - 1; i++) put(x + i, yy, '-'); put(x + w - 1, yy, '+'); };
                put(x + 2, y, '.'); for (let i = 3; i < w - 3; i++) put(x + i, y, '-'); put(x + w - 3, y, '.');
                put(x + 1, y + 1, '/'); fillRow(put, y + 1, x + 2, x + w - 3); put(x + w - 2, y + 1, '\\');
                divider(y + 2);
                const labels = String(o.text || '').split('\n');
                for (let u = 0; u < units; u++) {
                    const row = y + 3 + u * 2;
                    put(x, row, '|'); fillRow(put, row, x + 1, x + w - 2); put(x + w - 1, row, '|');
                    for (let i = 0; i < 3 && 2 + i < w - 2; i++) put(x + 2 + i, row, 'o');
                    if (labels[u]) drawLabel(put, labels[u], x + 6, row, w - 7, 1);
                    divider(row + 1);
                }
                break;
            }
            case 'diamond': {
                const w = o.w, h = o.h;
                const mid = Math.floor((h - 1) / 2);
                const cx = x + w / 2;              // w is even: cx-1 | cx are the two centre columns
                const span = w / 2 - 1;
                for (let r = 0; r < h; r++) {
                    const dist = Math.max(0, mid - Math.abs(r - mid));
                    const half = mid ? Math.round(dist * span / mid) : span;
                    const l = cx - 1 - half, rr = cx + half;
                    const [a, b] = r < mid ? ['/', '\\'] : r === mid ? ['<', '>'] : ['\\', '/'];
                    put(l, y + r, a); put(rr, y + r, b);
                    fillRow(put, y + r, l + 1, rr - 1);
                }
                drawLabel(put, o.text, x + 2, y + mid, w - 4, 1);
                break;
            }
            case 'person': {
                const { w } = sizeOf(o);
                const left = x + Math.floor((w - 3) / 2);
                PERSON.forEach((l, j) => [...l].forEach((ch, i) => put(left + i, y + j, ch)));
                if (o.text) drawLabel(put, o.text, x, y + 3, w, 1);
                break;
            }
            case 'cloud': {
                // Bumps across the top (2 on small clouds, 3 on medium, at most 4), alternating
                // short and tall, then a flat shoulder on the right, straight sides and a flat
                // bottom. Each bump is drawn whole (cap, then sides), shortest first, so taller
                // bumps overlap the shorter ones neatly.
                const { w, h } = sizeOf(o);
                const base = 2;
                for (let i = 1; i < w - 2; i++) put(x + i, y + base, '-');
                put(x + w - 2, y + base, '.');
                for (let r = base + 1; r < h - 1; r++) { put(x, y + r, '('); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, ')'); }
                put(x + 1, y + h - 1, '`'); for (let i = 2; i < w - 2; i++) put(x + i, y + h - 1, '-'); put(x + w - 2, y + h - 1, "'");
                const k = w < 20 ? 2 : w < 30 ? 3 : 4;
                const weights = { 2: [0.42, 0.58], 3: [0.3, 0.4, 0.3], 4: [0.22, 0.3, 0.2, 0.28] }[k];
                const peaks = { 2: [1, 0], 3: [1, 0, 1], 4: [1, 0, 1, 0] }[k];
                const start = 1, end = Math.min(Math.round(w * 0.8), w - 5);
                const bumps = [];
                let pos = start;
                weights.forEach((wt, i) => {
                    const span = i === k - 1 ? end - pos + 1 : Math.max(5, Math.round((end - start) * wt));
                    bumps.push({ l: pos, r: pos + span - 1, p: peaks[i] });
                    pos += span - 1;                       // neighbours share their edge column
                });
                for (const b of [...bumps].sort((a, z) => z.p - a.p)) {
                    for (let r = b.p + 1; r <= base; r++) fillRow(put, y + r, x + b.l + 1, x + b.r - 1);
                    put(x + b.l + 1, y + b.p, '.'); for (let i = b.l + 2; i < b.r - 1; i++) put(x + i, y + b.p, '-'); put(x + b.r - 1, y + b.p, '.');
                    put(x + b.l, y + b.p + 1, '('); put(x + b.r, y + b.p + 1, ')');
                    for (let r = b.p + 2; r <= base; r++) { put(x + b.l, y + r, ' '); put(x + b.r, y + r, ' '); }
                }
                // A tall last bump steps down onto the shoulder.
                const last = bumps[bumps.length - 1];
                if (last.p === 0) put(x + last.r + 1, y + base, ')');
                if (h > 4) drawLabel(put, o.text, x + 1, y + base + 1, w - 2, h - base - 2);
                else drawLabel(put, o.text, x + 2, y + base, w - 4, 1);
                break;
            }
            case 'browser': {
                // .----------------------.
                // | o o o  example.com    |
                // |----------------------|
                // |                      |
                // '----------------------'
                const { w, h } = o;
                put(x, y, '.'); for (let i = 1; i < w - 1; i++) put(x + i, y, '-'); put(x + w - 1, y, '.');
                put(x, y + 1, '|'); fillRow(put, y + 1, x + 1, x + w - 2); put(x + w - 1, y + 1, '|');
                put(x + 2, y + 1, 'o'); put(x + 4, y + 1, 'o'); put(x + 6, y + 1, 'o');
                [...String(o.text || '').slice(0, w - 11)].forEach((ch, i) => put(x + 9 + i, y + 1, ch));
                put(x, y + 2, '|'); for (let i = 1; i < w - 1; i++) put(x + i, y + 2, '-'); put(x + w - 1, y + 2, '|');
                for (let r = 3; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x, y + h - 1, "'"); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, "'");
                break;
            }
            case 'phone': {
                // Rounded body, a screen, a home button.
                const { w, h } = o;
                put(x, y, '.'); for (let i = 1; i < w - 1; i++) put(x + i, y, '-'); put(x + w - 1, y, '.');
                for (let r = 1; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x + 2, y + 1, '.'); for (let i = 3; i < w - 3; i++) put(x + i, y + 1, '-'); put(x + w - 3, y + 1, '.');
                for (let r = 2; r < h - 3; r++) { put(x + 2, y + r, '|'); put(x + w - 3, y + r, '|'); }
                put(x + 2, y + h - 3, "'"); for (let i = 3; i < w - 3; i++) put(x + i, y + h - 3, '-'); put(x + w - 3, y + h - 3, "'");
                const mid = x + Math.floor(w / 2);
                put(mid - 1, y + h - 2, '('); put(mid, y + h - 2, '_'); put(mid + 1, y + h - 2, ')');
                put(x, y + h - 1, "'"); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, "'");
                drawLabel(put, o.text, x + 3, y + 2, w - 6, h - 5);
                break;
            }
            case 'laptop': {
                // A screen on a wider base:   .--------.
                //                             |        |
                //                             '--------'
                //                           /____________\
                const { w, h } = o;
                const l = 2, r = w - 3;
                put(x + l, y, '.'); for (let i = l + 1; i < r; i++) put(x + i, y, '-'); put(x + r, y, '.');
                for (let k = 1; k < h - 2; k++) { put(x + l, y + k, '|'); fillRow(put, y + k, x + l + 1, x + r - 1); put(x + r, y + k, '|'); }
                put(x + l, y + h - 2, "'"); for (let i = l + 1; i < r; i++) put(x + i, y + h - 2, '-'); put(x + r, y + h - 2, "'");
                put(x, y + h - 1, '/'); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '_'); put(x + w - 1, y + h - 1, '\\');
                drawLabel(put, o.text, x + l + 1, y + 1, r - l - 1, h - 3);
                break;
            }
            case 'lb': {
                // A circle with a "spreads traffic" mark: <=+=>
                drawShape({ ...o, type: 'circle', text: '' }, put);
                const { w, h } = o;
                const mid = Math.floor((h - 1) / 2);
                drawLabel(put, '<=+=>', x + 1, y + mid, w - 2, 1);
                if (o.text && h >= 5) drawLabel(put, o.text, x + 2, y + mid - 1, w - 4, 1);
                break;
            }
            case 'firewall': {
                // A brick wall, label in the top edge.
                const { w, h } = o;
                for (const r of [0, h - 1]) { put(x, y + r, '+'); for (let i = 1; i < w - 1; i++) put(x + i, y + r, '-'); put(x + w - 1, y + r, '+'); }
                for (let r = 1; r < h - 1; r++) {
                    put(x, y + r, '|'); put(x + w - 1, y + r, '|');
                    const shift = (r % 2) ? 0 : 2;
                    for (let i = 1; i < w - 1; i++) put(x + i, y + r, ((i - 1 + shift) % 4 === 3 && i < w - 2) ? '|' : '_');
                }
                if (o.text) drawLabel(put, ` ${o.text} `, x + 1, y, w - 2, 1);
                break;
            }
            case 'folder': {
                // .-----.
                // |     '---------.
                // |               |
                // '---------------'
                const { w, h } = o;
                const tab = Math.max(4, Math.round(w * 0.35));
                put(x, y, '.'); for (let i = 1; i < tab - 1; i++) put(x + i, y, '-'); put(x + tab - 1, y, '.');
                put(x, y + 1, '|'); fillRow(put, y + 1, x + 1, x + w - 2); put(x + tab - 1, y + 1, "'");
                for (let i = tab; i < w - 1; i++) put(x + i, y + 1, '-'); put(x + w - 1, y + 1, '.');
                for (let r = 2; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x, y + h - 1, "'"); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, "'");
                drawLabel(put, o.text, x + 1, y + 2, w - 2, h - 3);
                break;
            }
            case 'vault': {
                // A safe: door with a dial and a handle, label in the bottom edge.
                const { w, h } = o;
                put(x, y, '.'); for (let i = 1; i < w - 1; i++) put(x + i, y, '-'); put(x + w - 1, y, '.');
                for (let r = 1; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x, y + h - 1, "'"); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, "'");
                put(x + 2, y + 1, '.'); for (let i = 3; i < w - 3; i++) put(x + i, y + 1, '-'); put(x + w - 3, y + 1, '.');
                for (let r = 2; r < h - 2; r++) { put(x + 2, y + r, '|'); put(x + w - 3, y + r, '|'); }
                put(x + 2, y + h - 2, "'"); for (let i = 3; i < w - 3; i++) put(x + i, y + h - 2, '-'); put(x + w - 3, y + h - 2, "'");
                const cx = x + Math.floor((w - 1) / 2), cy = y + Math.floor((h - 1) / 2);
                ['.-.', '( + )', "'-'"].forEach((l, k) => [...l].forEach((ch, i) => put(cx - (k === 1 ? 2 : 1) + i, cy - 1 + k, ch)));
                put(x + w - 2, cy, '=');
                if (o.text) drawLabel(put, ` ${o.text} `, x + 1, y + h - 1, w - 2, 1);
                break;
            }
            case 'docker':
            case 'bulb': {
                const art = FIXED_ART[o.type];
                art.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== ' ') put(x + i, y + j, ch); }));
                if (o.text) drawLabel(put, o.text, x, y + art.length, sizeOf(o).w, 1);
                break;
            }
            case 'router':
            case 'git': {
                const art = FIXED_ART[o.type];
                const firstFilledRow = o.type === 'router' ? 3 : 0;
                art.forEach((row, j) => [...row].forEach((ch, i) => {
                    if (j >= firstFilledRow || ch !== ' ') put(x + i, y + j, ch);
                }));
                if (o.text) drawLabel(put, o.text, x, y + art.length, sizeOf(o).w, 1);
                break;
            }
            case 'sensor': {
                SENSOR.forEach((row, j) => [...row].forEach((ch, i) => {
                    if (i < SENSOR[0].length || ch !== ' ') put(x + i, y + j, ch);
                }));
                drawLabel(put, o.text, x + 1, y + 1, 8, 1);
                break;
            }
            case 'microcontroller': {
                drawLabel(put, o.text, x, y, o.w, 1);
                MICROCONTROLLER.forEach((row, j) => [...row].forEach((ch, i) => {
                    if (j < MICROCONTROLLER.length - 1 || ch !== ' ') put(x + i, y + j + 1, ch);
                }));
                break;
            }
            case 'rounded': {
                // .----------.
                // |          |
                // '----------'
                const { w, h } = o;
                put(x, y, '.'); for (let i = 1; i < w - 1; i++) put(x + i, y, '-'); put(x + w - 1, y, '.');
                for (let r = 1; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x, y + h - 1, "'"); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, "'");
                drawLabel(put, o.text, x + 1, y + 1, w - 2, h - 2);
                break;
            }
            case 'note': {
                // Page with a folded top-right corner:
                // +--------.
                // |         \
                // |  Note    |
                // +----------+
                const { w, h } = o;
                put(x, y, '+'); for (let i = 1; i < w - 2; i++) put(x + i, y, '-'); put(x + w - 2, y, '.');
                put(x, y + 1, '|'); fillRow(put, y + 1, x + 1, x + w - 2); put(x + w - 1, y + 1, '\\');
                for (let r = 2; r < h - 1; r++) { put(x, y + r, '|'); fillRow(put, y + r, x + 1, x + w - 2); put(x + w - 1, y + r, '|'); }
                put(x, y + h - 1, '+'); for (let i = 1; i < w - 1; i++) put(x + i, y + h - 1, '-'); put(x + w - 1, y + h - 1, '+');
                drawLabel(put, o.text, x + 1, y + 1, w - 3, h - 2);
                break;
            }
            case 'queue': {
                // A cylinder on its side (message queue / stream). Always 3 rows tall.
                //  .--------------.
                // ( (   Queue      )
                //  `--------------'
                const { w } = o;
                put(x + 1, y, '.'); for (let i = 2; i < w - 2; i++) put(x + i, y, '-'); put(x + w - 2, y, '.');
                put(x, y + 1, '('); fillRow(put, y + 1, x + 1, x + w - 2); put(x + 2, y + 1, '('); put(x + w - 1, y + 1, ')');
                put(x + 1, y + 2, '`'); for (let i = 2; i < w - 2; i++) put(x + i, y + 2, '-'); put(x + w - 2, y + 2, "'");
                drawLabel(put, o.text, x + 3, y + 1, w - 4, 1);
                break;
            }
            case 'line':
                for (const c of linePath(o)) put(c.x, c.y, c.ch);
                break;
        }
    }

    // Build the whole character grid.
    const expandTabs = (line) => line.replace(/[^\t]*\t/g, (m) => { const t = m.slice(0, -1); return t + ' '.repeat(8 - (t.length % 8)); });

    function compose({ withBase = true } = {}) {
        let maxX = 0, maxY = 0;
        if (withBase) { maxY = baseLines.length; for (const l of baseLines) maxX = Math.max(maxX, l.length); }
        for (const o of objs) { const b = bbox(o); maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h); }
        for (const k of Object.keys(paint)) { const [px, py] = k.split(',').map(Number); maxX = Math.max(maxX, px + 1); maxY = Math.max(maxY, py + 1); }
        cols = clamp(Math.max(MIN_COLS, maxX + 20), MIN_COLS, MAX_COLS);
        rows = clamp(Math.max(MIN_ROWS, maxY + 10), MIN_ROWS, MAX_ROWS);
        const grid = Array.from({ length: rows }, () => Array(cols).fill(' '));
        const put = (x, y, ch) => { if (x >= 0 && y >= 0 && x < cols && y < rows) grid[y][x] = ch; };
        if (withBase) baseLines.forEach((l, y) => [...l].forEach((ch, x) => put(x, y, ch)));
        for (const o of objs) drawShape(o, put);
        for (const [k, ch] of Object.entries(paint)) { const [px, py] = k.split(',').map(Number); put(px, py, ch); }
        return grid;
    }

    // The whole file with the drawing stamped in (what "Done" writes back). Only lines the drawing
    // touches are rewritten (tabs there become spaces); every other line is kept exactly as it was.
    function mergedText() {
        const grid = compose();
        const drawn = compose({ withBase: false });
        const touched = new Set();
        drawn.forEach((row, y) => { if (row.some(ch => ch !== ' ')) touched.add(y); });
        for (const k of Object.keys(paint)) touched.add(Number(k.split(',')[1]));   // incl. erased cells
        let last = baseRaw.length - 1;
        for (const y of touched) last = Math.max(last, y);
        const out = [];
        for (let y = 0; y <= last; y++) {
            out.push(touched.has(y) || y >= baseRaw.length ? grid[y].join('').replace(/\s+$/, '') : baseRaw[y]);
        }
        return out.join('\n');
    }

    // Just the drawing (no file text): trimmed to its content, no trailing spaces.
    function exportText() {
        const grid = compose({ withBase: false });
        let top = rows, bottom = -1, left = cols, right = -1;
        grid.forEach((row, y) => row.forEach((ch, x) => {
            if (ch !== ' ') { top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
        }));
        if (bottom < 0) return '';
        return grid.slice(top, bottom + 1).map(r => r.slice(left, right + 1).join('').replace(/\s+$/, '')).join('\n');
    }

    // ---------------------------------------------------------------------------------
    // Editing helpers
    // ---------------------------------------------------------------------------------
    const snapshotOf = () => JSON.stringify({ objs, paint });
    function snapshot() {
        history.push(snapshotOf());
        if (history.length > 200) history.shift();
        future = [];
    }
    function restore(json) {
        const s = JSON.parse(json);
        objs = s.objs; paint = s.paint;
        if (selected && !byId(selected)) selected = null;
        render();
    }
    function undo() { if (!history.length) return; future.push(snapshotOf()); restore(history.pop()); }
    function redo() { if (!future.length) return; history.push(snapshotOf()); restore(future.pop()); }

    function addShape(type, cx, cy, { record = true } = {}) {
        const spec = SHAPES[type];
        if (!spec) return null;
        if (record) snapshot();
        let o;
        if (type === 'line') {
            o = { id: nextId++, type, x1: cx - 5, y1: cy, x2: cx + 5, y2: cy, arrowStart: false, arrowEnd: true, orient: 'h' };
            o.x1 = Math.max(0, o.x1);
        } else {
            o = { id: nextId++, type, x: 0, y: 0, text: spec.text ?? '' };
            if (spec.w) { o.w = spec.w; o.h = spec.h; }
            const s = sizeOf(o);
            o.x = Math.max(0, cx - Math.floor(s.w / 2));
            o.y = Math.max(0, cy - Math.floor(s.h / 2));
        }
        objs.push(o);
        selected = o.id;
        render();
        return o;
    }

    function removeSelected() {
        if (!selected) return;
        snapshot();
        objs = objs.filter(o => o.id !== selected);
        selected = null;
        render();
    }

    function duplicateSelected() {
        const o = byId(selected);
        if (!o) return;
        snapshot();
        const c = { ...JSON.parse(JSON.stringify(o)), id: nextId++ };
        if (c.type === 'line') moveBy(c, 2, 1); else { c.x += 2; c.y += 1; }
        objs.push(c);
        selected = c.id;
        render();
    }

    function reorder(toFront) {
        const o = byId(selected);
        if (!o) return;
        snapshot();
        objs = objs.filter(x => x !== o);
        if (toFront) objs.push(o); else objs.unshift(o);
        render();
    }

    function moveBy(o, dx, dy) {
        if (o.type === 'line') {
            const b = bbox(o);
            dx = Math.max(dx, -b.x); dy = Math.max(dy, -b.y);
            const { orient, mid } = lineGeom(o);
            if (o.mid !== undefined) o.mid = mid + (orient === 'h' ? dx : dy);
            o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy;
        } else {
            o.x = Math.max(0, o.x + dx); o.y = Math.max(0, o.y + dy);
        }
    }

    // Topmost thing under a cell.
    function hitTest(x, y) {
        for (let i = objs.length - 1; i >= 0; i--) {
            const o = objs[i];
            if (o.type === 'line') {
                if (linePath(o).some(c => Math.abs(c.x - x) <= 0 && Math.abs(c.y - y) <= 0)) return o;
                continue;
            }
            const b = bbox(o);
            if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return o;
        }
        return null;
    }

    function paintCell(x, y) {
        if (x < 0 || y < 0) return;
        const k = `${x},${y}`;
        // The eraser also blanks the file's own text (a space on the paint layer hides it).
        if (tool === 'eraser') { if ((baseLines[y] || '')[x]?.trim()) paint[k] = ' '; else delete paint[k]; }
        else paint[k] = pencilChar || '*';
    }

    // Paint every cell between two points (so fast strokes don't leave gaps).
    function paintLine(a, b) {
        let { x: x0, y: y0 } = a;
        const { x: x1, y: y1 } = b;
        const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
            paintCell(x0, y0);
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= dy) { err += dy; x0 += sx; }
            if (e2 <= dx) { err += dx; y0 += sy; }
        }
    }

    // ---------------------------------------------------------------------------------
    // UI
    // ---------------------------------------------------------------------------------
    function build() {
        dlg = document.createElement('div');
        dlg.id = 'diagram';
        dlg.setAttribute('role', 'region');
        dlg.setAttribute('aria-label', 'ASCII diagram editor');
        dlg.innerHTML = `
            <div class="dg-head">
                <h2>Diagram</h2>
                <span class="dg-hint">Draw on top of the file · drag shapes in from the sidebar · Del deletes · Ctrl+Z / Ctrl+Y</span>
                <button type="button" class="btn" data-act="clear" title="Remove everything you've drawn (the file's text stays)">Clear</button>
                <button type="button" class="btn" data-act="copy" title="Copy just the drawing">Copy</button>
                <button type="button" class="btn dg-primary" data-act="insert" title="Write the drawing into the file">Done</button>
                <button type="button" class="btn" data-act="close" title="Back to the text without changing the file (the drawing is kept)">Cancel</button>
            </div>
            <div class="dg-stage-wrap"><div class="dg-stage"><pre class="dg-grid"></pre><div class="dg-overlay" tabindex="0" aria-label="Diagram canvas"></div></div></div>
            <div class="dg-foot"><span class="dg-size"></span></div>`;
        sideEl = document.createElement('div');
        sideEl.id = 'diagram-side';
        sideEl.setAttribute('aria-label', 'Diagram tools');
        sideEl.innerHTML = `
            <div class="dg-palette" role="toolbar" aria-label="Tools and shapes">
                <div class="dg-group-label">Tools</div>
                <div class="dg-tools"></div>
                <label class="dg-pencil">Pencil character <input type="text" maxlength="1" value="*" aria-label="Pencil character"></label>
                <div class="dg-group-label">Shapes <span>(drag or click)</span></div>
                <div class="dg-shapes"></div>
            </div>
            <div class="dg-props"></div>`;
        sideEl.addEventListener('pointerdown', () => onFocus?.());
        dlg.addEventListener('pointerdown', () => onFocus?.());
        stage = dlg.querySelector('.dg-stage');
        pre = dlg.querySelector('.dg-grid');
        overlay = dlg.querySelector('.dg-overlay');
        propsEl = sideEl.querySelector('.dg-props');
        sizeNote = dlg.querySelector('.dg-size');
        pencilInput = sideEl.querySelector('.dg-pencil input');

        // Tools
        const tools = sideEl.querySelector('.dg-tools');
        for (const [id, label, icon, title] of [
            // Icons are Google Material Symbols (loaded in index.html, only these five glyphs).
            ['select', 'Select', 'arrow_selector_tool', 'Select, move and resize (V)'],
            ['line', 'Arrow', 'arrow_right_alt', 'Draw arrows: drag on the grid (A)'],
            ['pencil', 'Pencil', 'edit', 'Draw characters freehand (P)'],
            ['eraser', 'Eraser', 'ink_eraser', 'Erase pencil marks (E)'],
            ['diag', 'Line', 'diagonal_line', 'Draw straight lines at any angle, / and \\ (L)'],
            ['text', 'Text', 'text_fields', 'Click the grid to place text (T)'],
        ]) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dg-tool';
            b.innerHTML = `<span class="dg-tool-icon msym" aria-hidden="true">${icon}</span><span>${label}</span>`;
            b.title = title;
            b.addEventListener('click', () => setTool(id));
            toolButtons[id] = b;
            tools.append(b);
        }
        pencilInput.addEventListener('input', () => { pencilChar = pencilInput.value || '*'; });
        pencilInput.addEventListener('focus', () => setTool('pencil'));

        // Shapes palette: drag onto the grid, or click to add in the middle of the view.
        const shapes = sideEl.querySelector('.dg-shapes');
        for (const [type, spec] of Object.entries(SHAPES)) {
            if (spec.palette === false) continue;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dg-shape';
            b.draggable = true;
            b.title = `${spec.label}: drag onto the grid, or click to add`;
            // Palette preview: a screenshot of the shape if there is one (spec.img), else the ASCII icon.
            b.innerHTML = '<img alt="" draggable="false"><span></span>';
            b.firstChild.src = spec.img;
            b.firstChild.addEventListener('error', () => b.firstChild.remove());   // no preview: just the name
            b.lastChild.textContent = spec.label;
            b.addEventListener('dragstart', (e) => { e.dataTransfer.setData(SHAPE_MIME, type); e.dataTransfer.effectAllowed = 'copy'; });
            b.addEventListener('click', () => {
                const wrap = dlg.querySelector('.dg-stage-wrap');
                const cx = Math.floor((wrap.scrollLeft + wrap.clientWidth / 2) / cw);
                const cy = Math.floor((wrap.scrollTop + wrap.clientHeight / 2) / chh);
                setTool('select');
                addShape(type, cx, cy);
                overlay.focus();
            });
            shapes.append(b);
        }

        overlay.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(SHAPE_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
        overlay.addEventListener('drop', (e) => {
            const type = e.dataTransfer.getData(SHAPE_MIME);
            if (!type) return;
            e.preventDefault();
            const c = cellAt(e);
            setTool('select');
            addShape(type, c.x, c.y);
            overlay.focus();
        });

        wirePointer();
        wireKeys();

        dlg.querySelector('[data-act="close"]').addEventListener('click', () => close('cancel'));
        dlg.querySelector('[data-act="clear"]').addEventListener('click', () => {
            if ((objs.length || Object.keys(paint).length) && !confirm('Clear the whole diagram?')) return;
            snapshot();
            objs = []; paint = {}; selected = null;
            render();
        });
        dlg.querySelector('[data-act="copy"]').addEventListener('click', async (e) => {
            const text = exportText();
            const btn = e.currentTarget;
            try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied!'; }
            catch { btn.textContent = 'Copy failed'; }
            setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
        });
        dlg.querySelector('[data-act="insert"]').addEventListener('click', () => {
            const text = mergedText();
            const apply = onInsert;
            objs = []; paint = {}; selected = null; history = []; future = [];   // now part of the file's text
            close('apply');      // window goes back to text first, then the file is updated
            apply?.(text);
        });
        new ResizeObserver(() => { if (dlg.isConnected) measure(); }).observe(stage);
    }

    function setTool(t) {
        tool = t;
        for (const [id, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', id === t);
        overlay.dataset.tool = t;
        if (t !== 'select') { selected = null; render(); }
    }

    function measure() {
        const cs = getComputedStyle(pre);
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        cw = ctx.measureText('M'.repeat(100)).width / 100;
        chh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
        stage.style.setProperty('--cw', `${cw}px`);
        stage.style.setProperty('--chh', `${chh}px`);
        render();
    }

    function cellAt(e) {
        const r = pre.getBoundingClientRect();
        return { x: Math.max(0, Math.floor((e.clientX - r.left) / cw)), y: Math.max(0, Math.floor((e.clientY - r.top) / chh)) };
    }

    function render() {
        if (!dlg) return;
        const grid = compose();
        pre.textContent = grid.map(r => r.join('')).join('\n');
        stage.style.width = `${cols * cw}px`;
        stage.style.height = `${rows * chh}px`;
        overlay.querySelectorAll('.dg-sel, .dg-handle').forEach(n => n.remove());
        const o = byId(selected);
        if (o) {
            const b = bbox(o);
            const sel = document.createElement('div');
            sel.className = 'dg-sel';
            Object.assign(sel.style, { left: `${b.x * cw}px`, top: `${b.y * chh}px`, width: `${b.w * cw}px`, height: `${b.h * chh}px` });
            overlay.append(sel);
            const handle = (kind, x, y) => {
                const hd = document.createElement('div');
                hd.className = `dg-handle dg-${kind}`;
                hd.dataset.handle = kind;
                Object.assign(hd.style, { left: `${x}px`, top: `${y}px` });
                overlay.append(hd);
            };
            if (o.type === 'line') {
                handle('p1', (o.x1 + 0.5) * cw, (o.y1 + 0.5) * chh);
                handle('p2', (o.x2 + 0.5) * cw, (o.y2 + 0.5) * chh);
                if (o.style !== 'straight') {
                    const bp = bendPoint(o);
                    handle('bend', (bp.x + 0.5) * cw, (bp.y + 0.5) * chh);
                }
            } else if (SHAPES[o.type].resizable) {
                handle('resize', (b.x + b.w) * cw, (b.y + b.h) * chh);
            }
        }
        sizeNote.textContent = `${objs.length} item${objs.length === 1 ? '' : 's'} · grid ${cols}\u00d7${rows}`;
        renderProps();
    }

    // Right-hand panel: edit whatever is selected.
    function renderProps() {
        const o = byId(selected);
        propsEl.replaceChildren();
        const title = document.createElement('div');
        title.className = 'dg-group-label';
        if (!o) {
            title.textContent = 'Nothing selected';
            const p = document.createElement('p');
            p.className = 'dg-empty';
            p.textContent = tool === 'line' ? 'Drag on the grid to draw an arrow.'
                : tool === 'diag' ? 'Drag on the grid to draw a straight line at any angle.'
                : tool === 'text' ? 'Click the grid where the text should go.'
                : tool === 'pencil' ? `Drag on the grid to draw with \u201c${pencilChar}\u201d.`
                : tool === 'eraser' ? 'Drag over pencil marks to erase them.'
                : 'Click a shape to edit it, or drag one in from the left.';
            propsEl.append(title, p);
            return;
        }
        title.textContent = SHAPES[o.type].label;
        propsEl.append(title);

        const field = (labelText, input) => {
            const l = document.createElement('label');
            l.className = 'dg-field';
            const s = document.createElement('span');
            s.textContent = labelText;
            l.append(s, input);
            propsEl.append(l);
            return input;
        };

        if (o.type !== 'line') {
            const ta = document.createElement('textarea');
            ta.value = o.text || '';
            ta.rows = o.type === 'text' ? 4 : 2;
            ta.spellcheck = false;
            let recorded = false;
            ta.addEventListener('focus', () => { recorded = false; });
            ta.addEventListener('input', () => {
                if (!recorded) { snapshot(); recorded = true; }
                o.text = o.type === 'cloud' || o.type === 'diamond' || o.type === 'person' ? ta.value.replace(/\n/g, ' ') : ta.value;
                const keep = ta.selectionStart;
                render();
                const again = propsEl.querySelector('textarea');
                again.focus(); again.setSelectionRange(keep, keep);
            });
            field(o.type === 'text' ? 'Text' : 'Label', ta);
        } else {
            const check = (labelText, key) => {
                const c = document.createElement('input');
                c.type = 'checkbox';
                c.checked = !!o[key];
                c.addEventListener('change', () => { snapshot(); o[key] = c.checked; render(); });
                const l = document.createElement('label');
                l.className = 'dg-check';
                l.append(c, document.createTextNode(` ${labelText}`));
                propsEl.append(l);
            };
            check('Arrowhead at start', 'arrowStart');
            check('Arrowhead at end', 'arrowEnd');
            const route = document.createElement('select');
            route.innerHTML = '<option value="angled">Right-angled (- | +)</option><option value="straight">Straight, any angle (/ \\)</option>';
            route.value = o.style === 'straight' ? 'straight' : 'angled';
            route.addEventListener('change', () => {
                snapshot();
                if (route.value === 'straight') o.style = 'straight'; else delete o.style;
                render();
            });
            field('Route', route);
            // Characters: auto (- | / \ +), a preset, or any single character.
            const presets = ['*', '#', '=', '.', 'o'];
            const charSel = document.createElement('select');
            charSel.innerHTML = '<option value="">Auto (- | / \\ +)</option>'
                + presets.map(c => `<option value="${c}">${c}${c}${c}${c}${c}${c}</option>`).join('')
                + '<option value="custom">Custom\u2026</option>';
            const custom = document.createElement('input');
            custom.type = 'text';
            custom.maxLength = 1;
            custom.className = 'dg-char';
            custom.placeholder = '?';
            custom.setAttribute('aria-label', 'Custom line character');
            const isCustom = o.char && !presets.includes(o.char);
            charSel.value = isCustom ? 'custom' : (o.char || '');
            custom.value = isCustom ? o.char : '';
            custom.hidden = !isCustom;
            charSel.addEventListener('change', () => {
                snapshot();
                if (charSel.value === 'custom') { custom.hidden = false; custom.focus(); if (custom.value.trim()) o.char = custom.value; }
                else { custom.hidden = true; if (charSel.value) o.char = charSel.value; else delete o.char; }
                render();
                if (charSel.value === 'custom') propsEl.querySelector('.dg-char')?.focus();
            });
            custom.addEventListener('input', () => {
                const v = custom.value.trim();
                snapshot();
                if (v) o.char = v; else delete o.char;
                render();
                const again = propsEl.querySelector('.dg-char');
                again?.focus();
            });
            const charRow = document.createElement('div');
            charRow.className = 'dg-char-row';
            charRow.append(charSel, custom);
            field('Characters', charRow);
            if (o.style === 'straight') {
                const tip = document.createElement('p');
                tip.className = 'dg-empty';
                tip.textContent = 'Drag the round handles to move the start and end.';
                propsEl.append(tip);
            } else {
            const sel = document.createElement('select');
            sel.innerHTML = '<option value="h">Across \u2192 down/up \u2192 across</option><option value="v">Down/up \u2192 across \u2192 down/up</option>';
            sel.value = lineGeom(o).orient;
            sel.addEventListener('change', () => { snapshot(); o.orient = sel.value; delete o.route; delete o.mid; render(); });
            field('Bend direction', sel);
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.className = 'btn';
            reset.textContent = 'Reset bend';
            reset.title = 'Back to a simple L-shape (one corner)';
            reset.addEventListener('click', () => { snapshot(); delete o.mid; render(); });
            const tip = document.createElement('p');
            tip.className = 'dg-empty';
            tip.textContent = 'Drag the round handles to move the start and end, and the square one to move the + corners.';
            propsEl.append(reset, tip);
            }
        }

        const row = document.createElement('div');
        row.className = 'dg-actions';
        for (const [label, fn, cls] of [
            ['Duplicate', duplicateSelected, ''], ['To Front', () => reorder(true), ''],
            ['To Back', () => reorder(false), ''], ['Delete', removeSelected, 'danger'],
        ]) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `btn ${cls}`;
            b.textContent = label;
            b.addEventListener('click', fn);
            row.append(b);
        }
        propsEl.append(row);
    }

    function wirePointer() {
        let drag = null;
        overlay.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            overlay.focus({ preventScroll: true });
            const c = cellAt(e);
            const before = snapshotOf();
            const handleKind = e.target.dataset?.handle;
            if (handleKind) drag = { kind: handleKind, id: selected, before, from: c };
            else if (tool === 'pencil' || tool === 'eraser') { drag = { kind: 'paint', last: c, before }; paintCell(c.x, c.y); render(); }
            else if (tool === 'text') {
                // Click existing text to edit it, or empty space to place new text there.
                const hit = hitTest(c.x, c.y);
                if (hit && hit.type === 'text') selected = hit.id;
                else {
                    snapshot();
                    const o = addShape('text', c.x, c.y, { record: false });
                    o.x = c.x; o.y = c.y;
                }
                setTool('select');
                render();
                const ta = propsEl.querySelector('textarea');
                if (ta) { ta.focus(); ta.select(); }
                return;
            } else if (tool === 'line' || tool === 'diag') {
                const o = addShape('line', c.x, c.y, { record: false });
                Object.assign(o, { x1: c.x, y1: c.y, x2: c.x, y2: c.y });
                if (tool === 'diag') Object.assign(o, { style: 'straight', arrowEnd: false });
                drag = { kind: 'p2', id: o.id, fresh: true, before };
                render();
            } else {
                const hit = hitTest(c.x, c.y);
                selected = hit?.id ?? null;
                if (hit) drag = { kind: 'move', id: hit.id, from: c, orig: JSON.parse(JSON.stringify(hit)), before };
                render();
            }
            if (drag) overlay.setPointerCapture(e.pointerId);
        });
        overlay.addEventListener('pointermove', (e) => {
            const c = cellAt(e);
            if (!drag) {
                overlay.style.cursor = tool !== 'select' ? 'crosshair' : hitTest(c.x, c.y) ? 'move' : 'default';
                return;
            }
            const o = byId(drag.id);
            if (drag.kind === 'paint') { paintLine(drag.last, c); drag.last = c; }
            else if (drag.kind === 'move' && o) {
                Object.assign(o, JSON.parse(JSON.stringify(drag.orig)));
                moveBy(o, c.x - drag.from.x, c.y - drag.from.y);
            } else if (drag.kind === 'resize' && o) {
                const [mw, mh] = SHAPES[o.type].min;
                o.w = Math.max(mw, c.x - o.x + 1);
                o.h = Math.max(mh, c.y - o.y + 1);
                if (o.type === 'diamond') { o.w += o.w % 2; if (o.h % 2 === 0) o.h += 1; }
                if ((o.type === 'db' || o.type === 'server') && o.h % 2 === 0) o.h += 1;   // whole bands / units
                if (o.type === 'queue') o.h = 3;
            } else if ((drag.kind === 'p1' || drag.kind === 'p2') && o) {
                if (drag.kind === 'p1') { o.x1 = c.x; o.y1 = c.y; } else { o.x2 = c.x; o.y2 = c.y; }
            } else if (drag.kind === 'bend' && o) {
                // Straight lines can be bent either way: pick the direction you're dragging in.
                const { orient } = lineGeom(o);
                const straight = orient === 'h' ? o.y1 === o.y2 : o.x1 === o.x2;
                const dx = Math.abs(c.x - drag.from.x), dy = Math.abs(c.y - drag.from.y);
                let next = orient;
                if (straight && (orient === 'h' ? dy > dx : dx > dy)) next = orient === 'h' ? 'v' : 'h';
                o.orient = next;
                delete o.route;
                o.mid = next === 'h' ? c.x : c.y;
            }
            render();
        });
        const end = () => {
            if (!drag) return;
            const o = byId(drag.id);
            // A click with the arrow tool (no drag) doesn't leave a dot behind.
            if (drag.fresh && o && o.x1 === o.x2 && o.y1 === o.y2) { objs = objs.filter(x => x !== o); selected = null; }
            if (snapshotOf() !== drag.before) { history.push(drag.before); future = []; }
            drag = null;
            render();
        };
        overlay.addEventListener('pointerup', end);
        overlay.addEventListener('pointercancel', end);
        overlay.addEventListener('dblclick', () => propsEl.querySelector('textarea')?.focus());
    }

    function wireKeys() {
        const onKey = (e) => {
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
            const ctrl = e.ctrlKey || e.metaKey;
            if (ctrl && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
            if (ctrl && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
            if (ctrl && !typing && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
            if (typing) return;
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); return; }
            const o = byId(selected);
            const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            if (o && arrows[e.key]) {
                e.preventDefault();
                snapshot();
                const [dx, dy] = arrows[e.key];
                moveBy(o, dx * (e.shiftKey ? 5 : 1), dy * (e.shiftKey ? 5 : 1));
                render();
                return;
            }
            const keyTools = { v: 'select', a: 'line', l: 'diag', t: 'text', p: 'pencil', e: 'eraser' };
            if (!ctrl && !e.altKey && keyTools[e.key.toLowerCase()]) { setTool(keyTools[e.key.toLowerCase()]); return; }
            if (e.key === 'Escape' && (tool !== 'select' || selected)) {
                e.preventDefault();
                if (tool !== 'select') setTool('select'); else { selected = null; render(); }
            }
        };
        dlg.addEventListener('keydown', onKey);
        sideEl.addEventListener('keydown', onKey);
    }

    function open(opts = {}) {
        if (!dlg) build();
        if (mounted) close('moved');   // already open in another window: hand it over
        onInsert = opts.onApply || null;
        onClose = opts.onClose || null;
        onFocus = opts.onFocus || null;
        baseRaw = String(opts.baseText ?? '').split('\n');
        baseLines = baseRaw.map(expandTabs);
        // A drawing belongs to one file: opening on a different file starts fresh.
        if (opts.owner !== owner) { objs = []; paint = {}; selected = null; history = []; future = []; owner = opts.owner; }
        (opts.container || document.body).append(dlg);
        if (opts.side) opts.side.append(sideEl);
        mounted = true;
        setTool(tool);
        measure();
        // Start scrolled to where the cursor was.
        const wrap = dlg.querySelector('.dg-stage-wrap');
        wrap.scrollTop = Math.max(0, ((opts.caretLine || 0) - 3) * chh);
        overlay.focus({ preventScroll: true });
    }

    // The window was rebuilt: move into its new body (no callbacks fire).
    function remount(container, side) {
        if (!mounted) return;
        container.append(dlg);
        if (side && !side.contains(sideEl)) side.append(sideEl);
        measure();
    }

    function close(reason = 'cancel') {
        if (!mounted) return;
        mounted = false;
        dlg.remove();
        sideEl.remove();
        const done = onClose;
        onInsert = onClose = onFocus = null;
        done?.(reason);
    }

    const isOpen = () => mounted;

    // _state/_shapes/_addShape are for tooling (dev/make-shape-previews.mjs), not the UI.
    window.AsciiDiagram = { open, close, remount, isOpen, exportText, mergedText,
        _setBase: (text) => { baseRaw = String(text).split('\n'); baseLines = baseRaw.map(expandTabs); }, _state: () => ({ objs, paint }), _shapes: SHAPES, _addShape: (type) => addShape(type, 30, 15, { record: false }) };
})();
