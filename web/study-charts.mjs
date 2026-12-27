// Shared by the case archive and owner view. Input comes from their checked
// projections. No requests, global listeners, persisted state or element IDs.
const fmt = n => n.toLocaleString('en-CA');
const pct = (a, b) => (100 * a / b).toLocaleString('en-CA', { maximumFractionDigits: 1 }) + '%';
const dateTime = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const at = (c, minute) => dateTime(Date.parse(c.from) + minute * 60000);
const clock = (c, minute) => at(c, minute).slice(11);
const duration = n => Math.floor(n / 60) + 'm ' + n % 60 + 's';
const names = new Map(Object.entries({
  salmonlines: 'Salmon Lines', telecompulse: 'Telecom Pulse', carecompass: 'Care Compass',
  importtrail: 'Import Trail', postmarkplaces: 'Postmark Places', terminalpulse: 'Terminal Pulse',
  lobbytrail: 'Lobby Trail', bidwindow: 'Bid Window', 'cancon-atlas': 'CanCon Atlas'
}));
const tool = id => names.get(id) || id;

function node(tag, text, type) {
  const el = document.createElement(tag);
  if (type) el.className = 'sc-' + type;
  if (text != null) el.textContent = text;
  return el;
}
function pair(left, right, type = 'pair') {
  const wrap = node('div', null, type);
  wrap.append(node('b', left), node('span', right));
  return wrap;
}
function status() {
  const box = node('div', null, 'status');
  box.setAttribute('role', 'status');
  box.setAttribute('aria-atomic', 'true');
  return box;
}
function options(heading, items, paint, choose, type = 'choices') {
  const group = node('div', null, type);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', heading);
  const buttons = items.map((item, i) => {
    const button = node('button');
    button.type = 'button';
    paint(button, item, i);
    button.onclick = () => select(i);
    button.onkeydown = e => {
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: items.length - 1 }[e.key];
      if (next == null || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      const index = (next + items.length) % items.length;
      buttons[index].focus();
      select(index);
    };
    return button;
  });
  function select(index) {
    buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(index === i)));
    choose(index);
  }
  group.append(...buttons);
  return { group, buttons, select };
}
function modes(title, labels, onSelect) {
  return options(title, labels, (el, text) => { el.textContent = text; }, onSelect, 'switch');
}

function describeChange(gap, map) {
  if (map) {
    if (gap.jump == null) return ['Unlisted', 'There are no two sitemap positions to compare.'];
    if (gap.jump === 0) return ['Same position', 'Both observations refer to the same sitemap entry.'];
    const n = Math.abs(gap.jump);
    return [(gap.jump > 0 ? '+' : '−') + fmt(n) + (n === 1 ? ' place' : ' places'),
      'The next recorded page sits ' + (gap.jump > 0 ? 'later' : 'earlier') + ' in the published list.'];
  }
  if (gap.adjacent == null) return ['Unknown', 'A path is missing from the list. We cannot tell how many records came between.'];
  return gap.adjacent ? ['Next record', 'Sorting the public paths alphabetically puts these two records side by side.']
    : ['Different position', 'The second path does not immediately follow the first alphabetically.'];
}
function event(label, code, time) {
  const box = node('div', null, 'event');
  if (code >= 400) box.classList.add('sc-error');
  const meaning = { 200: 'OK', 404: 'Page missing', 429: 'Too many requests', 503: 'Unavailable' }[code];
  box.append(node('span', label), node('strong', code + (meaning ? ' · ' + meaning : '')), node('span', time.slice(5)));
  return box;
}
function backoff(fig, c) {
  const total = (Date.parse(c.until) - Date.parse(c.from)) / 60000;
  const maximum = Math.max(1, ...c.bins);
  const plot = node('div', null, 'timeline');
  function block(start, width, type) {
    const mark = node('span', null, type);
    mark.style.left = start * 100 / total + '%';
    mark.style.width = width * 100 / total + '%';
    plot.append(mark);
    return mark;
  }
  // Keep a missing bin visibly distinct from a measured zero.
  c.bins.forEach((count, i) => {
    const mark = block(i * 5, Math.min(5, total - i * 5), count == null ? 'masked' : 'bar');
    if (count != null) mark.style.height = (100 * count / maximum) + '%';
  });
  const bands = c.gaps.map(g => block(g.at, g.quiet, 'pause'));
  plot.setAttribute('aria-hidden', 'true');
  let selected = 0, map = false;
  const readout = status();
  function show() {
    const g = c.gaps[selected];
    bands.forEach((el, i) => el.classList.toggle('sc-active', i === selected));
    const strip = node('div', null, 'sequence');
    strip.append(event('Furthest seen', g.status, at(c, g.at - 1)),
      node('b', fmt(g.quiet) + ' min quiet', 'between'),
      event('First back', 200, at(c, g.at + g.quiet)));
    const [delta, reason] = describeChange(g, map);
    readout.replaceChildren(pair(tool(g.tool), 'Same tool on return', 'heading'), strip,
      pair(map ? 'Sitemap order' : 'Sorted URL', delta, 'answer'),
      node('p', reason + (g.tool === 'importtrail' ? ' This comparison uses the 2023 record pages.' : '')));
  }
  const gaps = options('Explore a quiet interval', c.gaps, (button, g) => {
    button.append(node('span', at(c, g.at).slice(5)), node('b', g.quiet + ' min'), node('span', 'After ' + g.status));
  }, i => { selected = i; show(); });
  gaps.group.classList.add('sc-gaps');
  const order = modes('Compare record positions', ['Sorted URL', 'Sitemap order'], i => { map = i === 1; show(); });
  plot.onclick = e => {
    const rect = plot.getBoundingClientRect();
    const minute = (e.clientX - rect.left) / rect.width * total;
    const distances = c.gaps.map(g => Math.max(0, g.at - minute, minute - g.at - g.quiet));
    gaps.select(distances.indexOf(Math.min(...distances)));
  };
  fig.append(pair('Observed groups per 5 min', '0 to ' + fmt(maximum)),
    plot, pair(at(c, 0).slice(5), at(c, total).slice(5), 'axis'),
    node('p', 'Select a gap to compare the pages on either side. Gold marks the selected gap. Stripes hide small counts.'),
    gaps.group, order.group, readout,
    node('p', 'Each gap counts fully quiet minutes. The bars show grouped observations before sample weighting. A pause after an error cannot tell us why requests stopped.'));
  gaps.select(0);
  order.select(0);
}

// A single equally spaced column per observation. Compact layouts keep time
// labels on the controls themselves so a selected column never loses its label.
function columns(title, rows, items, fig, setup, detail) {
  let index = 0, mode = 0;
  const legend = pair('', '');
  const box = status();
  const choices = options(title, rows, (button, r) => {
    const stick = node('span', null, 'stick');
    stick.append(node('i'));
    button.append(node('span', ''), stick, node('b', ''));
  }, i => { index = i; showDetail(); });
  choices.group.classList.add('sc-columns');
  function showDetail() { box.replaceChildren(...detail(rows[index], index, mode)); }
  const display = modes('Compare by', items, i => {
    mode = i;
    const { values, labels, times, ceiling, unit } = setup(mode);
    legend.firstChild.textContent = unit;
    legend.lastChild.textContent = '0 to ' + fmt(ceiling) + (ceiling === 100 && labels[0].includes('%') ? '%' : '');
    choices.buttons.forEach((button, j) => {
      button.firstChild.textContent = times[j];
      button.lastChild.textContent = labels[j];
      button.querySelector('i').style.height = 100 * values[j] / ceiling + '%';
    });
    showDetail();
  });
  fig.append(display.group, legend, choices.group, box);
  display.select(0);
  choices.select(0);
}
function batches(fig, c) {
  const rows = c.bursts;
  const counts = rows.map(r => r.count);
  const time = rows.map(r => clock(c, r.at));
  fig.append(node('p', 'Select a burst. Do similar totals hide different destinations? Compare the share sent to a single path.'));
  columns('Explore a burst', rows, ['Requests', 'Busiest path', 'Duration'], fig, mode => {
    const values = rows.map(r => mode === 0 ? r.count : mode === 1 ? 100 * r.top / r.count : r.duration);
    return { values, labels: rows.map((r, i) => mode === 1 ? pct(r.top, r.count) : fmt(values[i])),
      times: time, ceiling: mode === 1 ? 100 : Math.max(...values),
      unit: ['Requests per burst', 'Busiest path share', 'Seconds per burst'][mode] };
  }, (r, i) => [
    pair('Burst ' + (i + 1) + ' · ' + time[i] + ' UTC', duration(r.duration), 'heading'),
    node('p', 'The busiest path was in ' + tool(r.tool) + '. It accounted for ' + fmt(r.top) + ' of ' +
      fmt(r.count) + ' requests (' + pct(r.top, r.count) + ').'),
    pair('Requests across all bursts', fmt(Math.min(...counts)) + ' to ' + fmt(Math.max(...counts)) + ' each', 'answer')
  ]);
  fig.append(node('p', 'A burst ends after more than two minutes of silence. Paths omit query parameters, so separate searches can look identical.'));
}
function cutoff(fig, c) {
  const chart = node('div', null, 'matrix');
  const legend = node('div', null, 'key');
  for (const [type, label] of [['seen', 'Requested'], ['skip', 'No match before stop'], ['last', 'Furthest seen'], ['later', 'Beyond stop']]) {
    legend.append(node('span', label, type));
  }
  const scale = pair('', '', 'axis');
  const slider = node('input');
  slider.type = 'range';
  slider.min = 1;
  slider.setAttribute('aria-label', 'Sitemap position');
  const readout = status();
  let pass;
  function kind(i) {
    return i === pass.last ? 'last' : i > pass.last ? 'later' : pass.missing.includes(i) ? 'skip' : 'seen';
  }
  function inspect(index) {
    slider.value = index;
    chart.querySelector('.sc-active')?.classList.remove('sc-active');
    chart.children[index - 1].classList.add('sc-active');
    const note = { last: 'Furthest child sitemap reached', later: 'Beyond the observed stop',
      skip: 'No request observed before the stop', seen: 'Request observed' }[kind(index)];
    slider.setAttribute('aria-valuetext', 'Position ' + index + ' · ' + note);
    readout.replaceChildren(pair(clock(c, pass.at) + ' UTC · ' + pass.duration + 's', fmt(pass.seen) + ' of ' + fmt(pass.size) + ' requested', 'heading'),
      pair('Position ' + fmt(index), note, 'answer'), node('p', 'The highest position observed was ' +
        fmt(pass.last) + '. That left ' + fmt(pass.size - pass.last) + ' more entries in the index.'));
  }
  slider.oninput = () => inspect(slider.valueAsNumber);
  chart.onclick = e => {
    const index = [...chart.children].indexOf(e.target);
    if (index >= 0) inspect(index + 1);
  };
  chart.setAttribute('aria-hidden', 'true');
  const choices = options('Explore a sitemap pass', c.passes, (button, p, i) => {
    button.append(node('span', 'Pass ' + (i + 1) + ' · ' + clock(c, p.at)), node('b', 'Stop at ' + p.last));
  }, i => {
    pass = c.passes[i];
    slider.max = pass.size;
    scale.firstChild.textContent = 'First entry';
    scale.lastChild.textContent = 'Entry ' + fmt(pass.size);
    chart.replaceChildren(...Array.from({ length: pass.size }, (_, j) => node('i', null, kind(j + 1))));
    inspect(pass.last);
  });
  choices.group.classList.add('sc-passes');
  fig.append(node('p', 'Choose a pass, then tap a tile or move the slider. Each tile is one child sitemap. Read left to right, then down. Requests in the same second can tie. The outlined tile marks the highest index position reached.'),
    choices.group, legend, chart, scale, slider, readout,
    node('p', 'The list can change between visits. A repeated stopping point alone cannot establish a request limit.'));
  choices.select(0);
}
function redirect(fig, c) {
  const rows = c.groups;
  const total = rows.reduce((sum, r) => sum + r.redirects, 0);
  const paired = rows.reduce((sum, r) => sum + r.paired, 0);
  fig.append(pair('Redirects with a matching GET', fmt(paired) + ' of ' + fmt(total) + ' · ' + pct(paired, total)),
    node('p', 'A page redirects. The same name requests the path with a final slash in the same second or the next two, and gets a 200 response. That is one possible pair.'));
  columns('Explore a time interval', rows, ['Redirects', 'Pair rate'], fig, mode => {
    const values = rows.map(r => mode ? 100 * r.paired / r.redirects : r.redirects);
    return { values, labels: rows.map(r => mode ? pct(r.paired, r.redirects) : fmt(r.redirects)),
      times: rows.map(r => clock(c, r.at)), ceiling: mode ? 100 : Math.max(...values),
      unit: mode ? 'Share with a match' : 'Redirects per interval' };
  }, r => [
    pair(clock(c, r.at) + ' to ' + clock(c, r.until) + ' UTC', (r.until - r.at) + ' min', 'heading'),
    node('p', fmt(r.paired) + ' of ' + fmt(r.redirects) + ' redirects had a match (' + pct(r.paired, r.redirects) + ').'),
    pair('HTTP requests in these pairs', fmt(r.paired * 2), 'answer')
  ]);
  fig.append(node('p', 'Select an interval to inspect its totals. The timestamp marks the start. A shared name and timing cannot prove the same client followed a redirect.'));
}

export function renderStudy(root, c) {
  const [kind, title, draw] = c.gaps ? ['backoff', 'What came after the pause?', backoff] :
    c.bursts ? ['batches', 'Compare the bursts', batches] :
      c.passes ? ['cutoff', 'Where did each pass stop?', cutoff] :
        ['redirect', 'Two requests for one destination?', redirect];
  const fig = node('figure');
  fig.className = 'study-chart';
  fig.dataset.study = kind;
  fig.append(node('figcaption', title), node('p', at(c, 0) + ' to ' + dateTime(c.until) + ' UTC · End exclusive', 'period'));
  draw(fig, c);
  fig.append(node('p', 'Cloudflare can sample requests. Crawler names are self-reported.', 'source'));
  root.replaceChildren(fig);
  return () => fig.remove();
}
