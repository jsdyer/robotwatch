// The chart uses the same reviewed, delayed intervals as the static table.
// No fresh data is requested when a reader opens or plays the case.
(() => {
  'use strict';
  const format = n => n.toLocaleString('en-CA');
  const clock = minute => [Math.floor(minute / 60), minute % 60].map(x => String(x).padStart(2, '0')).join(':');
  const svgElement = (type, props) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', type);
    for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
    return el;
  };
  function mount(figure) {
    const bins = JSON.parse(figure.dataset.airportReplay);
    const rows = bins.map(([minute, requests, pages], i) => ({
      time: i ? clock(minute) : clock(minute) + '–' + clock(bins[1][0] - 1),
      requests, pages
    }));
    // The first column has two minutes, so it cannot be a peak minute.
    const peak = rows.reduce((best, row, i) => i && row.requests > rows[best].requests ? i : best, 1);
    const get = key => figure.querySelector('[data-replay-' + key + ']');
    const plot = figure.querySelector('.replay-plot');
    const range = get('range'), play = get('play'), full = get('full');
    const readout = get('readout'), prev = get('prev'), next = get('next');
    const limit = Math.max(...rows.map(row => row.pages.at(-1)));
    let timer, paused = false;

    function draw() {
      const size = full.checked ? Number(figure.dataset.size) : limit;
      get('limit').textContent = format(size);
      get('middle').textContent = format(Math.round((size + 1) / 2));
      plot.replaceChildren(...rows.map(({pages}, i) => {
        const column = svgElement('g', {});
        column.append(svgElement('rect', {x: 100*i/rows.length + '%', y: 0, width: 100/rows.length+'%', height: '100%'}));
        for (const position of pages) {
          // Stable lateral spread solely for legibility within each interval.
          const offset = 0.12 + 0.76 * ((position * 0.61803398875) % 1);
          column.append(svgElement('circle', {
            cx: 100*(i+offset)/rows.length + '%', cy: 2 + 96*(position-1)/(size-1) + '%', r: 1.8
          }));
        }
        return column;
      }));
    }
    function select(i) {
      const {time, requests, pages} = rows[i];
      range.value = i;
      for (let j = 0; j < rows.length; j++) plot.children[j].classList.toggle('chosen', j === i);
      get('time').textContent = time + ' UTC';
      const caption = time + ' UTC · ' + format(requests) + ' requests · ' +
        format(pages.length) + ' different pages · positions ' + format(pages[0]) + ' to ' + format(pages.at(-1));
      range.setAttribute('aria-valuetext', caption);
      readout.textContent = caption;
      prev.disabled = i === 0;
      next.disabled = i === rows.length - 1;
    }
    function pause(resumable) {
      clearInterval(timer);
      timer = null;
      paused = resumable;
      play.textContent = paused ? 'Resume' : 'Play trail';
      readout.setAttribute('aria-live', 'polite');
    }
    function move(i) {
      pause(false);
      select(i);
    }
    play.onclick = () => {
      if (timer) return pause(true);
      readout.setAttribute('aria-live', 'off');
      if (!paused) select(0);
      play.textContent = 'Pause';
      timer = setInterval(() => {
        const i = range.valueAsNumber + 1;
        if (i === rows.length - 1) pause(false);
        select(i);
      }, 1200);
    };
    prev.onclick = () => move(range.valueAsNumber - 1);
    next.onclick = () => move(range.valueAsNumber + 1);
    get('peak').onclick = () => move(peak);
    range.oninput = () => move(range.valueAsNumber);
    full.onchange = () => { draw(); select(range.valueAsNumber); };
    plot.onclick = event => {
      const rect = plot.getBoundingClientRect();
      const i = Math.floor((event.clientX - rect.left) * rows.length / rect.width);
      move(Math.min(rows.length - 1, Math.max(0, i)));
    };
    // The case reader keeps inactive studies in the document.
    const study = figure.closest('.study');
    if (study) new MutationObserver(() => {
      if (study.hidden && timer) pause(true);
    }).observe(study, {attributes:true, attributeFilter:['hidden']});
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && timer) pause(true);
    });
    draw();
    select(peak);
    figure.hidden = false;
  }
  document.querySelectorAll('[data-airport-replay]').forEach(mount);
})();
