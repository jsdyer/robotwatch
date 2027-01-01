// One renderer for Admin, Robot Watch and Observatory. The caller supplies
// validated aggregates. All controls are local to this figure.
const number = new Intl.NumberFormat('en-CA');
const fmt = n => number.format(n);
const percent = (part, total) => {
  const p = 100 * part / total;
  if (part > 0 && p < .1) return '<0.1%';
  if (part < total && p > 99.9) return '>99.9%';
  return p.toLocaleString('en-CA', { maximumFractionDigits: 1 }) + '%';
};
const pad = n => String(n).padStart(2, '0');
const clock = minute => pad(Math.floor(minute / 60)) + ':' + pad(minute % 60);

function el(tag, cls, text) {
  const item = document.createElement(tag);
  if (cls) item.className = 'hc-' + cls;
  if (text != null) item.textContent = text;
  return item;
}
function pair(cls, a, b) {
  const box = el('div', cls);
  box.append(a, b);
  return box;
}
function button(label, select) {
  const b = el('button', '', label);
  b.type = 'button';
  b.onclick = select;
  return b;
}
function choices(label, items, update) {
  const box = el('div', 'options');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  const buttons = items.map((name, i) => button(name, () => select(i)));
  function select(index) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    update(index);
  }
  box.append(...buttons);
  select(0);
  return box;
}

// Earlier cases may have daily totals only. Give those readers a way to
// explore the scale, without inventing a time series or filling gaps.
function paceDemo(requests) {
  const demo = el('div', 'timeline');
  const answer = el('div', 'value');
  answer.setAttribute('role', 'status');
  const options = choices('Example request rate', ['1 per second', '10 per second', '100 per second'], i => {
    const rate = 10 ** i;
    const seconds = requests / rate;
    const duration = seconds >= 7200 ? (seconds / 3600).toFixed(1) + ' hours' :
      seconds >= 120 ? (seconds / 60).toFixed(1) + ' minutes' : fmt(seconds) + ' seconds';
    answer.textContent = fmt(requests) + ' requests would take about ' + duration + ' at this rate.';
  });
  demo.append(
    el('div', 'title', 'How long could that take?'),
    el('p', '', 'There’s no usable 15-minute chart for this date. Try a hypothetical steady pace to put the total in perspective. The actual pace could vary.'),
    options, answer
  );
  return demo;
}

// The 96 fixed windows have a different resolution from the rolling peak.
// Preserve missing values so a hidden quarter-hour never looks like quiet.
function timeline({ bins, requests }) {
  const chart = el('div', 'timeline');
  const series = Array.isArray(bins) && bins.length === 96 ? bins : [];
  const max = Math.max(0, ...series.filter(n => n != null));
  const covered = series.filter(n => n != null).length;
  if (!max) return paceDemo(requests);
  const peak = series.indexOf(max);
  const graph = el('div', 'graph');
  graph.setAttribute('aria-hidden', 'true');
  const bars = series.map(n => {
    const slot = el('span', n == null ? 'gap' : 'bin');
    if (n > 0) {
      const bar = el('span', 'bar');
      bar.style.height = (100 * n / max) + '%';
      slot.append(bar);
    }
    return slot;
  });
  graph.append(...bars);
  const ticks = el('div', 'ticks');
  ticks.setAttribute('aria-hidden', 'true');
  for (const hour of [0, 6, 12, 18, 24]) ticks.append(el('span', '', pad(hour)));
  const range = el('input', 'time');
  range.type = 'range';
  range.min = 0;
  range.max = 95;
  range.setAttribute('aria-label', 'Inspect a 15-minute interval in UTC');
  const report = el('div', 'reading');
  const time = el('span', 'clock');
  const value = el('span', 'value');
  report.append(time, value);
  let selected;
  function show(index) {
    if (selected != null) bars[selected].classList.remove('hc-selected');
    bars[index].classList.add('hc-selected');
    selected = index;
    const n = series[index];
    range.value = index;
    time.textContent = clock(15 * index) + '–' + clock(15 * (index + 1)) + ' UTC';
    value.textContent = n == null ? 'No published count' :
      fmt(n) + ' requests · ' + percent(n, requests) + ' of total';
    range.setAttribute('aria-valuetext', time.textContent + ', ' + value.textContent);
  }
  range.oninput = () => show(range.valueAsNumber);
  function inspect(index) {
    show(index);
    range.focus({ preventScroll: true });
  }
  graph.onclick = event => {
    const box = graph.getBoundingClientRect();
    inspect(Math.max(0, Math.min(95, Math.floor(96 * (event.clientX - box.left) / box.width))));
  };
  const jump = button('Jump to peak', () => inspect(peak));
  const unavailable = 96 - covered;
  const gaps = unavailable === 1 ? ' One striped interval has no public count.' :
    unavailable ? ' Stripes mark ' + unavailable + ' intervals without published counts. These are gaps, not zeroes.' : '';
  chart.append(
    pair('row', el('div', 'title', 'Requests per 15 minutes'), el('span', 'scale', 'Tallest bar · ' + fmt(max))),
    graph, ticks, range, pair('row', report, jump),
    el('p', '', 'Tap a bar or use the slider. The peak button finds the busiest visible quarter-hour.' + gaps)
  );
  show(peak);
  return chart;
}

function metric(value, label) {
  return pair('metric', el('div', 'number', value), el('div', 'label', label));
}

function overview({ requests, missing, redirects, peak, top }) {
  const box = el('div', 'overview');
  const stats = el('div', 'stats');
  stats.append(metric(fmt(requests), 'HTTP requests'));
  if (peak != null) stats.append(metric(fmt(peak), 'in the busiest 5-minute window'));
  if (top) stats.append(metric(percent(top.requests, requests), 'to /' + top.tool + '/ · ' + fmt(top.requests) + ' requests'));
  box.append(stats);

  // A missing response count can also hide a very small remainder. Do not
  // combine the other categories in a way that labels the remainder a success.
  if (missing == null && redirects == null) {
    box.append(el('p', '', 'Separate 404 and redirect counts are unavailable.'));
    return box;
  }
  const mix = el('div', 'mix');
  const labels = el('div', 'labels');
  let other = requests;
  function segment(kind, label, n) {
    if (n == null) return;
    const part = el('span', kind);
    part.style.width = (100 * n / requests) + '%';
    mix.append(part);
    labels.append(el('span', kind, label + ' · ' + fmt(n) + ' (' + percent(n, requests) + ')'));
    other -= n;
  }
  segment('missing', '404 not found', missing);
  segment('redirect', 'Redirects', redirects);
  if (other) segment('other', 'All other requests', other);
  box.append(mix, labels);
  if (missing == null || redirects == null) {
    box.append(el('p', '', (missing == null ? '404s' : 'Redirects') + ' have no separate count here.'));
  }
  return box;
}

// Use a reserved example host and an invented record number. Resolving a
// relative URL in memory has no side effects and sends no probe requests.
function experiment({ unique, paired }) {
  const lab = el('div', 'lab');
  const link = '../12345-67/';
  const base = '/salmonlines/series/chum';
  const title = el('div', 'title', 'Where did /series/ go?');
  const note = el('p', '', fmt(unique) + ' distinct records in the Salmon Lines sitemap had a 404 at an address missing /series/.' +
    (paired == null ? '' : ' For ' + fmt(paired) + ' of those records, requests under the same name also reached the listed address that day (200 OK or 304 Not Modified).'));
  lab.append(title, note, el('p', '', 'Try one possible explanation with a made-up record. Resolve the same link before or after a redirect adds a final slash.'));
  const source = el('code', 'source');
  const result = el('code', 'result');
  const why = el('p', 'why');
  const steps = el('div', 'steps');
  steps.setAttribute('aria-live', 'polite');
  steps.setAttribute('aria-atomic', 'true');
  const step = (label, code) => pair('step', el('span', 'label', label), code);
  steps.append(step('Starting page', source), step('Relative link', el('code', '', link)), step('Resulting path', result), why);
  const options = choices('When to resolve the link', ['Before redirect', 'After redirect'], i => {
    const path = base + (i ? '/' : '');
    const destination = new URL(link, 'https://example.org' + path);
    source.textContent = path;
    result.textContent = destination.pathname;
    steps.classList.toggle('hc-correct', i === 1);
    why.textContent = i ?
      'The final slash makes chum a folder. Going up one level leaves the record under /series/.' :
      'Without the slash, chum is a page name. The link starts in /series/ and goes up one level, skipping that folder.';
  });
  lab.append(options, steps, el('p', '', 'The link keeps its own final slash here. Removing that slash would take another step. These totals cannot tell us the order of requests or whether one machine sent them.'));
  return lab;
}

export function renderHttpCase(target, caseData) {
  const { day, family, sampled, partial, gap } = caseData;
  const figure = el('figure');
  figure.className = 'http-case';
  figure.append(
    el('figcaption', '', family + ' · ' + day + ' UTC'),
    el('p', 'context', (sampled ? 'Estimates from sampled requests' : 'Recorded requests') +
      (partial ? ' · Partial coverage' : '') + ' · The crawler name is self-reported. Each file request counts, even when no browser opens a page.'),
    overview(caseData)
  );
  if (gap) figure.append(experiment(gap));
  figure.append(timeline(caseData));
  target.replaceChildren(figure);
  return () => figure.remove();
}
