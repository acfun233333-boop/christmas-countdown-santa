(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const ENC = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const DEC = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: true }) : null;
  const CHIME = [
    [659.25, 0], [659.25, 0.18], [659.25, 0.36], [659.25, 0.62], [659.25, 0.80], [659.25, 0.98],
    [659.25, 1.24], [783.99, 1.42], [523.25, 1.60], [587.33, 1.78], [659.25, 1.96]
  ];
  const clean = v => String(v == null ? '' : v).trim();
  const toMs = v => (v instanceof Date ? v.getTime() : Number(v));

  // --- 1. Exact Countdown & DST-Invariant Sleeps (day-cached O(1)) ---
  let dayCache = { s: 1, e: 0 };

  function getDayInfo(ms) {
    if (ms >= dayCache.s && ms < dayCache.e) return dayCache;
    const d = new Date(ms), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    const ty = (m === 11 && day >= 26) ? y + 1 : y;
    const tMs = new Date(ty, 11, 25).getTime(), pMs = new Date(ty - 1, 11, 25).getTime();
    const s = new Date(y, m, day).getTime(), e = new Date(y, m, day + 1).getTime();
    if (!Number.isFinite(tMs) || !Number.isFinite(pMs) || !Number.isFinite(s) || !Number.isFinite(e)) return null;
    return (dayCache = {
      s, e, ty, tMs, pMs, span: tMs - pMs,
      sleeps: (Date.UTC(ty, 11, 25) - Date.UTC(y, m, day)) / 86400000,
      isXmas: m === 11 && day === 25
    });
  }

  const getTargetChristmas = now => {
    const ms = toMs(now), info = Number.isFinite(ms) ? getDayInfo(ms) : null;
    return info ? new Date(info.tMs) : null;
  };

  function computeCountdown(now) {
    const ms = toMs(now);
    const info = Number.isFinite(ms) ? getDayInfo(ms) : null;
    if (!info) return null;
    if (info.isXmas || info.tMs - ms <= 0) {
      return { isChristmasDay: true, targetYear: info.ty, days: 0, hrs: 0, mins: 0, secs: 0, sleeps: 0, pct: 100, status: 'Delivering gifts worldwide right now!' };
    }
    const sec = ((info.tMs - ms) / 1000) | 0, days = (sec / 86400) | 0, rem = sec - days * 86400;
    const hrs = (rem / 3600) | 0, remM = rem - hrs * 3600, mins = (remM / 60) | 0;
    const rawPct = ((ms - info.pMs) / info.span) * 100;
    const pct = rawPct < 1 ? 1 : (rawPct > 99.9 ? 99.9 : rawPct);
    const status = days <= 1 ? 'Sleigh fueled & reindeer harnessed — takeoff imminent!'
      : days <= 7 ? 'Final Naughty/Nice list check & sleigh loading in progress'
      : days <= 30 ? 'Toy workshop running double shifts for December rush'
      : 'Elves wrapping final gifts at the North Pole Workshop';
    return { isChristmasDay: false, targetYear: info.ty, days, hrs, mins, secs: remM - mins * 60, sleeps: info.sleeps, pct, status };
  }

  // --- 2. HTML Sanitizer (single-pass charCode) & UTF-8 Base64URL Reveal Codec ---
  function escapeHtml(s) {
    const str = String(s);
    let out = '', last = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      const rep = c === 38 ? '&amp;' : c === 60 ? '&lt;' : c === 62 ? '&gt;' : c === 34 ? '&quot;' : c === 39 ? '&#39;' : '';
      if (!rep) continue;
      if (last !== i) out += str.slice(last, i);
      out += rep; last = i + 1;
    }
    return last === 0 ? str : out + str.slice(last);
  }

  function encodeReveal(giver, receiver, budget) {
    const g = clean(giver), r = clean(receiver), b = clean(budget) || '$25';
    if (!g || !r || g.toLowerCase() === r.toLowerCase()) return null;
    let bin = '';
    for (const byte of ENC.encode(JSON.stringify({ g, r, b }))) bin += String.fromCharCode(byte);
    const tok = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return tok.length <= 4096 ? tok : null;
  }

  function decodeReveal(code) {
    if (typeof code !== 'string' || !code || code.length > 4096) return null;
    try {
      let b64 = code.trim().replace(/[ -]/g, '+').replace(/_/g, '/');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 === 1) return null;
      b64 += '='.repeat((4 - (b64.length % 4)) % 4);
      const info = JSON.parse(DEC.decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))));
      if (!info || typeof info !== 'object' || Array.isArray(info) || typeof info.g !== 'string' || typeof info.r !== 'string') return null;
      const g = info.g.trim(), r = info.r.trim();
      if (!g || !r || g.toLowerCase() === r.toLowerCase()) return null;
      return { g, r, b: (typeof info.b === 'string' && info.b.trim()) || '$25' };
    } catch (e) { return null; }
  }

  // --- 3. Exact Secret Santa Derangement Solver (Zero-Alloc Scratch + Kuhn) ---
  let capN = 0, sForb, sPool, sDeg, sInDeg, sOff, sMatchL, sMatchR, sSeen, sStamp = 0;
  const sMap = new Map();

  function parseParticipants(raw) {
    const seen = new Set(), out = [];
    for (const line of clean(raw).split(/\r?\n|\r/)) {
      const name = line.trim(), key = name.toLowerCase();
      if (name && !seen.has(key)) { seen.add(key); out.push(name); }
    }
    return out;
  }

  function parseExclusions(raw) {
    const pairs = [];
    for (const line of clean(raw).split(/\r?\n|\r/)) {
      const parts = Array.from(new Set(line.split(/!=|<>|≠|,/).map(x => x.trim().toLowerCase()).filter(Boolean)));
      for (let i = 0; i < parts.length; i++) for (let j = 0; j < parts.length; j++) if (i !== j) pairs.push([parts[i], parts[j]]);
    }
    return pairs;
  }

  function derange(names, blocked, rng) {
    if (!Array.isArray(names)) return null;
    const n = names.length;
    if (n === 0) return [];
    if (n === 1) return null;
    const rand = typeof rng === 'function' ? rng : Math.random;
    if (n > capN) {
      capN = Math.max(32, n);
      sForb = new Uint8Array(capN * capN);
      sPool = new Int32Array(capN); sDeg = new Int32Array(capN); sInDeg = new Int32Array(capN);
      sOff = new Int32Array(capN); sMatchL = new Int32Array(capN); sMatchR = new Int32Array(capN); sSeen = new Int32Array(capN);
    }
    const forb = sForb, deg = sDeg, inDeg = sInDeg, pool = sPool;
    forb.fill(0, 0, n * n); deg.fill(n, 0, n); inDeg.fill(n, 0, n); sMap.clear();

    let hasDup = false;
    for (let i = 0; i < n; i++) {
      const raw = names[i], key = (typeof raw === 'string' ? raw.trim() : clean(raw)).toLowerCase(), prev = sMap.get(key);
      if (prev === undefined) { sMap.set(key, i); forb[i * n + i] = 1; deg[i]--; inDeg[i]--; }
      else {
        hasDup = true;
        const grp = typeof prev === 'number' ? [prev, i] : (prev.push(i), prev);
        sMap.set(key, grp);
        for (let k = 0; k < grp.length; k++) {
          const j = grp[k];
          if (!forb[i * n + j]) { forb[i * n + j] = 1; deg[i]--; inDeg[j]--; }
          if (!forb[j * n + i]) { forb[j * n + i] = 1; deg[j]--; inDeg[i]--; }
        }
      }
    }

    if (blocked) {
      const list = Array.isArray(blocked) ? blocked : Array.from(blocked);
      for (let bi = 0; bi < list.length; bi++) {
        const e = list[bi];
        let a, b;
        if (Array.isArray(e)) { if (e.length < 2) continue; a = e[0]; b = e[1]; }
        else if (typeof e === 'string') { const c = e.indexOf('->'); if (c === -1) continue; a = e.slice(0, c); b = e.slice(c + 2); }
        else continue;
        let us = sMap.get(a); if (us === undefined) us = sMap.get(clean(a).toLowerCase());
        let vs = sMap.get(b); if (vs === undefined) vs = sMap.get(clean(b).toLowerCase());
        if (us === undefined || vs === undefined) continue;
        if (!hasDup) { const idx = us * n + vs; if (!forb[idx]) { forb[idx] = 1; deg[us]--; inDeg[vs]--; } }
        else {
          const uArr = typeof us === 'number' ? [us] : us, vArr = typeof vs === 'number' ? [vs] : vs;
          for (let i = 0; i < uArr.length; i++) for (let j = 0; j < vArr.length; j++) {
            const idx = uArr[i] * n + vArr[j]; if (!forb[idx]) { forb[idx] = 1; deg[uArr[i]]--; inDeg[vArr[j]]--; }
          }
        }
      }
    }

    let minDeg = n;
    for (let i = 0; i < n; i++) {
      if (deg[i] === 0 || inDeg[i] === 0) return null;
      if (deg[i] < minDeg) minDeg = deg[i];
    }

    // Dense fast path: early-abort forward Fisher-Yates (exact uniform, O(n))
    if (minDeg * 4 >= n * 3) {
      for (let i = 0; i < n; i++) pool[i] = i;
      for (let trial = 0; trial < 16; trial++) {
        let ok = true;
        for (let i = 0; i < n; i++) {
          const j = i + Math.floor(rand() * (n - i)), v = pool[j];
          if (forb[i * n + v]) { ok = false; break; }
          pool[j] = pool[i]; pool[i] = v;
        }
        if (ok) {
          const out = new Array(n);
          for (let i = 0; i < n; i++) out[i] = { giver: names[i], receiver: names[pool[i]] };
          return out;
        }
      }
    }

    // Exact Hall-complete fallback: MRV Lookahead Kuhn on L1-resident forb + 2-opt mixing
    const order = new Array(n), off = sOff, matchL = sMatchL, matchR = sMatchR, seen = sSeen;
    for (let i = 0; i < n; i++) { order[i] = i; off[i] = Math.floor(rand() * n); matchL[i] = matchR[i] = -1; }
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
    order.sort((a, b) => deg[a] - deg[b]);

    const augment = u => {
      const base = u * n, st = off[u];
      for (let i = 0; i < n; i++) {
        let v = st + i; if (v >= n) v -= n;
        if (!forb[base + v] && matchR[v] === -1) { matchR[v] = u; matchL[u] = v; return true; }
      }
      for (let i = 0; i < n; i++) {
        let v = st + i; if (v >= n) v -= n;
        if (forb[base + v] || seen[v] === sStamp) continue;
        seen[v] = sStamp;
        if (augment(matchR[v])) { matchR[v] = u; matchL[u] = v; return true; }
      }
      return false;
    };
    for (let k = 0; k < n; k++) {
      if (++sStamp >= 0x7FFFFFF0) { seen.fill(0); sStamp = 1; }
      if (!augment(order[k])) return null;
    }
    for (let t = 0; t < n * 2; t++) {
      const i = Math.floor(rand() * n), j = Math.floor(rand() * n);
      if (i !== j && !forb[i * n + matchL[j]] && !forb[j * n + matchL[i]]) { const tmp = matchL[i]; matchL[i] = matchL[j]; matchL[j] = tmp; }
    }
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = { giver: names[i], receiver: names[matchL[i]] };
    return out;
  }

  // --- 4. Flat TypedArray Snowfall Physics (Zero-Alloc Stride-5 + Batched Render) ---
  function createSnow(count, width, height, rng) {
    const rand = typeof rng === 'function' ? rng : Math.random;
    const W = Math.max(0, Number(width) || 0), H = Math.max(0, Number(height) || 0);
    const buf = new Float32Array(Math.max(0, count | 0) * 5);
    for (let i = 0; i < buf.length; i += 5) {
      buf[i] = rand() * W; buf[i + 1] = rand() * H;
      buf[i + 2] = 1.2 + rand() * 2.8; buf[i + 3] = (rand() - 0.5) * 0.5; buf[i + 4] = 0.4 + rand() * 1.1;
    }
    return buf;
  }

  function stepSnow(buf, width, height, rng) {
    if (!(width > 0 && height > 0)) return buf;
    const rand = typeof rng === 'function' ? rng : Math.random;
    for (let i = 0; i < buf.length; i += 5) {
      let x = buf[i] + buf[i + 3], y = buf[i + 1] + buf[i + 4];
      if (y > height) { y = -5; x = rand() * width; } else if (y < -5) y = -5;
      buf[i] = x > width ? 0 : (x < 0 ? width : x); buf[i + 1] = y;
    }
    return buf;
  }

  function drawSnowFrame(ctx, buf, width, height, rng) {
    ctx.clearRect(0, 0, width, height);
    if (!(width > 0 && height > 0)) return;
    stepSnow(buf, width, height, rng);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    for (let i = 0; i < buf.length; i += 5) { ctx.moveTo(buf[i] + buf[i + 2], buf[i + 1]); ctx.arc(buf[i], buf[i + 1], buf[i + 2], 0, TAU); }
    ctx.fill();
  }

  const SantaCore = {
    getTargetChristmas, computeCountdown, escapeHtml,
    encodeReveal, decodeReveal, parseParticipants, parseExclusions, derange,
    createSnow, stepSnow, drawSnowFrame
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = SantaCore;
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  root.SantaCore = SantaCore;

  // --- 5. DOM Wiring (Dirty-Flag Clock, Batched Snow, Reused Audio, Safe UI) ---
  const $ = id => document.getElementById(id);
  const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
  const mk = (tag, cls, txt) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, txt != null ? { textContent: txt } : {});

  const elDays = $('cdDays');
  if (elDays) {
    const els = [elDays, $('cdHrs'), $('cdMin'), $('cdSec'), $('sleepsText'), $('radarFill'), $('radarText')];
    let lastW = '';
    const tick = () => {
      const s = computeCountdown(Date.now());
      if (!s) return;
      [s.days, s.hrs, s.mins, s.secs].forEach((v, i) => setText(els[i], String(v).padStart(2, '0')));
      const w = s.isChristmasDay ? '100%' : s.pct.toFixed(1) + '%';
      if (els[5] && lastW !== w) { els[5].style.width = w; lastW = w; }
      setText(els[4], s.isChristmasDay ? '🎄 IT IS CHRISTMAS DAY! MERRY CHRISTMAS!' : `🛏️ Only ${s.sleeps} ${s.sleeps === 1 ? 'Sleep' : 'Sleeps'} Until Christmas ${s.targetYear}!`);
      setText(els[6], s.isChristmasDay ? '🎅 Santa Status: ' + s.status : `🛷 Santa Prep Radar (${s.pct.toFixed(1)}%): ${s.status}`);
    };
    tick(); setInterval(tick, 1000);
  }

  const snowCanvas = $('snowCanvas');
  if (snowCanvas) {
    const ctx = snowCanvas.getContext('2d');
    let W = snowCanvas.width = window.innerWidth, H = snowCanvas.height = window.innerHeight, snowOn = true, rafId = 0;
    const snow = createSnow(60, W, H);
    const stopSnow = clear => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } if (clear) ctx.clearRect(0, 0, W, H); };
    const tickSnow = () => { rafId = 0; if (!snowOn || document.hidden) return; drawSnowFrame(ctx, snow, W, H); rafId = requestAnimationFrame(tickSnow); };
    const startSnow = () => { if (snowOn && !document.hidden && !rafId) rafId = requestAnimationFrame(tickSnow); };
    window.addEventListener('resize', () => { W = snowCanvas.width = window.innerWidth; H = snowCanvas.height = window.innerHeight; });
    document.addEventListener('visibilitychange', () => document.hidden ? stopSnow(false) : startSnow());
    startSnow();
    const btnSnow = $('btnSnow');
    if (btnSnow) btnSnow.addEventListener('click', () => { snowOn = !snowOn; btnSnow.textContent = snowOn ? '❄️ Snow: ON' : '❄️ Snow: OFF'; snowOn ? startSnow() : stopSnow(true); });
  }

  const btnChime = $('btnChime');
  if (btnChime) {
    let ac = null;
    btnChime.addEventListener('click', () => {
      try {
        ac = ac || new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state === 'suspended') ac.resume();
        const t0 = ac.currentTime;
        for (const [freq, dt] of CHIME) {
          const o = ac.createOscillator(), g = ac.createGain();
          o.type = 'triangle'; o.frequency.value = freq;
          g.gain.setValueAtTime(0.14, t0 + dt); g.gain.exponentialRampToValueAtTime(0.001, t0 + dt + 0.22);
          o.connect(g); g.connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.23);
        }
      } catch (e) {}
    });
  }

  const revealSlot = $('revealSlot'), revCode = new URLSearchParams(window.location.search).get('reveal');
  const revInfo = revCode && revealSlot ? decodeReveal(revCode) : null;
  if (revInfo) {
    revealSlot.innerHTML = `<div class="reveal-card"><div style="font-size:0.9rem;color:#fecaca;font-weight:700;">🎁 PRIVATE SECRET SANTA ENVELOPE FOR ${escapeHtml(revInfo.g)}</div><p style="margin:8px 0;">Make sure nobody else is peeking at your screen!</p><button type="button" class="btn-primary" id="btnUnwrap">🎄 Tap to Reveal Your Giftee</button><div id="unwrapBox" style="display:none;"><div class="reveal-target">🎅 ${escapeHtml(revInfo.r)}</div><div style="color:#d1fae5;font-weight:700;">Budget: ${escapeHtml(revInfo.b)}</div></div></div>`;
    $('btnUnwrap').addEventListener('click', () => { $('unwrapBox').style.display = 'block'; $('btnUnwrap').style.display = 'none'; });
  }

  const btnDraw = $('btnDrawSanta'), namesInput = $('ssNames'), outEl = $('ssOutput');
  if (btnDraw && namesInput && outEl) {
    const exclInput = $('ssExclusions'), budgetInput = $('ssBudget');
    btnDraw.addEventListener('click', () => {
      const names = parseParticipants(namesInput.value);
      const err = msg => { const p = mk('p', '', msg); p.style.cssText = 'color:#fca5a5;font-weight:700;'; outEl.replaceChildren(p); };
      if (names.length < 3) return err('Please enter at least 3 unique names (one per line).');
      const pairs = derange(names, parseExclusions(exclInput ? exclInput.value : ''));
      if (!pairs) return err('Could not satisfy all exclusions — please relax one exclusion rule and try again.');
      const budget = clean(budgetInput && budgetInput.value) || '$25', base = window.location.origin + window.location.pathname;
      const frag = document.createDocumentFragment(), list = mk('div', 'match-list');
      const hdr = mk('p', '', '✅ Draw complete! Send each person their private reveal link (no spoilers for you!):');
      hdr.style.cssText = 'color:#34d399;font-weight:800;margin-bottom:8px;';
      for (const p of pairs) {
        const link = base + '?reveal=' + encodeReveal(p.giver, p.receiver, budget);
        const row = mk('div', 'match-row'), span = mk('span'), btn = mk('button', 'btn-sec', '📋 Copy Private Link');
        span.append('🎁 ', mk('strong', '', p.giver), "'s secret link"); btn.type = 'button';
        btn.addEventListener('click', () => {
          const msg = `Hey ${p.giver}! Tap your Secret Santa reveal link (Budget ${budget}): ${link}`;
          const done = ok => { btn.textContent = ok ? '✅ Copied!' : '⚠️ Copy failed'; setTimeout(() => { btn.textContent = '📋 Copy Private Link'; }, 2200); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(msg).then(() => done(true), () => done(false)); else done(false);
        });
        row.append(span, btn); list.appendChild(row);
      }
      frag.append(hdr, list); outEl.replaceChildren(frag);
    });
  }

  // --- 6. Shared GA4 Matrix Event Tracking (consolidates 7 inline page scripts) ---
  if (!window.__matrixGaBound) {
    window.__matrixGaBound = true;
    const slug = location.pathname.split('/').filter(Boolean)[0] || 'root';
    let lastTs = 0;
    const send = (n, p) => { try { if (typeof window.gtag === 'function') window.gtag('event', n, Object.assign({ site_slug: slug }, p)); } catch (e) {} };
    const tool = lbl => { const now = Date.now(); if (now - lastTs > 4000) { lastTs = now; send('tool_use', { action_label: lbl.slice(0, 60) }); } };
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (a) {
        const h = a.getAttribute('href') || '';
        if (a.hasAttribute('data-matrix-link') || (h.includes('acfun233333-boop.github.io/') && !h.includes('/' + slug + '/'))) {
          const m = h.match(/github\.io\/([^\/?#]+)/);
          send('matrix_cross_click', { target_site: m ? m[1] : h, link_text: clean(a.textContent).slice(0, 60) });
        }
        return;
      }
      const b = e.target && e.target.closest ? e.target.closest('button,[role="button"]') : null;
      if (!b) return;
      const lbl = clean(b.id || b.textContent);
      if (/download|share|copy|png|export|certificate|challenge|导出|下载|分享|复制|证书/i.test((b.id || '') + ' ' + (b.textContent || ''))) send('share_or_download', { action_label: lbl.slice(0, 60) });
      else tool(lbl);
    }, { passive: true });
    document.addEventListener('change', e => { const t = e.target; if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) tool(t.id || t.name || t.tagName); }, { passive: true });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
