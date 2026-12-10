// spell.js: a small spell checker for the text editor.
//
// Loads the Hunspell en_US dictionary in ./vendor (the same format LibreOffice/Firefox use),
// expands its prefix/suffix rules into a word set once, then:
//   Spell.check(word)        -> true if the word is spelled correctly
//   Spell.suggest(word, n)   -> up to n best corrections, best first
//   Spell.complete(prefix, max) -> how many words start with prefix, and the words when there are <= max
// Exposed as window.Spell. Everything runs locally; nothing is sent anywhere.
(function () {
    'use strict';

    const words = new Set();       // every valid word form
    const noSuggest = new Set();   // valid, but never offered as a suggestion (offensive words)
    let rep = [];                  // common-misspelling table from the .aff ("alot" -> "a lot")
    let tryChars = 'esianrtolcdugmphbyfvkwz';
    let readyPromise = null;
    // Numbers for the settings panel.
    const stats = { state: 'idle', error: '', bytes: 0, stems: 0, affixRules: 0, loadMs: 0, indexMs: 0, trieNodes: 0, trieMs: 0, trieBytes: 0, lastFuzzy: null };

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
        for (const map of [groups.PFX, groups.SFX]) for (const g of map.values()) stats.affixRules += g.rules.length;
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
        if (readyPromise) return readyPromise;
        const t0 = performance.now();
        stats.state = 'loading';
        readyPromise = Promise.all([
            fetch(`${base}.aff`).then(r => { if (!r.ok) throw new Error(`${base}.aff: ${r.status}`); return r.text(); }),
            fetch(`${base}.dic`).then(r => { if (!r.ok) throw new Error(`${base}.dic: ${r.status}`); return r.text(); }),
        ]).then(([affText, dicText]) => {
            stats.bytes = new Blob([affText, dicText]).size;
            stats.stems = parseInt(dicText, 10) || 0;   // first line of a .dic is its word count
            expandDic(dicText, parseAff(affText));
            stats.loadMs = performance.now() - t0;
            stats.state = 'ready';
        }).catch((err) => {
            stats.state = 'error';
            stats.error = err.message;
            readyPromise = null;   // allow another try
            throw err;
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
        // One edit away: trying every variant (~250 for a 5-letter word) is the fastest way.
        for (const [cand, cost] of edits1(lower)) consider(cand, cost);
        // Not enough close matches: look further, by walking the dictionary trie (two edits away by
        // brute force is ~70,000 variants; the trie only follows branches that can still match).
        if (scores.size < n) {
            for (const [cand, cost] of fuzzySearch(lower, MAX_FUZZY_COST)) {
                if (cand === lower) continue;
                // Same scoring as above; more than one edit's worth costs extra, as before.
                const penalty = (cand[0] !== lower[0] ? 0.4 : 0) + Math.abs(cand.length - lower.length) * 0.05;
                const s = cost + (cost > MAX_ONE_EDIT ? 0.5 : 0) + penalty;
                if (!scores.has(cand) || scores.get(cand) > s) scores.set(cand, s);
            }
        }

        // Words found in the trie are lowercase keys; show them as the dictionary writes them ("Paris").
        const ranked = [...scores.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([w]) => display?.get(w) ?? w);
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

    // ---- completion ----
    // All words, lowercased and sorted. Every word starting with a prefix sits in one block of this
    // array, so two binary searches give how many there are without walking a trie.
    let sorted = null;     // lowercase forms, sorted
    let display = null;    // lowercase -> how to write it ("paris" -> "Paris")
    function buildSorted() {
        const t0 = performance.now();
        display = new Map();
        for (const w of words) {
            if (noSuggest.has(w)) continue;
            const lower = w.replace(/’/g, "'").toLowerCase();
            // Prefer the plain lowercase form when the dictionary has both ("bill" and "Bill").
            if (!display.has(lower) || w === lower) display.set(lower, w);
        }
        sorted = [...display.keys()].sort();
        stats.indexMs = performance.now() - t0;
    }
    function lowerBound(s) {
        let lo = 0, hi = sorted.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < s) lo = mid + 1; else hi = mid; }
        return lo;
    }

    // ---- trie, for fuzzy search ----
    // Built from the sorted list, so each new word only adds the nodes after what it shares with the
    // word before it. Stored in flat typed arrays (first child / next sibling) to keep memory small.
    let trie = null;   // { ch, first, next, word, nodes }
    function buildTrie() {
        if (!sorted) buildSorted();
        const t0 = performance.now();
        const lcp = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k; };
        let nodes = 1;
        for (let i = 0; i < sorted.length; i++) nodes += sorted[i].length - (i ? lcp(sorted[i - 1], sorted[i]) : 0);
        const ch = new Uint16Array(nodes);
        const first = new Int32Array(nodes).fill(-1);
        const next = new Int32Array(nodes).fill(-1);
        const word = new Int32Array(nodes).fill(-1);   // index into sorted if a word ends here
        const path = [0];                               // node at each depth along the previous word
        let count = 1, prev = '';
        for (let w = 0; w < sorted.length; w++) {
            const s = sorted[w];
            const k = lcp(prev, s);
            for (let d = k; d < s.length; d++) {
                const node = count++;
                ch[node] = s.charCodeAt(d);
                const parent = path[d];
                // Sorted input: the previous word's node at this depth (if it shares the parent) is the last child.
                if (d === k && prev.length > d) next[path[d + 1]] = node;
                else first[parent] = node;
                path[d + 1] = node;
            }
            path.length = s.length + 1;
            word[path[s.length]] = w;
            prev = s;
        }
        trie = { ch, first, next, word, nodes };
        stats.trieNodes = nodes;
        stats.trieMs = performance.now() - t0;
        stats.trieBytes = nodes * (2 + 4 + 4 + 4);
    }

    // Weighted edit distance from what was typed to every dictionary word, walking the trie and
    // dropping any branch that's already over maxCost. Costs match edits1(): doubled letters,
    // swapped neighbours, and keys next to each other on the keyboard are cheap.
    const MAX_ONE_EDIT = 1.2;      // the most a single edit costs
    const MAX_FUZZY_COST = 2.4;    // two full edits (or three cheap ones)
    function fuzzySearch(typed, maxCost) {
        if (!words.size) return [];
        if (!trie) buildTrie();
        const t0 = performance.now();
        const { ch, first, next, word } = trie;
        const a = typed, n = a.length;
        // Deleting a typed letter is cheap when it's a doubled letter ("tthe").
        const delCost = new Float64Array(n + 1);
        for (let i = 1; i <= n; i++) delCost[i] = (a[i - 1] === a[i - 2] || a[i - 1] === a[i]) ? 0.7 : 1.1;
        const cols = [new Float64Array(n + 1)];       // cols[d][i]: cost of typed[0..i] vs the path to depth d
        for (let i = 1; i <= n; i++) cols[0][i] = cols[0][i - 1] + delCost[i];
        const chars = [];                             // the path's letters
        const found = [];
        let visited = 0;

        const walk = (node, d) => {
            visited++;
            const c = String.fromCharCode(ch[node]);
            chars[d - 1] = c;
            const prev = cols[d - 1], prev2 = cols[d - 2];
            const col = cols[d] ||= new Float64Array(n + 1);
            // Missing letter at the very start (typed "ight" for "light").
            col[0] = prev[0] + (c === a[0] ? 0.8 : 1.1);
            let min = col[0];
            for (let i = 1; i <= n; i++) {
                const t = a[i - 1];
                let v = prev[i - 1] + (t === c ? 0 : neighbours[t]?.has(c) ? 0.9 : 1.2);   // same / replaced
                const del = col[i - 1] + delCost[i];                                        // extra typed letter
                if (del < v) v = del;
                const ins = prev[i] + ((c === a[i - 1] || c === a[i]) ? 0.8 : 1.1);         // missing letter
                if (ins < v) v = ins;
                if (i > 1 && d > 1 && t === chars[d - 2] && a[i - 2] === c) {                // swapped pair
                    const tr = prev2[i - 2] + 0.8;
                    if (tr < v) v = tr;
                }
                col[i] = v;
                if (v < min) min = v;
            }
            if (word[node] >= 0 && col[n] <= maxCost) found.push([sorted[word[node]], col[n]]);
            if (min > maxCost) return;   // nothing below here can get back under the limit
            for (let k = first[node]; k >= 0; k = next[k]) walk(k, d + 1);
        };
        for (let k = first[0]; k >= 0; k = next[k]) walk(k, 1);
        stats.lastFuzzy = { word: typed, visited, found: found.length, ms: performance.now() - t0 };
        return found;
    }

    // { count, words }: count is how many dictionary words start with prefix (the prefix itself
    // included if it is a word). words lists them, shortest first, only when count <= max.
    function complete(prefix, max = 3) {
        if (!words.size) return { count: 0, words: [] };
        if (!sorted) buildSorted();
        const p = prefix.replace(/’/g, "'").toLowerCase();
        const from = lowerBound(p), to = lowerBound(p + '\uffff');
        const count = to - from;
        if (!count || count > max) return { count, words: [] };
        const list = sorted.slice(from, to).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
        return { count, words: list.map(w => display.get(w)) };
    }

    window.Spell = {
        load,
        check,
        suggest,
        complete,
        get ready() { return words.size > 0; },
        get size() { return words.size; },
        // Everything the settings panel shows about the dictionary.
        stats() {
            if (words.size && !sorted) buildSorted();
            return { ...stats, forms: words.size, hidden: noSuggest.size, completable: sorted ? sorted.length : 0 };
        },
    };
})();
