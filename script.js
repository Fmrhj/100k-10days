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
    // Attach Berlin weather (by date, from data.json) and mood (from the run
    // itself, or from manual.moods[athlete][date] for Strava runs).
    const weather = data.weather || {};
    const moods = manual.moods || {};
    const all = [...(data.runs || []), ...(manual.runs || [])];
    // We run together: a run without a start time borrows the time of another run that day.
    const timeByDate = {};
    for (const r of all) if (r.time && !timeByDate[r.date]) timeByDate[r.date] = r.time;
    const runs = all.map((r) => ({
      ...r,
      time: r.time || timeByDate[r.date],
      weather: weather[r.date],
      mood: r.mood ?? (moods[r.athlete] || {})[r.date],
    }));

    renderTitle(cfg);
    renderCountdown(cfg);
    renderGallery(manual.photos || []);
    renderThanks(manual.thanks);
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

  // Photos in manual.photos, oldest first. Opens on the newest day; swipe,
  // arrows, dots or keyboard arrows move between days.
  function renderGallery(photos) {
    const track = $('gallery-track');
    const dots = $('gal-dots');
    const prev = $('gal-prev');
    const next = $('gal-next');
    track.textContent = '';
    dots.textContent = '';
    photos = photos.filter((p) => p && p.src);
    if (!photos.length) {
      track.closest('.gallery').hidden = true;
      return;
    }

    photos.forEach((p, i) => {
      const fig = document.createElement('figure');
      fig.className = 'slide';
      fig.setAttribute('role', 'group');
      fig.setAttribute('aria-roledescription', 'slide');
      fig.setAttribute('aria-label', `Day ${i + 1} of ${photos.length}`);
      const img = document.createElement('img');
      img.src = p.src;
      img.alt = p.alt || `Day ${i + 1}`;
      img.width = p.w || 1600;   // optional "w"/"h" in manual.json for non-4:3 photos
      img.height = p.h || 1200;
      if (i < photos.length - 1) img.loading = 'lazy';
      fig.appendChild(img);
      track.appendChild(fig);

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', `Show day ${i + 1}`);
      dot.addEventListener('click', () => go(i));
      dots.appendChild(dot);
    });

    const single = photos.length === 1;
    prev.hidden = next.hidden = dots.hidden = single;

    let current = photos.length - 1;
    function go(i, smooth = true) {
      current = Math.max(0, Math.min(photos.length - 1, i));
      track.scrollTo({ left: current * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
      update();
    }
    function update() {
      [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === current)));
      prev.disabled = current === 0;
      next.disabled = current === photos.length - 1;
    }

    prev.onclick = () => go(current - 1);
    next.onclick = () => go(current + 1);
    track.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
    });
    // Keep dots/arrows in sync when the user swipes.
    let t;
    track.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const i = Math.round(track.scrollLeft / track.clientWidth);
        if (i !== current) { current = i; update(); }
      }, 80);
    });
    window.addEventListener('resize', () => go(current, false));

    requestAnimationFrame(() => go(current, false));
  }

  // Thank-you message from manual.thanks, switchable EN / DE / ES. Choice is remembered.
  function renderThanks(t) {
    const langs = t && t.text ? Object.keys(t.text) : [];
    if (!langs.length) return;
    const body = $('thanks-body');
    const buttons = [...document.querySelectorAll('.lang-switch button')];
    const show = (lang) => {
      if (!t.text[lang]) lang = langs[0];
      const x = t.text[lang];
      body.textContent = '';
      body.lang = lang;
      const p = (text, cls) => {
        const el = document.createElement('p');
        if (cls) el.className = cls;
        el.textContent = text;
        body.appendChild(el);
        return el;
      };
      p(x.hello);
      p(x.done, 'strong');
      p(x.feet);
      p(x.total);
      const ul = document.createElement('ul');
      ul.className = 'arrows';
      for (const name of t.charities || []) {
        const li = document.createElement('li');
        li.textContent = name;
        const receipt = (t.receipts || {})[name];
        if (receipt) {
          const a = document.createElement('a');
          a.className = 'receipt-link';
          a.href = receipt;
          a.target = '_blank';
          a.rel = 'noopener';
          const label = `${x.receipt || 'Receipt'}: ${name}`;
          a.title = label;
          a.setAttribute('aria-label', label);
          // Open in the same closeable box as the run log; the plain link is the fallback.
          a.addEventListener('click', (e) => {
            e.preventDefault();
            $('dlg-title').textContent = label;
            const dlgBody = $('dlg-body');
            dlgBody.textContent = '';
            const img = document.createElement('img');
            img.className = 'receipt-img';
            img.src = receipt;
            img.alt = label;
            dlgBody.appendChild(img);
            $('dlg').classList.add('wide');
            $('dlg').showModal();
          });
          // Receipt icon: paper slip with a torn zigzag bottom and three lines
          a.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">'
            + '<path d="M6 2.5h12v19l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z"/>'
            + '<path d="M9 7.5h6M9 11h6M9 14.5h4"/></svg>';
          li.append(' ', a);
        }
        ul.appendChild(li);
      }
      body.appendChild(ul);
      p(x.thanks, 'strong big');
      p((t.donors || []).join(', ') + '.');
      if (x.greet) p(x.greet, 'greet'); // closing line, e.g. holiday wishes
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
      try { localStorage.setItem('thanksLang', lang); } catch (e) { /* private mode: just don't remember */ }
    };
    buttons.forEach((b) => {
      if (!t.text[b.dataset.lang]) b.hidden = true;
      b.addEventListener('click', () => show(b.dataset.lang));
    });
    let saved = null;
    try { saved = localStorage.getItem('thanksLang'); } catch (e) { /* ignore */ }
    show(saved || langs[0]);
    $('thanks').hidden = false;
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
      $('pledge-text').textContent = d.link_text || 'You can take part by donating per kilometer:';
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

  // ---------- Weather + mood for the run log ----------
  // WMO weather codes (Open-Meteo) grouped into an icon and a word.
  function weatherInfo(code) {
    if (code === 0) return ['☀️', 'Sunny'];
    if (code <= 2) return ['🌤️', 'Partly cloudy'];
    if (code === 3) return ['☁️', 'Cloudy'];
    if (code <= 48) return ['🌫️', 'Foggy'];
    if (code <= 57) return ['🌦️', 'Drizzle'];
    if (code <= 67) return ['🌧️', 'Rain'];
    if (code <= 77) return ['🌨️', 'Snow'];
    if (code <= 82) return ['🌧️', 'Showers'];
    if (code <= 86) return ['🌨️', 'Snow showers'];
    return ['⛈️', 'Thunderstorm'];
  }

  const MOODS = {
    // 5 gets squinting happy eyes and an open grin so it reads clearly above 4.
    5: { label: 'Great mood', mouth: 'M9 19 L23 19 Q16 29 9 19 Z', grin: true },
    4: { label: 'Good mood', mouth: 'M11 21 Q16 25 21 21' },
    3: { label: 'Okay mood', mouth: 'M11 22 L21 22' },
    2: { label: 'Tired', mouth: 'M11 23 Q16 19.5 21 23' },
    1: { label: 'Wrecked', mouth: 'M10 24 Q16 17 22 24' },
  };

  // Small hand-drawn face in the accent colour, like the smileys in the photos.
  // Short names usable as a mood in manual.json, e.g. "2026-12-14": ":owl".
  const EMOJI = {
    owl: '🦉', heart: '❤️', fire: '🔥', snow: '❄️', snowflake: '❄️', rain: '🌧️',
    tired: '😴', party: '🥳', muscle: '💪', rocket: '🚀', star: '⭐', ghost: '👻',
  };

  function moodFace(level) {
    const m = MOODS[level];
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('class', 'mood');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', m.label);
    const title = document.createElementNS(NS, 'title');
    title.textContent = m.label;
    svg.appendChild(title);
    const add = (tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
    };
    add('circle', { cx: 16, cy: 16, r: 13.5, class: 'line' });
    if (m.grin) {
      add('path', { d: 'M9 14 Q11.5 10.5 14 14', class: 'line' });
      add('path', { d: 'M18 14 Q20.5 10.5 23 14', class: 'line' });
    } else {
      add('circle', { cx: 11.5, cy: 13, r: 1.8, class: 'dot' });
      add('circle', { cx: 20.5, cy: 13, r: 1.8, class: 'dot' });
    }
    add('path', { d: m.mouth, class: m.grin ? 'line grin' : 'line' });
    return svg;
  }

  function runMeta(r) {
    const level = Number(r.mood);
    const hasMood = Number.isInteger(level) && MOODS[level];
    // Text mood: a name like ":owl" (see EMOJI) or any emoji pasted directly, e.g. "🦉".
    const emoji = !hasMood && typeof r.mood === 'string' && r.mood.trim()
      ? EMOJI[r.mood.trim().replace(/^:|:$/g, '').toLowerCase()] || r.mood.trim()
      : '';
    if (!r.weather && !hasMood && !emoji) return null;
    const meta = document.createElement('span');
    meta.className = 'run-meta';
    if (r.weather) {
      // At the run's start hour if we know it ("time": "HH:MM"), else the day's high.
      const hour = /^\d{2}:\d{2}$/.test(r.time || '') && (r.weather.hours || {})[r.time.slice(0, 2)];
      const [icon, word] = weatherInfo(Number(hour ? hour.code : r.weather.code));
      const w = document.createElement('span');
      w.className = 'weather';
      w.title = hour
        ? `Neukölln at ${r.time}: ${word}, ${hour.temp}°C`
        : `Neukölln: ${word}, ${r.weather.tmin}° to ${r.weather.tmax}°C`;
      const i = document.createElement('span');
      i.setAttribute('aria-hidden', 'true');
      i.textContent = icon;
      const t = document.createElement('span');
      t.textContent = `${hour ? hour.temp : r.weather.tmax}°C`;
      const sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.textContent = `${word}, `;
      w.append(i, sr, t);
      meta.appendChild(w);
    }
    if (hasMood) meta.appendChild(moodFace(level));
    if (emoji) {
      const e = document.createElement('span');
      e.className = 'mood-emoji';
      e.setAttribute('role', 'img');
      e.setAttribute('aria-label', `Mood: ${r.mood.trim().replace(/^:|:$/g, '')}`);
      e.textContent = emoji;
      meta.appendChild(e);
    }
    return meta;
  }

  function showRuns(name, km, goal, runs) {
    $('dlg-title').textContent = `${name} - Run log`;
    $('dlg').classList.remove('wide'); // a receipt may have widened it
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
        const meta = runMeta(r);
        if (meta) li.appendChild(meta);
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
