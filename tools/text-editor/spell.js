// spell.js: a small spell checker for the text editor.
//
// Loads the Hunspell en_US dictionary in ./vendor (the same format LibreOffice/Firefox use),
// expands its prefix/suffix rules into a word set once, then:
//   Spell.check(word)        -> true if the word is spelled correctly
//   Spell.suggest(word, n)   -> up to n best corrections, best first
// Exposed as window.Spell. Everything runs locally; nothing is sent anywhere.
(function () {
    'use strict';

    const words = new Set();       // every valid word form
    const noSuggest = new Set();   // valid, but never offered as a suggestion (offensive words)
    let rep = [];                  // common-misspelling table from the .aff ("alot" -> "a lot")
    let tryChars = 'esianrtolcdugmphbyfvkwz';
    let readyPromise = null;

    // ---- .aff: affix rules ----
    function parseAff(text) {
        const groups = { PFX: new Map(), SFX: new Map() };
        let noSuggestFlag = null, onlyInCompound = null;
        for (const raw of text.split(/\r?\n/)) {
            const line = raw.replace(/#.*$/, '').trim();
            if (!line) continue;
            const t = line.split(/\s+/);
            const type = t[0];
            if (type === 'TRY') tryChars = t[1].toLowerCase().replace(/[^a-z']/g, '');
            else if (type === 'NOSUGGEST') noSuggestFlag = t[1];
            else if (type === 'ONLYINCOMPOUND') onlyInCompound = t[1];
            else if (type === 'REP' && t.length === 3) rep.push([t[1], t[2].replace(/_/g, ' ')]);
            else if (type === 'PFX' || type === 'SFX') {
                const map = groups[type];
                const flag = t[1];
                if (!map.has(flag)) {               // header: SFX flag Y count
                    map.set(flag, { cross: t[2] === 'Y', rules: [] });
                    continue;
                }
                const strip = t[2] === '0' ? '' : t[2];
                const add = (t[3] || '').split('/')[0];
                const cond = t[4] || '.';
                map.get(flag).rules.push({
                    strip,
                    add: add === '0' ? '' : add,
                    cond: cond === '.' ? null : new RegExp(type === 'SFX' ? `${cond}$` : `^${cond}`),
                });
            }
        }
        return { pfx: groups.PFX, sfx: groups.SFX, noSuggestFlag, onlyInCompound };
    }

    // ---- .dic: stems + flags, expanded with the affix rules ----
    function expandDic(text, aff) {
        const lines = text.split(/\r?\n/);
        for (let i = 1; i < lines.length; i++) {           // line 0 is the word count
            const entry = lines[i].split(/\s/)[0];
            if (!entry) continue;
            const slash = entry.indexOf('/');
            const stem = slash < 0 ? entry : entry.slice(0, slash);
            const flags = slash < 0 ? '' : entry.slice(slash + 1);
            if (aff.onlyInCompound && flags.includes(aff.onlyInCompound)) continue;
            const target = aff.noSuggestFlag && flags.includes(aff.noSuggestFlag) ? noSuggest : null;
            const add = (w) => { words.add(w); if (target) target.add(w); };

            add(stem);
            const suffixed = [];                            // [form, crossable]
            for (const f of flags) {
                const g = aff.sfx.get(f);
                if (!g) continue;
                for (const r of g.rules) {
                    if (r.cond && !r.cond.test(stem)) continue;
                    if (r.strip && !stem.endsWith(r.strip)) continue;
                    const w = stem.slice(0, stem.length - r.strip.length) + r.add;
                    add(w);
                    suffixed.push([w, g.cross]);
                }
            }
            for (const f of flags) {
                const g = aff.pfx.get(f);
                if (!g) continue;
                for (const r of g.rules) {
                    const apply = (w) => {
                        if (r.cond && !r.cond.test(w)) return;
                        if (r.strip && !w.startsWith(r.strip)) return;
                        add(r.add + w.slice(r.strip.length));
                    };
                    apply(stem);
                    if (g.cross) for (const [w, cross] of suffixed) if (cross) apply(w);
                }
            }
        }
    }

    function load(base = 'vendor/en_US') {
        readyPromise ||= Promise.all([
            fetch(`${base}.aff`).then(r => { if (!r.ok) throw new Error(`${base}.aff: ${r.status}`); return r.text(); }),
            fetch(`${base}.dic`).then(r => { if (!r.ok) throw new Error(`${base}.dic: ${r.status}`); return r.text(); }),
        ]).then(([affText, dicText]) => {
            expandDic(dicText, parseAff(affText));
        });
        return readyPromise;
    }

    // ---- checking ----
    const isCap = (w) => w.length > 1 && w[0] === w[0].toUpperCase() && w.slice(1) === w.slice(1).toLowerCase();
    const isUpper = (w) => w === w.toUpperCase() && w !== w.toLowerCase();
    const capitalize = (w) => w.charAt(0).toUpperCase() + w.slice(1);

    function check(word) {
        word = word.replace(/’/g, "'");
        if (words.has(word)) return true;
        const lower = word.toLowerCase();
        // "Hello" at the start of a sentence, or "HELLO" shouted, is fine if "hello" is.
        if ((isCap(word) || isUpper(word)) && words.has(lower)) return true;
        if (isUpper(word) && words.has(capitalize(lower))) return true;   // "PARIS"
        // Possessive / trailing apostrophe: "James'", "dogs'"
        if (/'$/.test(word) && check(word.slice(0, -1))) return true;
        return false;
    }

    // ---- suggestions ----
    // Keys next to each other on a QWERTY keyboard: swapping one for a neighbour is a likely typo.
    const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
    const neighbours = {};
    rows.forEach((row, ri) => [...row].forEach((c, ci) => {
        const near = new Set();
        for (let dr = -1; dr <= 1; dr++) {
            const r = rows[ri + dr];
            if (!r) continue;
            for (let dc = -1; dc <= 1; dc++) if (r[ci + dc] && r[ci + dc] !== c) near.add(r[ci + dc]);
        }
        neighbours[c] = near;
    }));

    // Every string one edit away, with a cost (lower = more likely what you meant).
    function edits1(w) {
        const out = [];
        const letters = tryChars || 'abcdefghijklmnopqrstuvwxyz';
        for (let i = 0; i <= w.length; i++) {
            const a = w.slice(0, i), b = w.slice(i);
            if (b) out.push([a + b.slice(1), b[0] === w[i - 1] || b[0] === b[1] ? 0.7 : 1.1]);   // delete (doubled letters are cheap)
            if (b.length > 1) out.push([a + b[1] + b[0] + b.slice(2), 0.8]);                    // transpose
            for (const c of letters) {
                if (b && c !== b[0]) out.push([a + c + b.slice(1), neighbours[b[0]]?.has(c) ? 0.9 : 1.2]);   // replace
                out.push([a + c + b, c === w[i - 1] || c === b[0] ? 0.8 : 1.1]);                     // insert
            }
        }
        return out;
    }

    function suggest(word, n = 3) {
        const original = word.replace(/’/g, "'");
        const lower = original.toLowerCase();
        const scores = new Map();
        const consider = (cand, cost) => {
            if (!cand || cand === lower || noSuggest.has(cand)) return;
            const parts = cand.split(' ');
            if (!parts.every(p => check(p))) return;
            // Prefer keeping the first letter and a similar length.
            const penalty = (cand[0] !== lower[0] ? 0.4 : 0) + Math.abs(cand.length - lower.length) * 0.05;
            const s = cost + penalty;
            if (!scores.has(cand) || scores.get(cand) > s) scores.set(cand, s);
        };

        // Names are stored capitalised: "paris" -> "Paris" is the best fix there is.
        const cap = capitalize(lower);
        if (!isCap(original) && words.has(cap)) scores.set(cap, 0.1);
        // Known common misspellings first ("recieve" -> "receive", "alot" -> "a lot").
        for (const [from, to] of rep) {
            let at = lower.indexOf(from);
            while (at >= 0) {
                consider(lower.slice(0, at) + to + lower.slice(at + from.length), 0.3);
                at = lower.indexOf(from, at + 1);
            }
        }
        const one = edits1(lower);
        for (const [cand, cost] of one) consider(cand, cost);
        // Not enough close matches: look two edits away (still fast enough for one word).
        if (scores.size < n) {
            for (const [mid, c1] of one) {
                for (const [cand, c2] of edits1(mid)) if (words.has(cand)) consider(cand, c1 + c2 + 0.5);
            }
        }

        const ranked = [...scores.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([w]) => w);
        // Match the original's case.
        const fixCase = (s) => (isUpper(original) && original.length > 1 ? s.toUpperCase() : isCap(original) ? capitalize(s) : s);
        const seen = new Set();
        const result = [];
        for (const w of ranked) {
            const c = fixCase(w);
            if (!seen.has(c)) { seen.add(c); result.push(c); }
            if (result.length >= n) break;
        }
        return result;
    }

    window.Spell = {
        load,
        check,
        suggest,
        get ready() { return words.size > 0; },
        get size() { return words.size; },
    };
})();
