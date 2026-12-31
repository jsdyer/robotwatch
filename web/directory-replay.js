// The table is in the HTML. Fetch only this case's approved positions, and
// only when the reader opens it. Times mark grouped observations.
(() => {
  'use strict';
  const number = value => value.toLocaleString('en-CA');
  const clock = minute => [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, '0')).join(':');
  const colours = ['#7be6ca', '#ffc95d', '#8b84bc', '#724255'];
  function context(canvas, height) {
    const width = canvas.clientWidth;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.style.height = height + 'px';
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const brush = canvas.getContext('2d');
    brush.scale(scale, scale);
    return brush;
  }

  function prepare(tool, bot) {
    const listed = new Set(tool.map || []);
    const slots = Array.from({length:tool.n}, (_, i) => ({listed:!tool.map || listed.has(i)}));
    const groups = new Map();
    for (const [minute, position] of tool.c[bot].first) {
      slots[position].minute = minute;
      groups.set(minute, (groups.get(minute) || 0) + 1);
    }
    const minutes = [...groups.keys()];
    const largest = minutes.reduce((best, m) => groups.get(m) > groups.get(best) ? m : best, minutes[0]);
    const gaps = slots.flatMap((slot, i) => tool.map && slot.listed && slot.minute == null &&
      slots[i - 1]?.minute && slots[i + 1]?.minute ? [i] : []);
    return {slots, gaps, size:tool.map ? listed.size : tool.n, groups, minutes, largest};
  }

  function mount(root, data) {
    const get = key => root.querySelector('[data-' + key + ']');
    const grid = get('grid'), timeline = get('timeline');
    const select = root.querySelector('select');
    const bots = [...root.querySelectorAll('.directory-choices button')];
    const position = root.querySelector('input[type="number"]');
    const range = root.querySelector('input[type="range"]');
    const start = Number(range.min), end = Number(range.max);
    const play = get('play'), progress = get('progress');
    let bot = 0, state, timer, columns, step;

    function inspect() {
      const i = position.valueAsNumber - 1;
      const slot = state.slots[i];
      if (!slot) {
        get('inspect').textContent = 'Choose a position from 1 to ' + number(state.slots.length) + '.';
        return;
      }
      const status = !state.minutes.length ? 'No replay available' : slot.minute == null ? 'Unseen in this sample' :
        (slot.minute <= range.valueAsNumber ? 'Reached by ' : 'Appears later, by ') + clock(slot.minute) + ' UTC';
      const neighbours = state.gaps.includes(i) && Number(range.value) === end ?
        ' · Both neighbours reached' : '';
      get('inspect').textContent = (slot.listed ? 'In sitemap' : 'Outside sitemap') + ' · ' + status + neighbours;
    }

    function paint() {
      if (!grid.clientWidth) return;
      const {slots, size, groups, minutes, largest} = state;
      const at = range.valueAsNumber;
      const aimHeight = Math.max(145, Math.min(330, slots.length / 13));
      columns = Math.max(12, Math.floor(Math.sqrt(grid.clientWidth * slots.length / aimHeight)));
      step = grid.clientWidth / columns;
      const brush = context(grid, Math.ceil(Math.ceil(slots.length / columns) * step));
      const side = step - Math.max(.4, Math.min(2, step * .16));
      let listed = 0, other = 0;
      slots.forEach((slot, i) => {
        const hit = slot.minute <= at;
        if (hit) slot.listed ? listed++ : other++;
        brush.fillStyle = colours[(hit ? 0 : 2) + (slot.listed ? 0 : 1)];
        brush.fillRect(i % columns * step, Math.floor(i / columns) * step, side, side);
      });
      const selected = position.valueAsNumber - 1;
      if (slots[selected]) {
        const x = selected % columns * step, y = Math.floor(selected / columns) * step;
        brush.strokeStyle = 'white';
        brush.lineWidth = 1.7;
        brush.strokeRect(x - 1, y - 1, side + 2, side + 2);
      }
      const spark = context(timeline, 52);
      const unit = timeline.clientWidth / (end - start + 1);
      for (const [minute, count] of groups) {
        const height = Math.max(2, 49 * count / groups.get(largest));
        spark.fillStyle = minute <= at ? colours[0] : '#9487ac';
        spark.fillRect((minute - start) * unit, 52 - height, Math.max(1, unit), height);
      }
      spark.fillStyle = colours[1];
      spark.fillRect(Math.min(timeline.clientWidth - 2, (at - start) * unit), 0, 2, 52);
      const count = (n, total) => !total ? 'All listed' : !minutes.length ? 'Unavailable' :
        number(n) + ' / ' + number(total);
      get('listed').textContent = count(listed, size);
      get('other').textContent = count(other, slots.length - size);
      const label = bots[bot].textContent;
      const through = 'Through ' + clock(at) + ' UTC';
      const summary = !minutes.length ? 'No released group for ' + label + ' here. Try another name or directory.' :
        label + ' reached ' + number(listed + other) + ' different records.' +
        (groups.has(at) ? ' The group ending at ' + clock(at) + ' adds ' + number(groups.get(at)) + '.' : '');
      get('clock').textContent = through;
      range.setAttribute('aria-valuetext', through);
      grid.setAttribute('aria-label', through + '. ' + summary);
      progress.textContent = summary;
      get('prev').disabled = !minutes.some(m => m < at);
      get('next').disabled = !minutes.some(m => m > at);
      inspect();
    }

    function stop() {
      clearInterval(timer);
      timer = null;
      play.textContent = 'Play';
      progress.setAttribute('aria-live', 'polite');
    }
    function move(minute) {
      stop();
      range.value = minute;
      paint();
    }
    function selectTool() {
      const option = select.selectedOptions[0];
      const tool = data.tools[select.selectedIndex];
      state = prepare(tool, bot);
      get('definition').textContent = option.dataset.note;
      get('source').href = option.dataset.path;
      bots.forEach((button, i) => button.setAttribute('aria-pressed', String(bot === i)));
      get('gap').hidden = state.gaps.length < 10;
      get('gap').textContent = 'Find a gap';
      position.value = 1;
      position.max = tool.n;
      for (const el of [play, range, get('peak'), get('end')]) el.disabled = !state.minutes.length;
      move(end);
    }
    function locate(event) {
      const rect = grid.getBoundingClientRect();
      const column = Math.floor((event.clientX - rect.left) / step);
      const i = Math.floor((event.clientY - rect.top) / step) * columns + column;
      if (i >= 0 && i < state.slots.length) {
        if (position.valueAsNumber === i + 1) return;
        position.value = i + 1;
        paint();
      }
    }
    select.onchange = selectTool;
    bots.forEach((button, i) => { button.onclick = () => { bot = i; selectTool(); }; });
    position.oninput = paint;
    get('gap').onclick = () => {
      position.value = 1 + (state.gaps.find(i => i >= position.valueAsNumber) ?? state.gaps[0]);
      get('gap').textContent = 'Next gap';
      move(end);
    };
    grid.onpointermove = event => {
      if (event.pointerType === 'mouse' && !timer && document.activeElement !== position) locate(event);
    };
    grid.onclick = locate;
    range.oninput = () => move(range.valueAsNumber);
    get('end').onclick = () => move(end);
    get('peak').onclick = () => move(state.largest);
    get('prev').onclick = () => move(state.minutes.filter(m => m < range.valueAsNumber).at(-1));
    get('next').onclick = () => move(state.minutes.find(m => m > range.valueAsNumber));
    play.onclick = () => {
      if (timer) return stop();
      const {minutes} = state;
      if (range.valueAsNumber >= minutes.at(-1)) range.value = minutes[0];
      progress.setAttribute('aria-live', 'off');
      play.textContent = 'Pause';
      paint();
      timer = setInterval(() => {
        const next = minutes.find(m => m > range.valueAsNumber);
        if (next == null) return stop();
        range.value = next;
        if (next === minutes.at(-1)) stop();
        paint();
      }, 530);
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('beforeprint', stop);
    root.querySelector('figure').hidden = false;
    selectTool();
    // Painting changes the canvas height. Avoid resizing the observed case
    // during delivery, and ignore height-only changes caused by that paint.
    let lastWidth = grid.clientWidth;
    new ResizeObserver(() => {
      const width = grid.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      if (width) requestAnimationFrame(paint);
      else stop();
    }).observe(root);
  }

  async function load(root) {
    const status = root.querySelector('[data-load-status]');
    try {
      const response = await fetch(root.dataset.comparison, {redirect:'error', credentials:'omit'});
      if (!response.ok) throw Error();
      const data = await response.json();
      const options = [...root.querySelectorAll('option')];
      if (data.day !== '2026-12-25' || data.tools.length !== options.length ||
          options.some((option, i) => data.tools[i].slug !== option.value)) throw Error();
      mount(root, data);
    } catch {
      root.querySelector('figure').hidden = true;
      status.hidden = false;
      status.textContent = 'The replay could not load. You can still compare the counts in the table below.';
    }
  }

  for (const root of document.querySelectorAll('[data-comparison]')) {
    const study = root.closest('.study');
    if (!study) {
      load(root);
      continue;
    }
    // The archive reader reparents studies while loading the catalogue.
    // Wait for this particular case to be visible, even on a short screen.
    const reader = new ResizeObserver(() => {
      if (root.clientWidth) {
        reader.disconnect();
        load(root);
      }
    });
    reader.observe(root);
  }
})();
