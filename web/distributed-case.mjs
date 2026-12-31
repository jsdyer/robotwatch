// The private monitor supplies its own presentation of the finer observations.
// Public callers must validate the whole delayed release before rendering it.
const valid = ok => { if (!ok) throw Error('Invalid distributed case') }
const fields = (row, keys) => valid(row && typeof row === 'object' && !Array.isArray(row) &&
  Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row, k)))
const blocked = new Set(['site', 'robotwatch', 'noticeguide', 'pwncheck-kanon'])
const group = n => Number.isSafeInteger(n) && n >= 10
const iso = ms => new Date(ms).toISOString().slice(0, 10)

export function releasedCases(packet, now = Date.now()) {
  fields(packet, ['version', 'cases'])
  valid(packet.version === 1 && Array.isArray(packet.cases))
  const seen = new Set()
  for (const row of packet.cases) {
    fields(row, ['day', 'opens', 'networks', 'tools', 'bins'])
    const {day, opens, networks, tools, bins} = row
    valid(typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && day >= '2026-12-25' &&
      day <= iso(now - 2 * 86400000) && iso(Date.parse(day)) === day && !seen.has(day))
    seen.add(day)
    valid(group(opens) && opens >= 60 && group(networks) && networks >= 30 && networks <= opens)
    valid(Array.isArray(tools) && Array.isArray(bins) && bins.length === 24)
    const names = new Set()
    let byHour = 0, byTool = 0
    for (const value of bins) {
      valid(value === null || value === 0 || group(value))
      byHour += value ?? 0
    }
    for (const item of tools) {
      fields(item, ['tool', 'opens'])
      const slug = item.tool
      valid(typeof slug === 'string' && slug.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
        !blocked.has(slug) && !names.has(slug) && group(item.opens))
      names.add(slug)
      byTool += item.opens
    }
    valid((byTool === opens || group(opens - byTool)) &&
      (byHour === opens || (bins.includes(null) && group(opens - byHour))))
  }
  return packet.cases
}

const fmt = n => n.toLocaleString('en-CA')
function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (cls) node.className = cls
  return node
}
const clock = minute => String(Math.floor(minute / 60)).padStart(2, '0') + ':' +
  String(minute % 60).padStart(2, '0')

export function drawCase(target, row, interval = 60) {
  const {opens, tools, bins} = row
  const figure = el('figure', null, 'dc-chart')
  const choices = el('div', null, 'dc-choices')
  const caption = el('figcaption', fmt(opens) + ' flagged opens across ' + fmt(row.networks) + ' networks')
  const chart = el('div', null, 'dc-bars')
  const note = el('p', null, 'dc-note')
  note.setAttribute('role', 'status')
  const hourly = interval === 60
  const modes = ['By tool', hourly ? 'By hour' : 'By 15 minutes']
  function show(index) {
    const rows = index ? bins.flatMap((n, i) => n === 0 ? [] : [[clock(i * interval), n]]) :
      [...tools].sort((a, b) => b.opens - a.opens).map(x => [x.tool, x.opens])
    const high = rows.reduce((m, [, n]) => Math.max(m, n ?? 0), 1)
    const hidden = opens - rows.reduce((sum, [, n]) => sum + (n ?? 0), 0)
    const basis = index ? (hourly ? 'hour' : '15-minute interval') + ' starting at the time shown in UTC' : 'tool'
    note.textContent = 'Opens per ' + basis + '. ' +
      (index ? 'Zero intervals are omitted. ' : '') +
      (hidden ? fmt(hidden) + ' opens withheld from this breakdown to protect small groups.' : '')
    chart.replaceChildren(...rows.map(([label, n]) => {
      const line = el('div', null, 'dc-line')
      const bar = el('span', null, 'dc-bar')
      bar.setAttribute('aria-hidden', 'true')
      if (n != null) bar.style.setProperty('--dc-width', (n * 100 / high) + '%')
      else bar.classList.add('dc-withheld')
      line.append(el('span', label), bar, el('strong', n == null ? 'Hidden' : fmt(n)))
      return line
    }))
    ;[...choices.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)))
  }
  modes.forEach((name, i) => {
    const button = el('button', name)
    button.type = 'button'
    button.onclick = () => show(i)
    choices.append(button)
  })
  figure.append(caption, choices, note, chart)
  show(tools.length ? 0 : 1)
  target.replaceChildren(figure)
}

export function caseViewer(target, rows, describe, interval = 60) {
  const old = target.querySelector('select')?.value
  const date = el('select')
  const label = el('label', 'Case date · UTC ')
  const chart = el('div')
  const note = el('p')
  for (const row of [...rows].sort((a, b) => b.day.localeCompare(a.day))) {
    date.add(new Option(row.day, row.day))
  }
  if (rows.some(row => row.day === old)) date.value = old
  date.onchange = () => {
    const row = rows.find(r => r.day === date.value)
    note.replaceChildren()
    describe(row, note)
    drawCase(chart, row, interval)
  }
  label.append(date)
  target.replaceChildren(label, note, chart)
  date.onchange()
}
