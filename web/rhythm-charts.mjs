// Shared with CoolCode Admin. The caller supplies an authorized or released case.
// These charts consume reviewed groups only and never request traffic records.
const number = value => value.toLocaleString('en-CA');
const sum = values => values.reduce((total, value) => total + value, 0);
const timeAt = (start, offset) => new Date(Date.parse(start) + offset * 60000).toISOString();
const dateTime = iso => iso.slice(0, 16).replace('T', ' ');
const shortTime = iso => iso.slice(5, 16).replace('T', ' ');
function interval(c, start, end) {
  const first = timeAt(c.from, start), last = timeAt(c.from, end - 1);
  if (start + 1 === end) return shortTime(first);
  return shortTime(first) + '–' + (first.slice(0, 10) === last.slice(0, 10) ? last.slice(11, 16) : shortTime(last));
}

// Some groups span more minutes than others. Normalize both position and rate.
function timeline(c) {
  const groups = c.ends.map((end, i) => {
    const start = c.ends[i - 1] || 0;
    return { start, end, width: end - start, label: interval(c, start, end) };
  });
  const lanes = c.series.map(s => {
    const rates = s.counts.map((value, i) => value / groups[i].width);
    return { ...s, rates, total: sum(s.counts), busy: sum(s.active), scale: Math.ceil(Math.max(...rates)) || 1 };
  });
  return { groups, lanes, scale: Math.max(...lanes.map(l => l.scale)) };
}

function landmarks(lanes, pauses) {
  const [first, second] = lanes;
  const peak = lane => ({ at: lane.peakAt, text: lane.family + ' peak' });
  if (!pauses) return [
    { at: first.gaps[0]?.[0], text: first.family + ' gap' }, peak(first), peak(second)
  ].filter(item => item.at != null);
  return [
    ...first.gaps.filter(([, length]) => length >= 45).map(([at, length], i) =>
      ({ at, text: 'Pause ' + (i + 1) + ' · ' + length + ' min' })),
    peak(first)
  ];
}

function notes(c, lane, { start, end }) {
  const results = [];
  if (start <= lane.peakAt && lane.peakAt < end) {
    results.push(lane.family + ' peaked at ' + number(lane.peak) + ' requests in one minute at ' +
      shortTime(timeAt(c.from, lane.peakAt)) + ' UTC.');
  }
  for (const [at, length] of lane.gaps) {
    if (at < end && at + length > start) {
      const after = at + length;
      const resumed = length > 1 && after < c.ends.at(-1)
        ? ' The next request appeared at ' + timeAt(c.from, after).slice(11, 16) + ' UTC.' : '';
      results.push('No ' + lane.family + ' requests were seen for ' + length + (length === 1 ? ' minute' : ' minutes') +
        ' (' + interval(c, at, after) + ' UTC).' + resumed);
    }
  }
  return results;
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = 'rh-' + cls;
  return node;
}
function button(label, action, accessibleName) {
  const b = el('button', label);
  b.type = 'button';
  b.addEventListener('click', action);
  if (accessibleName) b.setAttribute('aria-label', accessibleName);
  return b;
}
function pair(left, right, cls) {
  const row = el('div', null, cls);
  row.append(el('b', left), el('span', right));
  return row;
}
function controls(label) {
  const row = el('div', null, 'controls');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  return row;
}
function status() {
  const box = el('div', null, 'status');
  box.setAttribute('role', 'status');
  box.setAttribute('aria-atomic', 'true');
  return box;
}

function drawTime(fig, c, pauses) {
  const { groups, lanes, scale } = timeline(c);
  const events = landmarks(lanes, pauses);
  const groupOf = at => groups.findIndex(g => g.end > at);
  let selected = groupOf(events[0].at), zoom = false, shared = false;
  let left, right;

  const jumps = controls('Jump to an observation');
  for (const event of events) {
    jumps.append(button(event.text, () => choose(groupOf(event.at), true)));
  }
  const options = controls('Chart view');
  const zoomButton = button('Zoom in', () => { zoom = !zoom; choose(selected, true); });
  const scaleButton = button('Same scale', () => { shared = !shared; choose(selected, true); });
  options.append(zoomButton, scaleButton);
  const legend = el('div', null, 'legend');
  legend.append(el('b', 'Requests per minute · group average'), el('span', '◆ Peak minute'), el('span', 'No requests seen', 'silence'));
  fig.append(jumps, legend);
  const tracks = lanes.map((lane, i) => {
    const laneBox = el('div', null, 'lane');
    laneBox.dataset.lane = i;
    const header = pair(lane.family, number(lane.total) + ' requests · ' + number(lane.busy) +
      '/' + number(c.ends.at(-1)) + ' min active', 'pair');
    const plot = el('div', null, 'plot');
    plot.setAttribute('aria-hidden', 'true');
    plot.addEventListener('click', e => {
      const rect = plot.getBoundingClientRect();
      const minute = left + (right - left) * (e.clientX - rect.left) / rect.width;
      choose(groupOf(Math.min(right - 1, Math.max(left, minute))));
    });
    const ceiling = el('span', null, 'ceiling');
    const windowMark = el('span', null, 'window');
    laneBox.append(header, plot);
    fig.append(laneBox);
    return { plot, ceiling, windowMark };
  });
  const axis = pair('', '', 'axis');
  const position = el('span');
  axis.firstChild.after(position);
  const slider = el('input');
  slider.type = 'range';
  slider.min = 0;
  slider.max = groups.length - 1;
  slider.step = 1;
  slider.setAttribute('aria-label', 'Select a time group in both charts');
  slider.addEventListener('input', () => choose(Number(slider.value)));
  const step = controls('Select a time group');
  step.classList.add('rh-step');
  const prev = button('←', () => choose(selected - 1), 'Previous time group');
  const next = button('→', () => choose(selected + 1), 'Next time group');
  step.append(prev, slider, next);
  const detail = status();
  fig.append(axis, step, options, detail,
    el('p', 'Tap either plot or step through all groups with the slider. Wider bars cover more minutes. A gap in sampled traffic cannot prove an outage.', 'guide'));

  function place(node, start, end) {
    node.style.left = (Math.max(start, left) - left) / (right - left) * 100 + '%';
    if (end != null) node.style.width = (Math.min(end, right) - Math.max(start, left)) / (right - left) * 100 + '%';
  }

  function draw() {
    // Zoom to whole groups around the chosen observation, retaining both scales.
    const count = zoom ? Math.min(groups.length, 13) : groups.length;
    const begin = Math.max(0, Math.min(groups.length - count, selected - Math.floor(count / 2)));
    left = groups[begin].start;
    right = groups[begin + count - 1].end;
    axis.firstChild.textContent = shortTime(timeAt(c.from, left));
    axis.lastChild.textContent = shortTime(timeAt(c.from, right - 1));
    zoomButton.textContent = zoom ? 'Zoom out' : 'Zoom in';
    scaleButton.setAttribute('aria-pressed', String(shared));
    lanes.forEach((lane, i) => {
      const { plot, ceiling, windowMark } = tracks[i];
      const max = shared ? scale : lane.scale;
      ceiling.textContent = '0–' + max + '/min';
      const shapes = document.createDocumentFragment();
      for (let j = begin; j < begin + count; j++) {
        const bar = el('span', null, 'bar');
        place(bar, groups[j].start, groups[j].end);
        bar.style.height = lane.rates[j] / max * 100 + '%';
        shapes.append(bar);
      }
      for (const [start, length] of lane.gaps) {
        if (start >= right || start + length <= left) continue;
        const gap = el('span', null, 'gap');
        place(gap, start, start + length);
        shapes.append(gap);
      }
      if (lane.peakAt >= left && lane.peakAt < right) {
        const peak = el('span', '◆', 'peak');
        place(peak, lane.peakAt + 0.5);
        shapes.append(peak);
      }
      plot.replaceChildren(shapes, windowMark, ceiling);
    });
  }

  function choose(index, reset = false) {
    selected = index;
    const group = groups[index];
    if (reset || group.start < left || group.end > right) draw();
    slider.value = index;
    position.textContent = 'Group ' + (index + 1) + '/' + groups.length;
    slider.setAttribute('aria-valuetext', group.label + ' UTC');
    prev.disabled = index === 0;
    next.disabled = index === groups.length - 1;
    [...jumps.children].forEach((b, i) => b.setAttribute('aria-pressed', String(index === groupOf(events[i].at))));
    detail.replaceChildren(pair(group.label + ' UTC', group.width + ' min', 'time'));
    lanes.forEach((lane, i) => {
      place(tracks[i].windowMark, group.start, group.end);
      const row = pair(lane.family, number(lane.counts[index]) + ' requests · ' +
        lane.rates[index].toFixed(1) + '/min · ' + lane.active[index] + ' active min', 'pair');
      row.dataset.lane = i;
      detail.append(row);
    });
    const annotations = lanes.flatMap(lane => notes(c, lane, group));
    if (annotations.length) detail.append(el('p', annotations.join(' '), 'annotation'));
  }
  choose(selected, true);
}

function drawFiles(fig, c) {
  const options = controls('Compare file types by');
  const share = button('Share of requests', () => show(true));
  const counts = button('Requests', () => show(false));
  options.append(share, counts);
  const data = status();
  fig.append(options, data, el('p', 'Pages end in / or .html. The render label does not establish that any script ran. Requests include all response codes.', 'guide'));
  function show(bands) {
    share.setAttribute('aria-pressed', String(bands));
    counts.setAttribute('aria-pressed', String(!bands));
    const categories = bands
      ? [['pageBand', 'Page paths'], ['assetBand', 'JSON and scripts']]
      : [['pages', 'Page paths'], ['json', 'JSON files'], ['scripts', 'Scripts (.js and .mjs)']];
    const maximum = bands ? 100 : Math.max(1, ...c.series.flatMap(s => categories.map(([key]) => s[key] ?? 0)));
    data.replaceChildren(el('div', bands
      ? 'Each bar shows a share of all requests under that name. Stripes mark the possible range.'
      : 'Each bar runs from 0 to ' + number(maximum) + ' requests. Small counts are hidden. Other file types are omitted.', 'explain'));
    for (const [key, title] of categories) {
      const box = el('div', null, 'file');
      box.append(el('strong', title));
      c.series.forEach((s, i) => {
        const value = s[key];
        const range = bands && value != null && value < 100;
        const label = value == null ? 'Hidden' : range ? value + ' to <' + (value + 10) + '%' : number(value) + (bands ? '%' : '');
        const row = pair(s.family, label, 'pair');
        row.dataset.lane = i;
        const track = el('div', null, 'meter');
        track.dataset.lane = i;
        if (value != null) {
          const fill = el('span');
          fill.style.width = value / maximum * 100 + '%';
          track.append(fill);
          if (range) track.append(el('span', null, 'band'));
        } else track.classList.add('rh-hidden');
        box.append(row, track);
      });
      data.append(box);
    }
  }
  show(true);
}

export function renderRhythm(root, c) {
  const files = c.id.endsWith('-baiduspider'), pauses = c.id.endsWith('-seranking');
  const fig = document.createElement('figure');
  fig.className = 'rhythm-chart';
  const title = files ? 'Two names, different file types' : pauses ? 'When did the requests stop?' : 'How steady was each crawler?';
  fig.append(el('figcaption', title),
    el('p', dateTime(c.from) + ' through ' + dateTime(timeAt(c.until, -1)) + ' UTC', 'period'),
    el('p', 'Estimates from sampled Cloudflare traffic. Crawler names are self-reported.', 'guide'));
  if (files) drawFiles(fig, c);
  else drawTime(fig, c, pauses);
  root.replaceChildren(fig);
  return () => fig.remove();
}
