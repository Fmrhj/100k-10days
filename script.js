(() => {
  'use strict';

  const SEGMENTS = 25;
  const $ = (id) => document.getElementById(id);

  const getJSON = async (url) => {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
  };

  // Parse "YYYY-MM-DD" as a local date (avoids UTC off-by-one).
  const parseDay = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const DAY_MS = 86400000;

  async function init() {
    let manual, data;
    try {
      manual = await getJSON('manual.json');
    } catch (e) {
      $('athletes').textContent = 'Could not load manual.json. Serve this folder over http (see README).';
      return;
    }
    try {
      data = await getJSON('data.json');
    } catch (e) {
      data = { runs: [] }; // site still works with manual runs only
    }

    const cfg = manual.challenge;
    const goal = cfg.goal_km;
    const runs = [...(data.runs || []), ...(manual.runs || [])];

    renderTitle(cfg);
    renderCountdown(cfg);
    renderTicker(manual.ticker || []);
    renderDonation(manual.donation || {});
    $('updated').textContent = data.updated ? new Date(data.updated).toLocaleString() : 'never';

    const root = $('athletes');
    root.textContent = '';
    const winners = [];
    const rows = [];
    let total = 0;
    // Bar order: manual.order (e.g. ["b", "a"]) if set, otherwise file order.
    const order = manual.order || Object.keys(manual.athletes);
    const entries = order.filter((id) => manual.athletes[id]).map((id) => [id, manual.athletes[id]]);
    for (const [id, a] of entries) {
      const mine = runs
        .filter((r) => r.athlete === id && inWindow(r.date, cfg))
        .sort((x, y) => y.date.localeCompare(x.date));
      const km = mine.reduce((s, r) => s + Number(r.km || 0), 0);
      total += km;
      rows.push(athleteRow(a, km, goal, mine));
      if (km >= goal) winners.push(a.name);
    }
    // Combined bar: everyone's km together against goal x athletes.
    // Placed where "together" appears in manual.order; on top if not listed.
    const combined = athleteRow({ name: 'TOGETHER' }, total, goal * entries.length, []);
    const pos = order.filter((id) => id === 'together' || manual.athletes[id]).indexOf('together');
    if (pos === -1) rows.unshift(combined);
    else rows.splice(pos, 0, combined);
    rows.forEach((r) => root.appendChild(r));

    if (winners.length) {
      setTimeout(confetti, 600);
    }
    visitorCounter();
  }

  function inWindow(date, cfg) {
    const d = parseDay(date).getTime();
    const start = parseDay(cfg.start).getTime();
    return d >= start && d < start + cfg.days * DAY_MS;
  }

  function renderTitle(cfg) {
    $('title').textContent = cfg.title || 'CHALLENGE';
    document.title = cfg.title;
  }

  function renderCountdown(cfg) {
    const start = parseDay(cfg.start).getTime();
    const end = start + cfg.days * DAY_MS; // exclusive: end of last day
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let left, label;
    if (today < start) {
      left = Math.round((start - today) / DAY_MS);
      label = left === 1 ? 'DAY TO START' : 'DAYS TO START';
    } else if (today >= end) {
      left = 0;
      label = 'GAME OVER';
    } else {
      // Days after today: day 1 of 10 shows 9, the last day shows 0.
      left = Math.round((end - today) / DAY_MS) - 1;
      label = left === 0 ? 'LAST DAY' : left === 1 ? 'DAY LEFT' : 'DAYS LEFT';
    }
    $('days-left').textContent = String(left).padStart(2, '0');
    $('days-label').textContent = label;
  }

  function renderTicker(items) {
    const text = items.join('   ***   ');
    $('ticker').textContent = text || 'Welcome!';
  }

  function renderDonation(d) {
    if (d.headline) $('donate-h').textContent = d.headline;
    $('donate-note').textContent = d.note || '';
    const charities = (d.charities || []).filter((c) => c.name && /^https?:\/\//.test(c.url || ''));
    if (charities.length) {
      $('charities-text').textContent = d.charities_text || 'The money goes to:';
      const ul = $('charities-list');
      ul.textContent = '';
      for (const c of charities) {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = c.url;
        a.textContent = c.name;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        li.appendChild(a);
        if (c.about) {
          const p = document.createElement('p');
          p.className = 'about';
          p.textContent = c.about;
          li.appendChild(p);
        }
        ul.appendChild(li);
      }
      $('charities').hidden = false;
    }
    const steps = d.steps || [];
    if (steps.length) {
      const ol = $('donate-steps');
      ol.textContent = '';
      for (const s of steps) {
        const li = document.createElement('li');
        li.textContent = s;
        ol.appendChild(li);
      }
      $('donate-how').hidden = false;
    }
    if (/^https?:\/\//.test(d.link || '')) {
      $('pledge-text').textContent = d.link_text || 'You can participate donating per kilometer:';
      $('pledge-link').href = d.link;
      if (d.link_label) $('pledge-link').textContent = d.link_label;
      $('donate-pledge').hidden = false;
    }
  }

  function athleteRow(a, km, goal, runs) {
    const wrap = document.createElement('div');
    wrap.className = 'athlete';

    const row = document.createElement('div');
    row.className = 'athlete-row';

    const pw = document.createElement('div');
    pw.className = 'progress-wrap';

    const line = document.createElement('div');
    line.className = 'name-line';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = a.name;
    const kmEl = document.createElement('span');
    kmEl.className = 'eq';
    const left = Math.max(0, goal - km);
    kmEl.textContent = `${goal} - ${km.toFixed(1)} = ${left.toFixed(1)} km left`;
    kmEl.title = `${km.toFixed(1)} of ${goal} km done, ${left.toFixed(1)} to go`;
    line.append(name, kmEl);

    const bar = document.createElement('div');
    bar.className = 'progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(goal));
    bar.setAttribute('aria-valuenow', km.toFixed(1));
    bar.setAttribute('aria-label', `${a.name} progress`);
    const lit = Math.min(SEGMENTS, Math.floor((km / goal) * SEGMENTS));
    for (let i = 0; i < SEGMENTS; i++) {
      const s = document.createElement('div');
      s.className = 'seg' + (i < lit ? ' on' : '');
      bar.appendChild(s);
    }
    pw.append(line, bar);

    row.append(pw);
    if (a.face) {
      const btn = document.createElement('button');
      btn.className = 'face-btn';
      btn.type = 'button';
      btn.title = `${a.name}: show runs`;
      const img = document.createElement('img');
      img.src = a.face;
      img.alt = `${a.name}'s face`;
      btn.appendChild(img);
      btn.addEventListener('click', () => showRuns(a.name, km, goal, runs));
      row.append(btn);
    } else {
      wrap.classList.add('combined');
    }
    wrap.appendChild(row);
    return wrap;
  }

  function showRuns(name, km, goal, runs) {
    $('dlg-title').textContent = `${name} - Run log`;
    const body = $('dlg-body');
    body.textContent = '';
    const p = document.createElement('p');
    p.textContent = km >= goal
      ? `${name} finished ${km.toFixed(1)} km. Legend!`
      : `${name} has ${(goal - km).toFixed(1)} km to go.`;
    body.appendChild(p);
    if (runs.length) {
      const ul = document.createElement('ul');
      for (const r of runs) {
        const li = document.createElement('li');
        li.textContent = `${r.date}: ${Number(r.km).toFixed(1)} km${r.name ? ' - ' + r.name : ''}`;
        if (r.description) {
          const p = document.createElement('p');
          p.className = 'run-desc';
          p.textContent = r.description; // textContent: Strava text is never parsed as HTML
          li.appendChild(p);
        }
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }
    $('dlg').showModal();
    if (km >= goal) confetti();
  }

  // ---------- Visitor counter ----------
  // GitHub Pages has no backend, so this is a per-browser count (localStorage)
  // on top of a fake starting number. Pure retro theatre.
  function visitorCounter() {
    const BASE = 1337;
    let n = parseInt(localStorage.getItem('visits') || '0', 10) || 0;
    n += 1;
    localStorage.setItem('visits', String(n));
    $('visitors').textContent = String(BASE + n).padStart(6, '0');
  }

  // ---------- Confetti ----------
  let confettiRunning = false;
  function confetti() {
    if (confettiRunning) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    confettiRunning = true;
    const c = $('confetti');
    const ctx = c.getContext('2d');
    const resize = () => { c.width = innerWidth; c.height = innerHeight; };
    resize();
    const colors = ['#f00', '#ff0', '#0f0', '#0ff', '#00f', '#f0f', '#fff'];
    const parts = Array.from({ length: 220 }, () => ({
      x: Math.random() * c.width,
      y: -Math.random() * c.height,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vy: 2 + Math.random() * 4,
      vx: -1.5 + Math.random() * 3,
      a: Math.random() * Math.PI,
      va: -0.2 + Math.random() * 0.4,
      color: colors[(Math.random() * colors.length) | 0],
    }));
    const end = performance.now() + 6000;
    (function frame(t) {
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.a += p.va;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.a);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (t < end) requestAnimationFrame(frame);
      else { ctx.clearRect(0, 0, c.width, c.height); confettiRunning = false; }
    })(performance.now());
  }

  init();
})();
