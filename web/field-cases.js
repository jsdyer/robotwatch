// Static case summaries stand alone. Load the delayed, reviewed chart data
// once per document, and only for visitors who open a corresponding case.
(() => {
  'use strict';
  const number = n => n.toLocaleString('en-CA');
  const percent = (n, total) => (100 * n / total).toFixed(1) + '%';
  const clock = minute => [Math.floor(minute / 60), minute % 60]
    .map(n => String(n).padStart(2, '0')).join(':');

  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = 'fc-' + cls;
    return node;
  }
  function button(text, action) {
    const node = el('button', text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function choices(title, labels, choose, initial = 0) {
    const row = el('div', null, 'choices');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', title);
    labels.forEach((label, i) => {
      const item = button(label, () => {
        [...row.children].forEach(b => b.setAttribute('aria-pressed', String(b === item)));
        choose(i);
      });
      item.setAttribute('aria-pressed', String(i === initial));
      row.append(item);
    });
    return row;
  }
  function range(label, min, max) {
    const input = el('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = 1;
    input.setAttribute('aria-label', label);
    return input;
  }
  function message() {
    const p = el('p', null, 'readout');
    p.setAttribute('role', 'status');
    return p;
  }
  function pair(label, value) {
    const box = el('div');
    box.append(el('span', label), el('b', value));
    return box;
  }
  function figure(title, subtitle) {
    const fig = el('figure');
    fig.append(el('figcaption', title), el('p', subtitle, 'guide'));
    return fig;
  }

  // A public release carries a reviewed case and its final observation day.
  // Older or partially propagated data should leave the static article intact.
  function released(data, id, now = Date.now()) {
    if (data?.version !== 1 || !Array.isArray(data.cases)) return;
    const matches = data.cases.filter(c => c.id === id);
    if (matches.length !== 1) return;
    const c = matches[0], day = Date.parse(c.day + 'T00:00:00Z');
    if (Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === c.day &&
        id.startsWith(c.day + '-') && day + 2 * 86400000 <= now) return c;
  }
  function band(n) {
    if (n === 100) return '100%';
    return n === 90 ? '90–100%' : n + ' to <' + (n + 10) + '%';
  }
  function cumulative(values) {
    let total = 0;
    return values.map(value => total += value);
  }
  function waves(rows) {
    return rows.map(([start, end, count]) => {
      const duration = end - start + 1;
      return {start, end, count, duration, rate:count / duration};
    });
  }
  function sequence(first, size) {
    const times = Array(size).fill(null);
    const counts = new Map();
    for (const [t, i] of first) {
      if (!Number.isInteger(i) || i < 0 || i >= size || times[i] !== null ||
          !Number.isInteger(t) || t < 0 || t >= 1440) throw Error();
      times[i] = t;
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    if (!counts.size || [...counts.values()].some(n => n < 10)) throw Error();
    return {times, minutes:[...counts.keys()].sort((a,b) => a - b)};
  }

  // Shortest possible paths along the frozen public related links. A proposed
  // route can move within one released group or to a later group. Original
  // request order is unavailable, including the order within the first group.
  function routes(edges, times) {
    const paths = new Map(), queue = [];
    if (times[0] != null) {
      paths.set(0, [0]);
      queue.push(0);
    }
    for (const i of queue) {
      for (const j of edges[i]) {
        if (paths.has(j) || times[j] == null || times[i] > times[j]) continue;
        paths.set(j, [...paths.get(i), j]);
        queue.push(j);
      }
    }
    return paths;
  }

  function sequenceControl(fig, row, minutes, draw) {
    let timer;
    const rangeEl = range('Last group included', 0, minutes.length - 1);
    const play = button('Replay', () => {
      if (timer) return stop();
      show(0);
      play.textContent = 'Pause';
      timer = setInterval(() => {
        const next = rangeEl.valueAsNumber + 1;
        show(next);
        if (next === minutes.length - 1) stop();
      }, 1200);
    });
    function stop() {
      clearInterval(timer);
      timer = null;
      play.textContent = 'Replay';
    }
    function show(index) {
      rangeEl.value = index;
      label.textContent = 'By ' + clock(minutes[index]) + ' UTC';
      rangeEl.setAttribute('aria-valuetext', label.textContent);
      draw(index);
    }
    const label = el('b');
    play.className = 'fc-primary';
    rangeEl.oninput = () => { stop(); show(rangeEl.valueAsNumber); };
    row.append(play, rangeEl, label);
    row.hidden = minutes.length < 2;
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => { if (!fig.clientWidth) stop(); }).observe(fig);
    }
    show(minutes.length - 1);
    return index => { stop(); show(index); };
  }

  function meter(label, n) {
    const row = el('div', null, 'meter');
    const track = el('div', null, 'track'), mark = el('span');
    mark.style.left = Math.min(90, n) + '%';
    track.append(mark);
    track.setAttribute('aria-hidden', 'true');
    row.append(pair(label, band(n)), track);
    return row;
  }
  function mark(value, max) {
    const bar = el('i');
    bar.dataset.value = Number.isInteger(value) ? number(value) : value.toFixed(1);
    bar.style.height = (100 * value / max) + '%';
    return bar;
  }
  function chartButtons(labels, choose) {
    const chart = el('div', null, 'chart');
    // Arrow keys also work when several narrow bars share a small screen.
    labels.forEach((label, i) => {
      const btn = button(null, () => choose(i));
      btn.onkeydown = e => {
        const next = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:labels.length-1}[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const item = chart.children[Math.max(0, Math.min(next, labels.length-1))];
        item.focus();
        item.click();
      };
      btn.append(el('span', null, 'bars'), el('b', label));
      chart.append(btn);
    });
    return chart;
  }
  function chartBar(chart, index, active, description, bars) {
    const btn = chart.children[index];
    btn.setAttribute('aria-pressed', String(index === active));
    btn.setAttribute('aria-label', description);
    btn.firstChild.replaceChildren(...bars);
  }

  function sitemap(c) {
    const fig = figure('How quickly did the directory fill up?',
      c.day + ' UTC · ShapBot · Lake Profiles. Select a bar to see the number of different pages reached by the end of that group.');
    const minutes = c.steps.map(s => s[0]);
    const totals = c.steps.map(s => s[1]);
    const counts = totals.map((n, i) => n - (totals[i - 1] || 0));
    const controls = el('div', null, 'timeline');
    const chart = chartButtons(minutes.map(clock), i => jump(i));
    const info = message();
    let mode = 0, selected;
    const toggle = choices('Page counts', ['Cumulative', 'New in each group'], i => { mode = i; draw(selected); });
    function draw(i) {
      selected = i;
      const values = mode ? counts : totals;
      const max = Math.max(...values);
      values.forEach((v, k) => {
        chartBar(chart, k, i, clock(minutes[k]) + ' UTC · ' + number(v) +
          (mode ? ' new pages' : ' pages so far'), [mark(v, max)]);
      });
      info.textContent = 'By ' + clock(minutes[i]) + ' UTC · ' + number(totals[i]) + ' of ' + number(2527 + 192) +
        ' pages reached (' + percent(totals[i], 2527 + 192) + '). This group adds ' + number(counts[i]) + '.';
    }
    fig.append(toggle, chart, controls, info,
      el('p', 'The bars group at least ten newly seen records. The time below each bar marks the last included minute. Groups can span different lengths of time.', 'guide'),
      el('h4', 'Share of each set reached over the whole study'),
      meter('In the sitemap · 2,527 records', c.listedBand),
      meter('Outside it · 192 records', c.outsideBand),
      el('p', 'Coloured strips show coverage ranges on a 0–100% scale. A sitemap lists suggested links. We cannot tell which route led to a request.', 'guide'));
    const jump = sequenceControl(fig, controls, minutes, draw);
    return fig;
  }

  function rhythm(c) {
    const fig = figure('Which wave was busiest?',
      c.day + ' · 00:00–04:00 UTC · RiverBot. Switch to requests per minute to account for the length of each wave.');
    const points = waves(c.waves);
    const info = message();
    let mode = 0, selected;
    const chart = chartButtons(points.map((_, i) => 'Wave ' + (i + 1)), draw);
    const scales = ['Requests', 'Per minute'];
    function draw(i) {
      selected = i;
      const unit = mode ? ' requests per minute' : ' requests';
      const values = points.map(p => mode ? p.rate : p.count);
      const max = Math.max(...values);
      values.forEach((v, k) => chartBar(chart, k, i, 'Wave ' + (k + 1) + ' · ' +
        clock(points[k].start) + ' UTC · ' + (mode ? v.toFixed(1) : number(v)) + unit, [mark(v, max)]));
      const p = points[i];
      [...spans.children].forEach((s, k) => s.toggleAttribute('data-active', i === k));
      info.textContent = 'Wave ' + (i + 1) + ' · ' + clock(p.start) + '–' + clock(p.end) +
        ' UTC · ' + number(p.count) + ' requests in ' + p.duration + ' minutes, averaging ' +
        p.rate.toFixed(1) + ' per minute.';
    }
    const spans = el('div', null, 'waves');
    const axis = el('div', null, 'axis');
    for (let h = 0; h <= 4; h++) axis.append(el('span', clock(h * 60)));
    points.forEach((p, i) => {
      const segment = el('span');
      segment.dataset.wave = i + 1;
      segment.style.left = p.start * 100 / 240 + '%';
      segment.style.width = p.duration * 100 / 240 + '%';
      spans.append(segment);
    });
    spans.setAttribute('aria-hidden', 'true');
    const stats = el('div', null, 'stats');
    stats.classList.add('fc-three');
    stats.append(pair('Shortest', c.low + ' min'), pair('Median', c.median + ' min'), pair('Longest', c.high + ' min'));
    fig.append(choices('Compare waves', scales, i => { mode = i; draw(selected); }), chart, info, spans, axis,
      el('p', 'The strips show when each wave ran. The average divides requests by the number of minutes from the start through the end, including quiet minutes within a wave.', 'guide'),
      el('h4', 'How regularly did the rules file come up?'),
      stats, el('p', 'Across the longer study, ' + number(c.checks) + ' checks of robots.txt were recorded. ' +
        number(c.regular) + ' gaps lasted 70–75 minutes. A repeating interval alone cannot establish a fixed schedule.', 'guide'));
    draw(points.findIndex(p => p.count === Math.max(...points.map(w => w.count))));
    return fig;
  }

  function papers(c) {
    const labels = c.series[0].minutes.map((_, i) => clock(c.start + i));
    const names = c.series.map(s => s.family);
    const fig = figure('Two names, one tool',
      c.day + ' UTC · Planet Papers. Select a minute to compare successful requests for the tool homepage, individual records and JSON files.');
    const info = message();
    let mode = 0, selected;
    const minuteKeys = labels.map(t => t.slice(-2));
    const chart = chartButtons(minuteKeys, draw);
    chart.classList.add('fc-double');
    const legend = el('div', null, 'key');
    names.forEach(n => legend.append(el('span', n)));
    const axis = el('p', null, 'guide');
    function draw(i) {
      selected = i;
      const rows = c.series.map(s => mode ? cumulative(s.minutes) : s.minutes);
      const max = Math.max(...rows.flat());
      const describe = k => (mode ? 'Through ' : 'At ') + labels[k] + ' UTC · ' +
        rows.map((r, j) => names[j] + ' ' + number(r[k])).join(' · ');
      axis.textContent = 'Minutes ' + labels[0] + '–' + labels.at(-1) +
        ' UTC · Both series use a scale of 0–' + number(max) + ' estimated requests.';
      labels.forEach((_, k) => chartBar(chart, k, i, describe(k), rows.map(row => mark(row[k], max))));
      info.textContent = describe(i);
    }
    fig.append(choices('Time scale', ['Each minute', 'Cumulative'], i => { mode = i; draw(selected); }),
      legend, chart, axis, info, el('h4', 'What share went to the tool homepage?'));
    c.series.forEach(s => {
      const m = meter(s.family, s.rootBand);
      const detail = s.distinct === null ? 'Count withheld' : number(s.distinct);
      m.append(el('p', 'Distinct record pages seen · ' + detail, 'guide'));
      fig.append(m);
    });
    fig.append(el('p', 'The coloured strips show ranges on a 0–100% scale for the full window. Distinct pages count each observed record path once, even if it appeared many times.', 'guide'));
    draw(labels.length - 1);
    return fig;
  }

  function lakes(c, records) {
    const size = c.edges.length;
    if (!Array.isArray(records) || records.length !== size ||
        !records.every(record => Array.isArray(record) && typeof record[0] === 'string' &&
          /^[0-9a-f]{16}$/.test(record[1]))) throw Error();
    const {times, minutes} = sequence(c.first, size);
    const paths = routes(c.edges, times);
    const fig = figure('Two ends of one directory',
      c.day + ' · 00:00–04:00 UTC · PerplexityBot. Each square is a Manitoba stocking record in directory order, from left to right. Replay the groups or select a square.');
    const control = el('div', null, 'timeline');
    const grid = el('div', null, 'lake-map');
    const lakeCount = el('p', null, 'readout');
    const squares = records.map(([label], i) => {
      const dot = el('span');
      dot.title = '#' + (i + 1) + ' · ' + label;
      dot.onclick = () => select(i);
      return dot;
    });
    grid.setAttribute('aria-hidden', 'true');
    grid.append(...squares);
    const key = el('div', null, 'key');
    key.append(el('span', 'Seen earlier'), el('span', 'New group'), el('span', 'Unseen so far'));
    const endpoints = el('div', null, 'axis');
    endpoints.append(el('span', '#1'), el('span', '#' + size));
    const text = el('p', 'A time marks the end of a group of at least ten newly observed pages. Select a destination below to see a possible route.', 'guide');
    const label = el('label', 'Find a destination in Manitoba');
    const pick = el('select');
    records.forEach(([name], i) => pick.append(new Option('#' + (i + 1) + ' · ' + name, i)));
    label.append(pick);
    const detail = message();
    const path = el('ol', null, 'path');
    const choices = el('div', null, 'choices');
    const long = [...paths.keys()].at(-1);
    choices.append(button('First record', () => select(0)), button('Last record', () => select(size - 1)),
      button('Long route', () => select(long)));
    const stats = el('div', null, 'stats');
    stats.append(pair('Manitoba pages', number(c.first.length) + ' / ' + number(size)),
      pair('Reachable from #1', number(paths.size)));
    function draw(k) {
      const t = minutes[k];
      const reached = times.filter(m => m !== null && m <= t).length;
      const added = times.filter(m => m === t).length;
      squares.forEach((dot, i) => {
        dot.className = times[i] === t ? 'fc-new' : times[i] !== null && times[i] < t ? 'fc-seen' : '';
      });
      lakeCount.textContent = 'By ' + clock(t) + ' UTC · ' + number(reached) + ' of ' +
        number(size) + ' Manitoba pages (' + percent(reached, size) + '). The group adds ' + number(added) + '.';
    }
    function recordLink(i) {
      const node = el('a', records[i][0]);
      node.href = '/lakeprofiles/stocking/' + records[i][1] + '/';
      return node;
    }
    function select(i) {
      pick.value = i;
      squares.forEach((dot, j) => dot.toggleAttribute('data-current', i === j));
      const route = paths.get(i);
      const status = times[i] === null ? 'Unseen in this sample.' : 'Group ending ' + clock(times[i]) + ' UTC.';
      const count = route?.length - 1;
      const distance = route ? count === 0 ? 'Starting record.' : count + (count === 1 ? ' link' : ' links') +
        ' from the start.' : 'No route in this sample.';
      detail.replaceChildren('#' + (i + 1) + ' · ', recordLink(i), ' · ' + status + ' ' + distance);
      path.replaceChildren(...(route || []).map(n => {
        const item = el('li');
        item.append(el('b', '#' + (n + 1)), recordLink(n), el('small', clock(times[n]) + ' UTC'));
        return item;
      }));
      path.hidden = !count;
    }
    pick.onchange = () => select(pick.selectedIndex);
    fig.append(control, key, grid, endpoints, lakeCount, text,
      el('h4', 'Could related links alone connect the pages?'),
      el('p', 'Try the last entry, then a longer route. Each uses only related records seen under this name during the full window.', 'guide'),
      stats, label, choices, detail, path,
      el('p', 'We find a shortest route by moving to a linked page in the same or a later group. We cannot tell the order within a group or which links a program followed.', 'guide'));
    select(size - 1);
    sequenceControl(fig, control, minutes, draw);
    return fig;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {released, band, cumulative, waves, sequence, routes};
    return;
  }
  const cache = new Map();
  function load(url) {
    if (!cache.has(url)) {
      const request = fetch(url, {credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'})
        .then(response => {
          if (!response.ok) throw Error();
          return response.json();
        }).catch(error => { cache.delete(url); throw error; });
      cache.set(url, request);
    }
    return cache.get(url);
  }
  async function mount(root) {
    const id = root.dataset.fieldCase;
    const url = new URL(root.dataset.fieldSrc || '../../data/patterns.json', document.baseURI);
    root.replaceChildren(el('p', 'Loading the released chart…', 'guide'));
    try {
      const data = await load(url.href);
      const c = released(data, id);
      if (!c) throw Error();
      let chart;
      switch (id.slice(c.day.length + 1)) {
        case 'shapbot': chart = sitemap(c); break;
        case 'riverbot': chart = rhythm(c); break;
        case 'planet-papers': chart = papers(c); break;
        case 'airport-gap':
        case 'ix-ledger':
        case 'sitemap-clock':
        case 'browser-tasks': {
          const {renderWatch} = await import('./watch-charts.mjs');
          renderWatch(root, c);
          return;
        }
        case 'seranking-errors':
        case 'mj12bot':
        case 'ahrefsbot':
        case 'keenable-redirects': {
          const {renderStudy} = await import('./study-charts.mjs');
          renderStudy(root, c);
          return;
        }
        case 'meta-webindexer':
        case 'seranking':
        case 'baiduspider': {
          const {renderRhythm} = await import('./rhythm-charts.mjs');
          renderRhythm(root, c);
          return;
        }
        case 'perplexitybot':
          chart = lakes(c, await load(new URL('manitoba-records.json', url).href));
          break;
        default: throw Error();
      }
      root.replaceChildren(chart);
    } catch {
      cache.delete(url.href);
      root.replaceChildren(el('p', 'The chart is unavailable. The case summary above is still readable.'),
        button('Retry chart', () => mount(root)));
    }
  }
  const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
    for (const item of entries) {
      if (!item.isIntersecting) continue;
      observer.unobserve(item.target);
      mount(item.target);
    }
  }, {rootMargin:'180px'});
  for (const root of document.querySelectorAll('[data-field-case]')) {
    if (observer) observer.observe(root);
    else mount(root);
  }
})();
