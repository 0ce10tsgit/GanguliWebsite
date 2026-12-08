// make-shape-previews.mjs: regenerate the diagram palette previews (assets/shapes/<type>.png).
//
// Draws every shape exactly as the diagram editor does (default size), then screenshots it in
// headless Chrome: dark background, light monospace text, 2x resolution, grayscale smoothing.
//
// Run from tools/text-editor:   node dev/make-shape-previews.mjs
// Needs Node 22+ (built-in WebSocket) and Google Chrome.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9350;

// Load diagram.js with just enough of a fake browser to draw shapes.
globalThis.window = {};
globalThis.document = { createElement: () => ({}) };
eval(fs.readFileSync('diagram.js', 'utf8'));
const D = window.AsciiDiagram;
const state = D._state();

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shape-previews-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-lcd-text', '--force-device-scale-factor=2',
    `--remote-debugging-port=${PORT}`, '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
        await sleep(200);
        try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch {}
    }
    if (!target) throw new Error('Chrome did not start');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => { ws.onopen = r; });
    let id = 0;
    const waits = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Page.enable');

    fs.mkdirSync('assets/shapes', { recursive: true });
    for (const [type, spec] of Object.entries(D._shapes)) {
        if (spec.palette === false) continue;   // not in the palette (e.g. Text is a tool)
        state.objs.length = 0;
        D._addShape(type);
        const art = D.exportText().replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const html = `<html><body style="margin:0;background:#0f1113"><pre id="a" style="display:inline-block;margin:0;padding:8px 10px;`
            + `background:#0f1113;color:#e6e9ec;font:600 14px/18px Consolas,monospace">${art}</pre></body></html>`;
        await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
        await sleep(400);
        const box = JSON.parse((await send('Runtime.evaluate', {
            expression: 'JSON.stringify(document.getElementById("a").getBoundingClientRect())', returnByValue: true,
        })).result.result.value);
        const shot = await send('Page.captureScreenshot', {
            format: 'png', captureBeyondViewport: true,
            clip: { x: box.x, y: box.y, width: Math.ceil(box.width), height: Math.ceil(box.height), scale: 1 },
        });
        const file = `assets/shapes/${type}.png`;
        fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
        const buf = fs.readFileSync(file);
        console.log(`${file.padEnd(28)} ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`);
    }
    ws.close();
} finally {
    chrome.kill();
    await sleep(300);
    fs.rmSync(profile, { recursive: true, force: true });
}
