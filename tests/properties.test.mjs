import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const require = createRequire(import.meta.url);
const SantaCore = require(path.join(ROOT, 'app.js'));
const { loadSitemapUrls } = require(path.join(ROOT, 'scripts', 'indexnow.js'));

// --- Zero-Dependency Deterministic PRNG (Mulberry32) + Counterexample Shrinker ---
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function forall(label, seed, trials, gen, shrink, predicate) {
  const rng = mulberry32(seed);
  for (let i = 0; i < trials; i++) {
    const sample = gen(rng);
    let err = null;
    try {
      if (predicate(sample) === false) err = new Error('Property returned false');
    } catch (e) {
      err = e;
    }
    if (err) {
      // Greedy counterexample shrinking
      let best = sample, bestErr = err;
      if (typeof shrink === 'function') {
        let improved = true, steps = 0;
        while (improved && steps < 80) {
          improved = false; steps++;
          for (const cand of shrink(best)) {
            try {
              if (predicate(cand) === false) { best = cand; bestErr = new Error('Property returned false'); improved = true; break; }
            } catch (e) {
              best = cand; bestErr = e; improved = true; break;
            }
          }
        }
      }
      throw new Error(`[PBT FAIL] ${label} (trial=${i}, seed=${seed})\nMinimal counterexample: ${JSON.stringify(best)}\nCause: ${bestErr.message}`);
    }
  }
}

// Exact brute-force permanent/existence oracle for small n <= 7
function exactHasDerangement(n, forbMat) {
  const used = new Uint8Array(n);
  function dfs(u) {
    if (u === n) return true;
    for (let v = 0; v < n; v++) {
      if (!used[v] && !forbMat[u * n + v]) {
        used[v] = 1;
        if (dfs(u + 1)) return true;
        used[v] = 0;
      }
    }
    return false;
  }
  return dfs(0);
}

// Shrinker for { names, edges } graph instances
function shrinkGraph({ names, edges }) {
  const cands = [];
  if (edges.length > 0) {
    cands.push({ names, edges: edges.slice(0, edges.length >> 1) });
    for (let i = 0; i < Math.min(edges.length, 8); i++) {
      cands.push({ names, edges: edges.filter((_, idx) => idx !== i) });
    }
  }
  if (names.length > 2) {
    const sub = names.slice(0, -1);
    const keep = new Set(sub.map(x => x.toLowerCase()));
    cands.push({ names: sub, edges: edges.filter(([a, b]) => keep.has(a) && keep.has(b)) });
  }
  return cands;
}

const UNICODE_POOL = [
  'Alex', 'Maya', 'Jordan', 'Sofía', 'João', '张伟', '李娜', 'さくら', '🎅Santa', 'O\'Brien',
  '<script>alert(1)</script>', 'A->B', 'B->C', 'A & B "quoted"', '  spaced  ', '100% + / = ? # &'
];

function randUnicodeString(rng, maxLen = 28) {
  if (rng() < 0.35) return UNICODE_POOL[randInt(rng, 0, UNICODE_POOL.length - 1)];
  const alphabet = 'abcXYZ0123 -_<>\"\'&/+=?%#éñç中文🎅🎄';
  const chars = Array.from(alphabet);
  const len = randInt(rng, 1, maxLen);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[randInt(rng, 0, chars.length - 1)];
  return out;
}

// =========================================================================
// 1. Secret Santa Bijection, Soundness, Completeness & Bug Regression Tests
// =========================================================================

test('PBT: Secret Santa derange is sound AND Hall-complete vs exact oracle (n=2..7, 400 random graphs)', () => {
  forall(
    'derange soundness + Hall completeness',
    0xC0FFEE1,
    400,
    rng => {
      const n = randInt(rng, 2, 7);
      const names = Array.from({ length: n }, (_, i) => `P${i}`);
      const pForb = rng() * 0.85;
      const edges = [];
      for (let u = 0; u < n; u++) {
        for (let v = 0; v < n; v++) {
          if (u !== v && rng() < pForb) edges.push([`p${u}`, `p${v}`]);
        }
      }
      return { names, edges, seed: randInt(rng, 1, 1e9) };
    },
    g => shrinkGraph(g).map(s => ({ ...s, seed: g.seed })),
    ({ names, edges, seed }) => {
      const n = names.length;
      const forb = new Uint8Array(n * n);
      for (let i = 0; i < n; i++) forb[i * n + i] = 1;
      for (const [a, b] of edges) {
        const u = Number(a.slice(1)), v = Number(b.slice(1));
        forb[u * n + v] = 1;
      }
      const expectedSolvable = exactHasDerangement(n, forb);
      const res = SantaCore.derange(names, edges, mulberry32(seed));
      assert.equal(res !== null, expectedSolvable, `Hall mismatch: expected=${expectedSolvable}, got=${res !== null}`);
      if (res) {
        assert.equal(res.length, n);
        const givers = new Set(), receivers = new Set();
        for (const p of res) {
          givers.add(p.giver);
          receivers.add(p.receiver);
          const u = Number(p.giver.slice(1)), v = Number(p.receiver.slice(1));
          assert.notEqual(u, v, 'self-gift violation');
          assert.equal(forb[u * n + v], 0, `forbidden edge used: ${p.giver} -> ${p.receiver}`);
        }
        assert.equal(givers.size, n);
        assert.equal(receivers.size, n);
      }
      return true;
    }
  );
});

test('PBT: Larger constrained draws (n=8..30, 2-family & 3-family cliques) always succeed 100% and satisfy bijection', () => {
  forall(
    'large family clique draws',
    0xC0FFEE2,
    120,
    rng => {
      const groups = randInt(rng, 2, 3);
      const size = randInt(rng, 4, 10);
      return { groups, size, seed: randInt(rng, 1, 1e9) };
    },
    null,
    ({ groups, size, seed }) => {
      const names = [];
      const lines = [];
      for (let g = 0; g < groups; g++) {
        const fam = Array.from({ length: size }, (_, i) => `G${g}_M${i}`);
        names.push(...fam);
        lines.push(fam.join(', '));
      }
      const excl = SantaCore.parseExclusions(lines.join('\n'));
      const res = SantaCore.derange(names, excl, mulberry32(seed));
      assert.ok(res !== null, `expected valid draw for ${groups}x${size}`);
      assert.equal(res.length, groups * size);
      const recv = new Set();
      for (const p of res) {
        assert.notEqual(p.giver.split('_')[0], p.receiver.split('_')[0], 'same-family draw violated!');
        recv.add(p.receiver);
      }
      assert.equal(recv.size, groups * size);
      return true;
    }
  );
});

test('Bug CE1: Case-variant duplicate names never allow self-gifting', () => {
  assert.deepEqual(SantaCore.parseParticipants('Alex\nalex\n  ALEX \nMaya\n\r\nSam'), ['Alex', 'Maya', 'Sam']);
  // Even if someone calls derange directly with case duplicates:
  assert.equal(SantaCore.derange(['Alex', 'alex', 'Maya'], [], mulberry32(42)), null);
  const res4 = SantaCore.derange(['Alex', 'alex', 'Maya', 'Sam'], [], mulberry32(42));
  assert.ok(res4 !== null);
  for (const p of res4) assert.notEqual(p.giver.toLowerCase(), p.receiver.toLowerCase());
  // Edge cases: n=0, n=1, invalid input
  assert.deepEqual(SantaCore.derange([], []), []);
  assert.equal(SantaCore.derange(['Solo'], []), null);
  assert.equal(SantaCore.derange(null, []), null);
});

test('Bug CE3a & CE3b: Multi-name exclusion cliques & delimiter-collision immunity', () => {
  // CE3a: 3+ names on one line forbid ALL k*(k-1) ordered pairs
  const pairs = SantaCore.parseExclusions('Alex, Maya, Sam\nBob != Carol ≠ Dave <> Eve');
  const set = new Set(pairs.map(([a, b]) => `${a}\u0000${b}`));
  for (const [a, b] of [['alex', 'maya'], ['alex', 'sam'], ['maya', 'sam'], ['bob', 'eve'], ['carol', 'dave']]) {
    assert.ok(set.has(`${a}\u0000${b}`), `missing ${a}->${b}`);
    assert.ok(set.has(`${b}\u0000${a}`), `missing ${b}->${a}`);
  }
  // CE3b: Names literally containing "->" must NOT collide across pairs
  // In baseline, "A != B->C" wrote key "a->b->c", falsely blocking A->B -> C (A->B's ONLY valid receiver!)
  const names = ['A', 'B->C', 'A->B', 'C', 'D', 'E'];
  const excl = SantaCore.parseExclusions('A != B->C\nA->B != A\nA->B != B->C\nA->B != D\nA->B != E');
  const res = SantaCore.derange(names, excl, mulberry32(7));
  assert.ok(res !== null, 'Delimiter collision falsely made solvable graph unsatisfiable!');
  const map = new Map(res.map(p => [p.giver, p.receiver]));
  assert.equal(map.get('A->B'), 'C');
  assert.notEqual(map.get('A'), 'B->C');
});

test('PBT: parseParticipants idempotence & line-ending invariance', () => {
  forall(
    'parseParticipants idempotence',
    0xC0FFEE3,
    200,
    rng => {
      const k = randInt(rng, 0, 15);
      const lines = [];
      for (let i = 0; i < k; i++) lines.push(rng() < 0.2 ? '   ' : randUnicodeString(rng, 16));
      return lines;
    },
    lines => (lines.length > 1 ? [lines.slice(0, -1)] : []),
    lines => {
      const lf = SantaCore.parseParticipants(lines.join('\n'));
      const crlf = SantaCore.parseParticipants(lines.join('\r\n'));
      const cr = SantaCore.parseParticipants(lines.join('\r'));
      assert.deepEqual(lf, crlf);
      assert.deepEqual(lf, cr);
      // Idempotence
      assert.deepEqual(SantaCore.parseParticipants(lf.join('\n')), lf);
      // Case-insensitive uniqueness
      const keys = new Set(lf.map(x => x.toLowerCase()));
      assert.equal(keys.size, lf.length);
      return true;
    }
  );
});

// =========================================================================
// 2. Countdown, Sleeps, Leap Years, Cache Coherence & Invalid Date Safety
// =========================================================================

test('PBT: Countdown decomposition conservation, bounds, monotonicity & cache coherence', () => {
  forall(
    'countdown conservation & cache coherence',
    0xC0FFEE4,
    500,
    rng => {
      const year = randInt(rng, 1970, 2150);
      const month = randInt(rng, 0, 11);
      const day = randInt(rng, 1, 28);
      const h = randInt(rng, 0, 23), m = randInt(rng, 0, 59), s = randInt(rng, 0, 59), ms = randInt(rng, 0, 999);
      return { year, month, day, h, m, s, ms };
    },
    null,
    ({ year, month, day, h, m, s, ms }) => {
      const dt = new Date(year, month, day, h, m, s, ms);
      const r1 = SantaCore.computeCountdown(dt);
      const r2 = SantaCore.computeCountdown(dt.getTime()); // cache hit path
      assert.deepEqual(r1, r2);
      assert.ok(r1 !== null);
      const target = SantaCore.getTargetChristmas(dt);
      if (month === 11 && day === 25) {
        assert.equal(r1.isChristmasDay, true);
        assert.equal(r1.days, 0); assert.equal(r1.hrs, 0); assert.equal(r1.mins, 0); assert.equal(r1.secs, 0);
        assert.equal(r1.sleeps, 0); assert.equal(r1.pct, 100);
      } else {
        assert.equal(r1.isChristmasDay, false);
        const diffSec = Math.floor((target.getTime() - dt.getTime()) / 1000);
        assert.equal(r1.days * 86400 + r1.hrs * 3600 + r1.mins * 60 + r1.secs, diffSec);
        assert.ok(r1.days >= 0 && r1.days <= 365);
        assert.ok(r1.hrs >= 0 && r1.hrs <= 23);
        assert.ok(r1.mins >= 0 && r1.mins <= 59);
        assert.ok(r1.secs >= 0 && r1.secs <= 59);
        assert.ok(r1.sleeps >= 1 && r1.sleeps <= 365);
        assert.ok(r1.pct >= 1 && r1.pct <= 99.9);
      }
      return true;
    }
  );
});

test('Bug CE4 & Calendar Edges: Leap years (2000/2024/2028/2100), Dec 24-26 transitions & invalid Dates', () => {
  // Invalid Date / NaN / Infinity / max-Date overflow safety
  for (const bad of [new Date(NaN), NaN, Infinity, -Infinity, undefined, 'not-a-date', 8.64e15, -8.64e15]) {
    assert.equal(SantaCore.getTargetChristmas(bad), null);
    assert.equal(SantaCore.computeCountdown(bad), null);
  }
  // Exact Dec 24 -> Dec 25 -> Dec 26 transitions (non-leap 2027 vs leap 2028)
  const dec24 = SantaCore.computeCountdown(new Date(2026, 11, 24, 23, 59, 59, 500));
  assert.equal(dec24.isChristmasDay, false);
  assert.equal(dec24.sleeps, 1);

  const dec25Start = SantaCore.computeCountdown(new Date(2026, 11, 25, 0, 0, 0, 0));
  const dec25End = SantaCore.computeCountdown(new Date(2026, 11, 25, 23, 59, 59, 999));
  assert.equal(dec25Start.isChristmasDay, true);
  assert.equal(dec25End.isChristmasDay, true);

  // Dec 26, 2026 -> Dec 25, 2027 (non-leap): 364 sleeps
  assert.equal(SantaCore.computeCountdown(new Date(2026, 11, 26, 0, 0, 0)).sleeps, 364);
  // Dec 26, 2027 -> Dec 25, 2028 (leap year 2028!): 365 sleeps
  assert.equal(SantaCore.computeCountdown(new Date(2027, 11, 26, 0, 0, 0)).sleeps, 365);
  // Dec 26, 2099 -> Dec 25, 2100 (century non-leap!): 364 sleeps
  assert.equal(SantaCore.computeCountdown(new Date(2099, 11, 26, 0, 0, 0)).sleeps, 364);
  // Dec 26, 1999 -> Dec 25, 2000 (400-year leap!): 365 sleeps
  assert.equal(SantaCore.computeCountdown(new Date(1999, 11, 26, 0, 0, 0)).sleeps, 365);
});

// =========================================================================
// 3. Reveal Link Codec Bijectivity, Legacy Compatibility & Adversarial Rejection
// =========================================================================

test('PBT: Reveal link encode/decode round-trip bijectivity across arbitrary Unicode + URL safety', () => {
  forall(
    'reveal codec round-trip',
    0xC0FFEE5,
    400,
    rng => {
      const g = randUnicodeString(rng, 40);
      let r = randUnicodeString(rng, 40);
      if (g.trim().toLowerCase() === r.trim().toLowerCase()) r += '_2';
      const b = rng() < 0.2 ? '' : randUnicodeString(rng, 20);
      return { g, r, b };
    },
    null,
    ({ g, r, b }) => {
      const tg = g.trim(), tr = r.trim(), tb = b.trim() || '$25';
      if (!tg || !tr || tg.toLowerCase() === tr.toLowerCase()) return true;
      const code = SantaCore.encodeReveal(g, r, b);
      assert.ok(typeof code === 'string' && /^[A-Za-z0-9_-]+$/.test(code), `non-URL-safe token: ${code}`);
      const dec = SantaCore.decodeReveal(code);
      assert.deepEqual(dec, { g: tg, r: tr, b: tb });
      return true;
    }
  );
});

test('Bug CE5 & CE6: Legacy Base64 compatibility, lone surrogates & adversarial payload rejection', () => {
  // Legacy encoder compatibility (including +, /, = and space-mangled +)
  const legacyPayload = JSON.stringify({ g: 'Sofía & 张伟', r: 'João 🎅', b: '€30 + tax/tip' });
  const legacyB64 = Buffer.from(legacyPayload, 'utf8').toString('base64');
  assert.deepEqual(SantaCore.decodeReveal(legacyB64), { g: 'Sofía & 张伟', r: 'João 🎅', b: '€30 + tax/tip' });
  assert.deepEqual(SantaCore.decodeReveal(legacyB64.replace(/\+/g, ' ').replace(/=+$/, '')), { g: 'Sofía & 张伟', r: 'João 🎅', b: '€30 + tax/tip' });

  // Lone UTF-16 surrogate must not throw
  const surrCode = SantaCore.encodeReveal('A\uD800', 'Bob', '$25');
  assert.ok(surrCode !== null);
  assert.deepEqual(SantaCore.decodeReveal(surrCode), { g: 'A\uD800', r: 'Bob', b: '$25' });

  // Self-gift & oversized encode rejected consistently with decodeReveal
  assert.equal(SantaCore.encodeReveal('Alex', '  alex ', '$25'), null);
  assert.equal(SantaCore.encodeReveal('   ', 'Bob', '$25'), null);
  assert.equal(SantaCore.encodeReveal('Alex', 'Bob', 'X'.repeat(5000)), null);

  // Adversarial payloads MUST return null and never throw or pollute prototype
  const b64 = s => Buffer.from(s, 'utf8').toString('base64');
  const badCodes = [
    '', null, undefined, 123, '!!!not-base64!!!', 'abcde',
    Buffer.from([0xFF, 0xFE, 0xFD]).toString('base64'), // invalid UTF-8
    b64('not json'),
    b64('null'),
    b64('["Alex","Maya"]'),
    b64('{"g":["evil"],"r":{"x":1}}'),
    b64('{"g":123,"r":true}'),
    b64('{"g":"   ","r":"Maya"}'),
    b64('{"g":"Alex","r":"alex"}'),
    'A'.repeat(4097)
  ];
  for (const bad of badCodes) {
    assert.equal(SantaCore.decodeReveal(bad), null, `should reject: ${String(bad).slice(0, 40)}`);
  }
  // Prototype pollution check
  const protoCode = b64('{"__proto__":{"polluted":true},"g":"Alex","r":"Maya","b":"$25"}');
  const cleanRes = SantaCore.decodeReveal(protoCode);
  assert.deepEqual(cleanRes, { g: 'Alex', r: 'Maya', b: '$25' });
  assert.equal(({}).polluted, undefined);
});

// =========================================================================
// 4. HTML Escaping Completeness & Snowfall Viewport Clamping
// =========================================================================

test('PBT: escapeHtml removes all raw HTML metacharacters and round-trips losslessly', () => {
  const unescapeHtml = s => s.replace(/&#39;|&quot;|&gt;|&lt;|&amp;/g, m => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'"
  }[m]));
  forall(
    'escapeHtml safety + bijection',
    0xC0FFEE6,
    400,
    rng => randUnicodeString(rng, 80),
    s => (s.length > 1 ? [s.slice(0, s.length >> 1), s.slice(1)] : []),
    s => {
      const esc = SantaCore.escapeHtml(s);
      assert.equal(/[<>"']/.test(esc), false, `raw HTML char leaked: ${esc}`);
      assert.equal(/&(?!(?:amp|lt|gt|quot|#39);)/.test(esc), false, `unescaped & leaked: ${esc}`);
      assert.equal(unescapeHtml(esc), s);
      return true;
    }
  );
});

test('PBT: Snowfall physics preserves finite bounds across arbitrary viewports & sudden resizes', () => {
  forall(
    'snowfall clamping & finiteness',
    0xC0FFEE7,
    200,
    rng => ({
      count: randInt(rng, 1, 80),
      w1: randInt(rng, 100, 2560),
      h1: randInt(rng, 100, 1440),
      w2: randInt(rng, 1, 2560),
      h2: randInt(rng, 1, 1440),
      steps: randInt(rng, 1, 60),
      seed: randInt(rng, 1, 1e9)
    }),
    null,
    ({ count, w1, h1, w2, h2, steps, seed }) => {
      const rng = mulberry32(seed);
      const buf = SantaCore.createSnow(count, w1, h1, rng);
      assert.equal(buf.length, count * 5);
      for (let t = 0; t < steps; t++) {
        const W = t < (steps >> 1) ? w1 : w2;
        const H = t < (steps >> 1) ? h1 : h2;
        SantaCore.stepSnow(buf, W, H, rng);
        for (let i = 0; i < buf.length; i += 5) {
          assert.ok(Number.isFinite(buf[i]) && buf[i] >= 0 && buf[i] <= W, `x out of bounds: ${buf[i]} not in [0,${W}]`);
          assert.ok(Number.isFinite(buf[i + 1]) && buf[i + 1] >= -5 && buf[i + 1] <= H, `y out of bounds: ${buf[i + 1]}`);
        }
      }
      // Zero/negative/NaN dimensions must never corrupt state
      SantaCore.stepSnow(buf, 0, 0, rng);
      SantaCore.stepSnow(buf, -10, NaN, rng);
      for (let i = 0; i < buf.length; i++) assert.ok(Number.isFinite(buf[i]));
      return true;
    }
  );
});

// =========================================================================
// 5. Simulated Browser DOM Integration & Resource-Leak Verification
// =========================================================================

test('DOM integration: dirty-flag countdown, snow RAF pause, reused AudioContext, reveal XSS, Secret Santa draw & GA4', () => {
  const listeners = { window: {}, document: {} };
  let rafCallbacks = [], nextRafId = 1, canceledRafs = 0, intervalFn = null;
  let audioCtxCount = 0, fillCalls = 0, clearCalls = 0, copiedText = '';
  const gaEvents = [];

  class FakeEl {
    constructor(tag = 'div', id = '') {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.className = '';
      this.style = { cssText: '', width: '', display: '' };
      this.children = [];
      this._text = '';
      this.textWrites = 0;
      this.innerHTML = '';
      this.value = '';
      this.attrs = {};
      this.ev = {};
    }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); this.textWrites++; }
    addEventListener(t, fn) { (this.ev[t] = this.ev[t] || []).push(fn); }
    click() { (this.ev.click || []).forEach(fn => fn({ target: this })); }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    hasAttribute(k) { return k in this.attrs; }
    getAttribute(k) { return this.attrs[k] || null; }
    closest(sel) {
      if (sel.includes('a[href]') && this.tagName === 'A') return this;
      if (sel.includes('button') && this.tagName === 'BUTTON') return this;
      return null;
    }
    getContext() {
      return {
        fillStyle: '',
        clearRect() { clearCalls++; },
        beginPath() {},
        moveTo() {},
        arc() {},
        fill() { fillCalls++; }
      };
    }
  }

  const byId = {};
  for (const [id, tag] of [
    ['cdDays', 'div'], ['cdHrs', 'div'], ['cdMin', 'div'], ['cdSec', 'div'],
    ['sleepsText', 'div'], ['radarFill', 'div'], ['radarText', 'div'],
    ['snowCanvas', 'canvas'], ['btnSnow', 'button'], ['btnChime', 'button'],
    ['revealSlot', 'div'], ['btnDrawSanta', 'button'], ['ssNames', 'textarea'],
    ['ssExclusions', 'textarea'], ['ssBudget', 'input'], ['ssOutput', 'div'],
    ['btnUnwrap', 'button'], ['unwrapBox', 'div']
  ]) byId[id] = new FakeEl(tag, id);

  byId.ssNames.value = 'Alex\nalex\nMaya\nSam\nTaylor';
  byId.ssExclusions.value = 'Alex != Maya';
  byId.ssBudget.value = '$30';

  const revToken = SantaCore.encodeReveal('<b>Alex</b>', 'Maya', '$30');
  const doc = {
    hidden: false,
    getElementById: id => byId[id] || null,
    createElement: tag => new FakeEl(tag),
    createDocumentFragment: () => new FakeEl('#frag'),
    addEventListener: (t, fn) => { (listeners.document[t] = listeners.document[t] || []).push(fn); }
  };
  const win = {
    innerWidth: 1280, innerHeight: 720,
    location: { origin: 'https://acfun233333-boop.github.io', pathname: '/christmas-countdown-santa/', search: `?reveal=${revToken}` },
    addEventListener: (t, fn) => { (listeners.window[t] = listeners.window[t] || []).push(fn); },
    gtag: (cmd, name, params) => gaEvents.push({ cmd, name, params }),
    AudioContext: class {
      constructor() { audioCtxCount++; this.state = 'running'; this.currentTime = 0; this.destination = {}; }
      resume() {}
      createOscillator() { return { type: '', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    }
  };

  const sandbox = {
    window: win, document: doc, location: win.location,
    navigator: { clipboard: { writeText: txt => { copiedText = txt; return Promise.resolve(); } } },
    TextEncoder, TextDecoder, URLSearchParams, btoa, atob,
    requestAnimationFrame: fn => { const id = nextRafId++; rafCallbacks.push({ id, fn }); return id; },
    cancelAnimationFrame: () => { canceledRafs++; rafCallbacks = []; },
    setInterval: fn => { intervalFn = fn; return 1; },
    setTimeout: fn => { fn(); return 1; },
    Math, Date, Number, String, Array, Object, Map, Set, Uint8Array, Int32Array, Float32Array, JSON, RegExp
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox);

  // 1. Countdown populated and dirty-flag skips unchanged text writes
  assert.ok(byId.cdDays.textContent.length >= 2);
  const daysWritesBefore = byId.cdDays.textWrites;
  intervalFn(); // immediate second tick within same day -> cdDays must NOT be rewritten!
  assert.equal(byId.cdDays.textWrites, daysWritesBefore, 'dirty flag failed on cdDays');

  // 2. Snow renders 1 batched fill per frame, and Snow OFF cancels RAF & clears once
  assert.equal(rafCallbacks.length, 1);
  rafCallbacks.shift().fn();
  assert.equal(fillCalls, 1, 'expected 1 batched fill() call for 60 flakes');
  byId.btnSnow.click();
  assert.equal(byId.btnSnow.textContent, '❄️ Snow: OFF');
  assert.equal(canceledRafs, 1, 'expected cancelAnimationFrame when Snow toggled OFF');
  assert.equal(rafCallbacks.length, 0);

  // 3. Chime reuses ONE AudioContext across 10 clicks (no 6-context browser limit leak!)
  for (let i = 0; i < 10; i++) byId.btnChime.click();
  assert.equal(audioCtxCount, 1, 'AudioContext leaked across multiple clicks');

  // 4. Reveal slot escaped XSS safely
  assert.ok(byId.revealSlot.innerHTML.includes('&lt;b&gt;Alex&lt;/b&gt;'));
  assert.equal(byId.revealSlot.innerHTML.includes('<b>Alex</b>'), false);

  // 5. Secret Santa draw deduplicates case-insensitively (5 lines -> 4 unique people!) and renders 4 rows
  byId.btnDrawSanta.click();
  const frag = byId.ssOutput.children[0];
  const list = frag.children[1];
  assert.equal(list.children.length, 4, 'expected 4 unique participants after deduplicating Alex/alex');
  // Click first copy button
  list.children[0].children[1].click();
  assert.ok(copiedText.includes('?reveal='));

  // 6. GA4 cross-site link & share button tracking works
  const crossLink = new FakeEl('a');
  crossLink.attrs = { href: 'https://acfun233333-boop.github.io/snowman-smash/', 'data-matrix-link': '1' };
  crossLink.textContent = 'Snowman Smash';
  listeners.document.click.forEach(fn => fn({ target: crossLink }));
  assert.ok(gaEvents.some(e => e.name === 'matrix_cross_click' && e.params.target_site === 'snowman-smash'));
});

// =========================================================================
// 6. SEO, i18n, Adsterra, Sitemap & Relative-Path Site Integrity Checks
// =========================================================================

test('SEO & Site Integrity: all HTML pages, H1, ads, relative paths, zero inline matrix bloat & IndexNow sitemap sync', () => {
  const contentPages = [
    'index.html', 'es/index.html', 'pt/index.html', 'zh/index.html',
    'christmas-trivia-questions-2026.html',
    'how-many-sleeps-until-christmas.html',
    'secret-santa-generator-no-email.html'
  ];
  const allHtml = [...contentPages, 'about.html', 'privacy.html'];

  for (const rel of allHtml) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing required HTML file: ${rel}`);
    const html = fs.readFileSync(full, 'utf8');
    // Static non-empty H1 (never Loading...)
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    assert.ok(h1 && h1[1].trim().length > 5 && !/loading/i.test(h1[1]), `invalid H1 in ${rel}`);
    // Zero duplicated inline matrix style/script blocks
    assert.equal(html.includes('data-matrix-css="1"'), false, `duplicate inline matrix CSS left in ${rel}`);
    assert.equal(html.includes('data-matrix-ga="1"'), false, `duplicate inline matrix GA left in ${rel}`);
    // Every relative href/src resolves to a real file inside ROOT
    const dir = path.dirname(full);
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = m[1];
      if (/^(https?:|mailto:|#|javascript:)/i.test(target)) continue;
      const resolved = path.resolve(dir, target.split(/[?#]/)[0]);
      assert.ok(fs.existsSync(resolved), `broken relative path "${target}" in ${rel}`);
    }
  }

  for (const rel of contentPages) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(html.includes('G-F8TZXJ3XPX'), `missing GA4 tag in ${rel}`);
    assert.ok(html.includes('58e7ec0127e7b1b1457c7a83a70e2176'), `missing Adsterra 728 banner in ${rel}`);
    assert.ok(html.includes('1bdbbdad6a2acc6546c24332c0c0223d'), `missing Adsterra native ad in ${rel}`);
    assert.ok(/<script\s+src="(?:\.\.\/)?app\.js"(?:\s+defer)?><\/script>/.test(html), `missing app.js include in ${rel}`);
    assert.ok(/<link\s+rel="stylesheet"\s+href="(?:\.\.\/)?style\.css">/.test(html), `missing style.css include in ${rel}`);
  }

  // Required verification / SEO root files preserved
  for (const reqFile of ['robots.txt', 'sitemap.xml', 'llms.txt', '.nojekyll', 'google3d7322812dec8cd5.html', 'f4c8a9e2b7d14036958e2a1c6f3b0d94.txt']) {
    assert.ok(fs.existsSync(path.join(ROOT, reqFile)), `missing required SEO file: ${reqFile}`);
  }

  // IndexNow reads exact 9 URLs from sitemap.xml
  const urls = loadSitemapUrls();
  assert.equal(urls.length, 9);
  assert.ok(urls.includes('https://acfun233333-boop.github.io/christmas-countdown-santa/'));
  assert.ok(urls.includes('https://acfun233333-boop.github.io/christmas-countdown-santa/zh/'));
});
