// Shared by Robot Watch and Admin. The caller supplies a reviewed projection.
// Stay within the supplied element. No queries, timers or persistent state.
const fmt = value => value.toLocaleString('en-CA');
const sum = items => items.reduce((total, n) => total + n, 0);
function percent(part, whole) {
  if (!whole) return 'No total';
  const share = 100 * part / whole;
  if (part && share < 0.1) return '<0.1%';
  if (part < whole && share > 99.9) return '>99.9%';
  return share.toLocaleString('en-CA', { maximumFractionDigits: 1 }) + '%';
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = 'wc-' + cls;
  return node;
}
function row(label, value, cls = 'pair') {
  const wrap = el('div', null, cls);
  wrap.append(el('span', label), el('b', value));
  return wrap;
}
function status() {
  const note = el('div', null, 'result');
  note.setAttribute('role', 'status');
  note.setAttribute('aria-atomic', 'true');
  return note;
}
function choices(label, labels, update) {
  const group = el('div', null, 'modes');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = labels.map((value, i) => {
    const b = el('button', value);
    b.type = 'button';
    b.onclick = () => select(i);
    b.onkeydown = event => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: labels.length - 1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      const index = (next + labels.length) % labels.length;
      buttons[index].focus();
      select(index);
    };
    return b;
  });
  function select(index) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(index === i)));
    update(index);
  }
  group.append(...buttons);
  select(0);
  return group;
}
function bar(value, max, cls) {
  const track = el('div', null, 'track');
  track.setAttribute('aria-hidden', 'true');
  const fill = el('i', null, cls);
  fill.style.width = (max ? 100 * value / max : 0) + '%';
  track.append(fill);
  return track;
}

// Sizes of the fixed reference directories in the December 25 study. Counts
// come only from the approved case. Null marks a withheld observation.
const directories = new Map([
  ['flightweather', ['Flight Weather', 489, 2880]],
  ['lakeprofiles', ['Lake Profiles', 2527, 192]],
  ['gamblingregulatorwatch', ['Gambling Regulator Watch', 186, 4217]]
]);
const tools = new Map([['ix-ledger', 'IX Ledger'], ['openseed', 'OpenSeed'], ['importtrail', 'Import Trail']]);
const nameOf = id => tools.get(id) || id;
const shortDay = day => new Date(day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const label = count => count == null ? 'Withheld' : fmt(count);
const chronological = (a, b) => a.day.localeCompare(b.day);
function measured(heading, n, size, colour) {
  const part = el('div', null, 'measure');
  const withheld = n == null || size == null;
  part.append(row(heading, withheld ? 'Withheld' : percent(n, size)));
  if (withheld) part.append(el('div', null, 'hidden-value'));
  else part.append(bar(n, size, colour));
  part.append(el('div', label(n) + ' of ' + label(size), 'count'));
  return part;
}
function outside(fig, c) {
  const ids = [...directories.keys()].filter(id => c.rows.some(r => r.tool === id));
  const dates = [...new Set(c.rows.filter(r => r.family !== 'MirendilBot').map(r => r.day))].sort().reverse();
  let day = dates[0], tool = ids[0];
  const box = status();
  function draw() {
    const [, listed, unlisted] = directories.get(tool);
    const list = c.rows.filter(r => r.tool === tool && (r.family === 'MirendilBot' || r.day === day));
    const grid = el('div', null, 'grid');
    for (const r of list.sort(chronological)) {
      const card = el('div', null, 'card');
      const period = r.day === c.day ? ' · through ' + c.until.slice(11, 16) + ' UTC' :
        r.family === 'MirendilBot' ? ' UTC · partial day' : ' UTC';
      card.append(el('b', r.family === 'SERankingBacklinksBot' ? 'SE Ranking' : r.family, 'name'),
        el('div', r.day + period, 'period'),
        measured('In sitemap', r.listed, listed), measured('Outside sitemap', r.unlisted, unlisted, 'gold'));
      grid.append(card);
    }
    box.replaceChildren(grid);
  }
  fig.append(el('p', 'Compare distinct records reached in each directory. Change the date for SE Ranking to see how its coverage shifted.'),
    choices('Choose a directory', ids.map(id => directories.get(id)[0]), i => { tool = ids[i]; draw(); }),
    el('b', 'SE Ranking visit', 'label'),
    choices('SE Ranking visit', dates.map(shortDay), i => { day = dates[i]; draw(); }), box,
    el('p', 'Each bar shows the share of that group with a successful GET. Gold marks records outside the reference sitemap. ' +
      'The directory and sitemap are fixed at 25 December 2026. We cannot tell where a crawler found a link.'));
}

function focus(fig, c) {
  const tool = nameOf(c.tool);
  const scopes = [
    ['All ' + c.family + ' requests', 'familyTotal'],
    ['All ' + tool + ' requests', 'toolTotal'],
    ['All site requests', 'site']
  ];
  const box = status();
  const modes = choices('Compare against', scopes.map(([name]) => name), i => {
    const [name, key] = scopes[i];
    const grid = el('div', null, 'grid');
    for (const d of [...c.days].sort(chronological)) {
      const card = el('div', null, 'card');
      card.append(el('b', d.day + ' UTC', 'name'), el('strong', label(d.paired), 'big'),
        el('div', c.family + ' requests to ' + tool, 'period'),
        measured('Share of ' + name.replace(/^All /, 'all '), d.paired, d[key]),
        row('Filtered opens at ' + tool, label(d.opens), 'foot'));
      grid.append(card);
    }
    box.replaceChildren(grid);
  });
  fig.append(el('p', 'Keep the same crawler and tool. Change the total underneath to see what share of traffic went there.'),
    modes, box,
    el('p', 'HTTP requests include files and repeat visits. Query strings are unavailable. Filtered opens come from the separate JavaScript counter and exclude detected automation, reloads and unknown navigation.'));
}

const stamp = p => Date.parse(p.day) / 1000 + p.start;
const two = n => String(n).padStart(2, '0');
const time = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(two).join(':');
const position = (second, radius) => {
  const angle = second * Math.PI / 43200;
  return [144 + Math.sin(angle) * radius, 144 - Math.cos(angle) * radius];
};
function svg(tag, attrs, text) {
  const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
  if (text != null) shape.textContent = text;
  return shape;
}

// One rotation per UTC date. Keep dates on separate rings to expose repeated
// times. A native range gives keyboard and screen reader users the same data.
function clockFace(dates, until, list, select) {
  const face = svg('svg', { viewBox: '0 0 288 288', class: 'wc-face', 'aria-hidden': true });
  const radius = i => 101 - i * 26;
  dates.forEach((day, i) => {
    const covered = Math.min(1, (Date.parse(until) - Date.parse(day)) / 86400000);
    const ring = { cx: 144, cy: 144, r: radius(i), fill: 'none' };
    face.append(svg('circle', { ...ring, stroke: '#657896', 'stroke-dasharray': '3 5' }),
      svg('circle', { ...ring, stroke: '#8498ba', 'stroke-width': 2, pathLength: 1,
        'stroke-dasharray': covered + ' 1', transform: 'rotate(-90 144 144)' }));
  });
  for (let h = 0; h < 24; h++) {
    const [x, y] = position(h * 3600, 114);
    face.append(svg('circle', { cx: x, cy: y, r: h % 3 ? 1 : 2, fill: '#afc3e2' }));
    if (h % 3 === 0) {
      const [tx, ty] = position(h * 3600, 130);
      face.append(svg('text', { x: tx, y: ty }, two(h)));
    }
  }
  const points = list.map(p => position(p.start, radius(dates.indexOf(p.day))));
  for (const [cx, cy] of points) face.append(svg('circle', { cx, cy, r: 6, class: 'wc-dot' }));
  face.onclick = e => {
    const box = face.getBoundingClientRect();
    const tx = (e.clientX - box.left) * 288 / box.width;
    const ty = (e.clientY - box.top) * 288 / box.height;
    const distances = points.map(([x, y]) => Math.hypot(x - tx, y - ty));
    const nearest = Math.min(...distances);
    if (nearest <= 18) select(distances.indexOf(nearest));
  };
  const marker = svg('circle', { r: 9, class: 'wc-current' });
  const date = svg('text', { x: 144, y: 127 });
  const start = svg('text', { x: 144, y: 148, class: 'wc-time' });
  face.append(marker, date, start, svg('text', { x: 144, y: 169 }, 'UTC'));
  return { face, mark(i) {
    marker.setAttribute('cx', points[i][0]);
    marker.setAttribute('cy', points[i][1]);
    date.textContent = shortDay(list[i].day);
    start.textContent = time(list[i].start);
  } };
}
function clock(fig, c) {
  const ordered = [...c.passes].sort((a, b) => stamp(a) - stamp(b));
  const dates = [...new Set(ordered.map(p => p.day))];
  const families = [...new Set(ordered.map(p => p.family))];
  const box = el('div', null, 'clock');
  const guide = el('p');
  const controls = choices('Crawler name', families, i => {
    const list = ordered.filter(p => p.family === families[i]);
    const slider = el('input');
    slider.type = 'range';
    slider.min = 1;
    slider.max = list.length;
    slider.setAttribute('aria-label', 'Sitemap pass');
    const info = status();
    const read = el('div', null, 'detail');
    const dial = clockFace(dates, c.until, list, show);
    function show(index) {
      const pass = list[index];
      const gap = index ? time(stamp(pass) - stamp(list[index - 1])) : 'First in this view';
      const count = 'Pass ' + (index + 1) + ' of ' + list.length;
      const when = pass.day + ' · ' + time(pass.start) + ' UTC';
      slider.value = index + 1;
      slider.setAttribute('aria-valuetext', count + ' · ' + when);
      dial.mark(index);
      info.replaceChildren(el('b', count, 'name'), el('div', when, 'period'),
        row('Since previous start', gap), row('Duration', fmt(pass.duration) + ' s'),
        row('Distinct child sitemaps', fmt(pass.seen)),
        row('In the final second', nameOf(pass.finish)),
        el('p', pass.tied ? 'Several sitemaps shared that second. Their order is unknown.'
          : 'Only this sitemap appeared in that final second.'));
    }
    read.append(info, slider);
    box.replaceChildren(dial.face, read);
    const rings = dates.map((day, i) => (i === 0 ? 'Outer ring' : 'Inner ring') + ' · ' + day).join(' — ');
    guide.textContent = rings + '. Dashes show time after ' + c.until.slice(11, 16) + ' UTC on the final day.';
    show(Math.min(1, list.length - 1));
    slider.oninput = () => show(slider.valueAsNumber - 1);
  });
  fig.append(el('p', 'Tap a dot or move the slider. One turn is 24 hours. Each dot marks a root sitemap request that began a pass.'),
    controls, box, guide, el('p', 'Times and gaps use hours, minutes and seconds. Each pass reached at least 20 distinct child sitemaps before more than two minutes of sitemap silence.'));
}

function bytes(n) {
  const [unit, size] = n >= 1e9 ? ['GB', 1e9] : n >= 1e6 ? ['MB', 1e6] : n >= 1e3 ? ['kB', 1e3] : ['B', 1];
  return (n / size).toLocaleString('en-CA', { maximumFractionDigits: 2 }) + ' ' + unit;
}
function jobSeries(days, metric) {
  const names = [...new Set(days.flatMap(d => d.jobs.map(j => j.job)))];
  const series = names.map(job => ({
    job, points: days.map(d => d.jobs.find(j => j.job === job)?.[metric])
  }));
  const sums = days.map(d => sum(d.jobs.map(j => j[metric])));
  const peak = Math.max(...series.flatMap(s => s.points).filter(n => n != null));
  return { series, sums, peak };
}
// Each mark uses the real UTC start and end. The independent timing query
// can sample differently, so these periods never supply the daily totals.
function windows(box, c) {
  const spans = [...c.windows].sort((a, b) => a.start - b.start);
  const peak = Math.max(...spans.map(s => s.requests));
  const plot = el('div', null, 'hours');
  plot.setAttribute('aria-hidden', 'true');
  const bars = spans.map(s => {
    const mark = el('i');
    mark.style.left = s.start / 1440 * 100 + '%';
    mark.style.width = (s.end - s.start) / 1440 * 100 + '%';
    mark.style.height = s.requests / peak * 100 + '%';
    return mark;
  });
  plot.append(...bars);
  const ticks = el('div', null, 'ticks');
  ticks.append(...['00', '06', '12', '18', '24'].map(h => el('span', h)));
  const details = status();
  const slider = el('input');
  slider.type = 'range';
  slider.min = 1;
  slider.max = spans.length;
  slider.setAttribute('aria-label', 'Browser task window');
  function show(i) {
    bars.forEach((bar, j) => bar.classList.toggle('wc-selected', j === i));
    const s = spans[i];
    const title = 'Window ' + (i + 1) + ' of ' + spans.length;
    const period = time(s.start * 60).slice(0, 5) + ' to ' + time(s.end * 60).slice(0, 5) + ' UTC';
    slider.value = i + 1;
    slider.setAttribute('aria-valuetext', title + ' · ' + period);
    details.replaceChildren(el('b', title + ' · ' + period, 'name'),
      row('Browser task requests', fmt(s.requests)),
      row('Window length', fmt(s.end - s.start) + ' min'),
      row('Mean per minute', fmt(Math.round(s.requests / (s.end - s.start)))));
  }
  plot.onclick = e => {
    const rect = plot.getBoundingClientRect();
    const at = 1440 * (e.clientX - rect.left) / rect.width;
    const distance = spans.map(s => Math.max(s.start - at, 0, at - s.end));
    show(distance.indexOf(Math.min(...distance)));
  };
  slider.oninput = () => show(slider.valueAsNumber - 1);
  box.replaceChildren(row('Browser tasks · ' + c.day + ' UTC', '0 to ' + fmt(peak) + ' requests'),
    plot, ticks, el('p', 'Tap a bar or move the slider. Each bar spans one window. Its height shows total requests in that window.'),
    slider, details,
    el('p', 'More than a minute of quiet separates windows. Several runs can overlap in one window. A separate timing sample means these counts may differ from the daily total.'));
  show(spans.findIndex(s => s.requests === peak));
}
function checks(fig, c) {
  const days = [...c.days].sort(chronological);
  const box = el('div');
  const labels = days.map(d => shortDay(d.day));
  const options = ['Requests', 'Data transfer'];
  if (c.windows?.length) options.push('Time of day');
  const modes = choices('Compare checks by', options, i => {
    if (i === 2) return windows(box, c);
    const { series, sums, peak } = jobSeries(days, i ? 'bytes' : 'requests');
    const value = i ? bytes : fmt;
    const header = row('Scale for each bar', '0 to ' + value(peak));
    const details = status();
    const rows = series.map(({ job, points }) => {
      const item = el('div', null, 'job');
      item.append(el('b', job));
      points.forEach((point, index) => {
        const line = el('div', null, 'line');
        line.append(el('span', labels[index]),
          point == null ? el('div', null, 'hidden-value') : bar(point, peak, index ? 'gold' : ''),
          el('span', point == null ? 'No value' : value(point)));
        item.append(line);
      });
      return item;
    });
    details.append(el('b', 'CoolCode checks by UTC day', 'name'));
    const tasks = series.find(s => s.job === 'Browser tasks');
    days.forEach((d, index) => {
      const total = sums[index];
      const quantity = value(total) + (i ? '' : ' requests · ' + percent(total, d.site) + ' of site traffic');
      details.append(row(d.day, quantity));
      if (tasks?.points[index] != null) {
        details.append(el('p', 'Browser tasks used ' + percent(tasks.points[index], total) +
          (i ? ' of the data transferred by these checks.' : ' of these requests.')));
      }
    });
    box.replaceChildren(header, ...rows, details);
  });
  fig.append(el('p', 'Compare the files requested by each check with the amount of data returned. A single browser test can request many files.'),
    modes, box, el('p', 'Job labels come from the names reported by our checks. A gigabyte is one billion bytes.'));
}

export function renderWatch(target, c) {
  const [kind, title, draw] = c.rows ? ['outside', 'Which records did the crawler reach?', outside] :
    c.passes ? ['clock', 'A 24-hour clock for sitemap visits', clock] :
    c.tool ? ['focus', 'How much traffic went to one tool?', focus] :
    ['self', 'Which checks generated the traffic?', checks];
  const figure = el('figure');
  figure.className = 'watch-chart';
  figure.dataset.watch = kind;
  figure.append(el('figcaption', title));
  draw(figure, c);
  const note = kind === 'focus' ? ' Small positive counts stay private. Zero opens means none were recorded.' : '';
  figure.append(el('p', 'Cloudflare can sample requests. Names are self-reported.' + note, 'source'));
  target.replaceChildren(figure);
  return () => figure.remove();
}
