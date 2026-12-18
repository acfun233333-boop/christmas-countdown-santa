(function () {
  // 1. Live Christmas Countdown (auto-rolls to next Dec 25 every year)
  const elDays = document.getElementById('cdDays');
  const elHrs = document.getElementById('cdHrs');
  const elMin = document.getElementById('cdMin');
  const elSec = document.getElementById('cdSec');
  const elSleeps = document.getElementById('sleepsText');
  const elRadarFill = document.getElementById('radarFill');
  const elRadarText = document.getElementById('radarText');

  function getTargetChristmas(now) {
    let year = now.getFullYear();
    const target = new Date(year, 11, 25, 0, 0, 0);
    if (now >= new Date(year, 11, 26, 0, 0, 0)) {
      return new Date(year + 1, 11, 25, 0, 0, 0);
    }
    return target;
  }

  function updateCountdown() {
    if (!elDays) return;
    const now = new Date();
    const target = getTargetChristmas(now);
    const diff = target - now;

    if (diff <= 0) {
      elDays.textContent = '00'; elHrs.textContent = '00'; elMin.textContent = '00'; elSec.textContent = '00';
      if (elSleeps) elSleeps.textContent = '🎄 IT IS CHRISTMAS DAY! MERRY CHRISTMAS!';
      if (elRadarFill) elRadarFill.style.width = '100%';
      if (elRadarText) elRadarText.textContent = '🎅 Santa Status: Delivering gifts worldwide right now!';
      return;
    }

    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;

    elDays.textContent = String(days).padStart(2, '0');
    elHrs.textContent = String(hrs).padStart(2, '0');
    elMin.textContent = String(mins).padStart(2, '0');
    elSec.textContent = String(secs).padStart(2, '0');

    // Sleeps = midnight boundaries until Dec 25
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sleeps = Math.max(0, Math.round((target - todayMid) / 86400000));
    if (elSleeps) elSleeps.textContent = `🛏️ Only ${sleeps} ${sleeps === 1 ? 'Sleep' : 'Sleeps'} Until Christmas ${target.getFullYear()}!`;

    const prevXmas = new Date(target.getFullYear() - 1, 11, 25, 0, 0, 0);
    const pct = Math.min(99.9, Math.max(1, ((now - prevXmas) / (target - prevXmas)) * 100));
    if (elRadarFill) elRadarFill.style.width = pct.toFixed(1) + '%';
    if (elRadarText) {
      let msg = 'Elves wrapping final gifts at the North Pole Workshop';
      if (days <= 1) msg = 'Sleigh fueled & reindeer harnessed — takeoff imminent!';
      else if (days <= 7) msg = 'Final Naughty/Nice list check & sleigh loading in progress';
      else if (days <= 30) msg = 'Toy workshop running double shifts for December rush';
      elRadarText.textContent = `🛷 Santa Prep Radar (${pct.toFixed(1)}%): ${msg}`;
    }
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // 2. Snowfall Canvas Toggle
  const snowCanvas = document.getElementById('snowCanvas');
  let snowOn = true;
  if (snowCanvas) {
    const ctx = snowCanvas.getContext('2d');
    let W = snowCanvas.width = window.innerWidth;
    let H = snowCanvas.height = window.innerHeight;
    window.addEventListener('resize', () => { W = snowCanvas.width = window.innerWidth; H = snowCanvas.height = window.innerHeight; });
    const flakes = Array.from({ length: 60 }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: 1.2 + Math.random() * 2.8, vy: 0.4 + Math.random() * 1.1, vx: (Math.random() - 0.5) * 0.5
    }));
    function tickSnow() {
      ctx.clearRect(0, 0, W, H);
      if (snowOn) {
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        flakes.forEach(f => {
          f.y += f.vy; f.x += f.vx;
          if (f.y > H) { f.y = -5; f.x = Math.random() * W; }
          if (f.x > W) f.x = 0; if (f.x < 0) f.x = W;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
        });
      }
      requestAnimationFrame(tickSnow);
    }
    tickSnow();
    const btnSnow = document.getElementById('btnSnow');
    if (btnSnow) btnSnow.addEventListener('click', () => {
      snowOn = !snowOn;
      btnSnow.textContent = snowOn ? '❄️ Snow: ON' : '❄️ Snow: OFF';
    });
  }

  // 3. Festive Chime (WebAudio synth)
  const btnChime = document.getElementById('btnChime');
  if (btnChime) {
    btnChime.addEventListener('click', () => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const notes = [659.25, 659.25, 659.25, 659.25, 659.25, 659.25, 659.25, 783.99, 523.25, 587.33, 659.25];
        const times = [0, 0.18, 0.36, 0.62, 0.80, 0.98, 1.24, 1.42, 1.60, 1.78, 1.96];
        notes.forEach((freq, i) => {
          const o = ac.createOscillator();
          const g = ac.createGain();
          o.type = 'triangle';
          o.frequency.value = freq;
          g.gain.setValueAtTime(0.14, ac.currentTime + times[i]);
          g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + times[i] + 0.22);
          o.connect(g); g.connect(ac.destination);
          o.start(ac.currentTime + times[i]);
          o.stop(ac.currentTime + times[i] + 0.23);
        });
      } catch (e) {}
    });
  }

  // 4. Zero-Email Secret Santa Draw Generator + Private Reveal Links (?reveal=...)
  const revealSlot = document.getElementById('revealSlot');
  const params = new URLSearchParams(window.location.search);
  const revCode = params.get('reveal');
  if (revCode && revealSlot) {
    try {
      const info = JSON.parse(decodeURIComponent(escape(atob(revCode))));
      if (info && info.g && info.r) {
        revealSlot.innerHTML = `
          <div class="reveal-card">
            <div style="font-size:0.9rem;color:#fecaca;font-weight:700;">🎁 PRIVATE SECRET SANTA ENVELOPE FOR ${escapeHtml(info.g)}</div>
            <p style="margin:8px 0;">Make sure nobody else is peeking at your screen!</p>
            <button type="button" class="btn-primary" id="btnUnwrap">🎄 Tap to Reveal Your Giftee</button>
            <div id="unwrapBox" style="display:none;">
              <div class="reveal-target">🎅 ${escapeHtml(info.r)}</div>
              <div style="color:#d1fae5;font-weight:700;">Budget: ${escapeHtml(info.b || '$25')}</div>
            </div>
          </div>`;
        document.getElementById('btnUnwrap').addEventListener('click', () => {
          document.getElementById('unwrapBox').style.display = 'block';
          document.getElementById('btnUnwrap').style.display = 'none';
        });
      }
    } catch (e) {}
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  const namesInput = document.getElementById('ssNames');
  const exclInput = document.getElementById('ssExclusions');
  const budgetInput = document.getElementById('ssBudget');
  const outEl = document.getElementById('ssOutput');
  const btnDraw = document.getElementById('btnDrawSanta');

  function parseExclusions(raw) {
    const pairs = new Set();
    raw.split(/\r?\n/).forEach(line => {
      const parts = line.split(/!=|<>|≠|,/).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (parts.length >= 2) {
        pairs.add(parts[0] + '->' + parts[1]);
        pairs.add(parts[1] + '->' + parts[0]);
      }
    });
    return pairs;
  }

  function derange(names, blocked) {
    for (let attempt = 0; attempt < 400; attempt++) {
      const pool = names.slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      let ok = true;
      for (let i = 0; i < names.length; i++) {
        if (pool[i] === names[i] || blocked.has(names[i].toLowerCase() + '->' + pool[i].toLowerCase())) {
          ok = false; break;
        }
      }
      if (ok) return names.map((g, i) => ({ giver: g, receiver: pool[i] }));
    }
    return null;
  }

  if (btnDraw && namesInput && outEl) {
    btnDraw.addEventListener('click', () => {
      const names = Array.from(new Set(namesInput.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)));
      if (names.length < 3) {
        outEl.innerHTML = '<p style="color:#fca5a5;font-weight:700;">Please enter at least 3 unique names (one per line).</p>';
        return;
      }
      const blocked = parseExclusions(exclInput ? exclInput.value : '');
      const pairs = derange(names, blocked);
      if (!pairs) {
        outEl.innerHTML = '<p style="color:#fca5a5;font-weight:700;">Could not satisfy all exclusions — please relax one exclusion rule and try again.</p>';
        return;
      }
      const budget = (budgetInput && budgetInput.value.trim()) || '$25';
      const base = window.location.origin + window.location.pathname;
      outEl.innerHTML = '<p style="color:#34d399;font-weight:800;margin-bottom:8px;">✅ Draw complete! Send each person their private reveal link (no spoilers for you!):</p>';
      const list = document.createElement('div');
      list.className = 'match-list';
      pairs.forEach(p => {
        const code = btoa(unescape(encodeURIComponent(JSON.stringify({ g: p.giver, r: p.receiver, b: budget }))));
        const link = base + '?reveal=' + encodeURIComponent(code);
        const row = document.createElement('div');
        row.className = 'match-row';
        row.innerHTML = `<span>🎁 <strong>${escapeHtml(p.giver)}</strong>'s secret link</span><button type="button" class="btn-sec">📋 Copy Private Link</button>`;
        const btn = row.querySelector('button');
        btn.addEventListener('click', () => {
          if (navigator.clipboard) navigator.clipboard.writeText(`Hey ${p.giver}! Tap your Secret Santa reveal link (Budget ${budget}): ${link}`);
          btn.textContent = '✅ Copied!';
          setTimeout(() => { btn.textContent = '📋 Copy Private Link'; }, 2200);
        });
        list.appendChild(row);
      });
      outEl.appendChild(list);
    });
  }
})();
