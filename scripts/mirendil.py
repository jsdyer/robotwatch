"""Build one editorial case from validated, released observations only."""
import json
from html import escape

import comparison

DAY = '2026-12-25'
FAMILY = 'MirendilBot'
SLUG = DAY + '-mirendilbot'
TITLE = 'What did requests labelled MirendilBot ask for?'


def published_case(archive):
    for packet in archive['days']:
        if packet['day'] == DAY:
            for bot in packet['bots']:
                if bot['family'] == FAMILY:
                    return packet, bot
    return None


def tool_chart(tools, names):
    if not tools:
        return '<p>No tool counts were released for this name. That leaves the destinations unknown.</p>'
    rows = sorted(tools, key=lambda row: (-row['requests'], row['tool']))
    peak = rows[0]['requests']
    bars = []
    for row in rows:
        count = row['requests']
        label = escape(names[row['tool']])
        bars.append(f'<li><span>{label}</span><strong>{count:,}</strong>'
                    f'<span class="trail-line" aria-hidden="true"><i style="width:{count/peak:.5%}"></i></span></li>')
    return ('<figure class="trail-chart"><figcaption>HTTP requests per published tool</figcaption>'
            '<ol>' + ''.join(bars) + '</ol>'
            '<p>Bars use the busiest published tool as their scale. A request for a tool’s files also counts. '
            'Up to 30 tools can appear. Small groups and some destinations stay private.</p></figure>')


def compare_airports(study):
    """Show the baseline and only directly comparable public cells."""
    if not study:
        return ''
    snapshot = study['airport']
    release = next((d for d in study['days'] if d['day'] == DAY), None)
    if release is None:
        return ''
    rows = []
    for bot in release['bots']:
        groups = bot['groups']
        if 'listed' not in groups or 'unlisted' not in groups:
            continue
        listed = groups['listed']['distinct']
        total = listed + groups['unlisted']['distinct']
        if total:
            rows.append((bot['family'], listed, total))
    if not any(name == FAMILY for name, _, _ in rows):
        return ''
    rows.sort(key=lambda r: (r[0] != FAMILY, -r[2], r[0]))
    rows.append(('Entire directory', snapshot['listed'], snapshot['listed'] + snapshot['unlisted']))
    bars = []
    for name, listed, total in rows:
        fraction = listed / total
        fill = f'<i style="width:{fraction:.5%}"></i>' if listed else ''
        bars.append(f'<li><span>{escape(name)}</span><strong>{listed:,} of {total:,} · {fraction:.1%}</strong>'
                    f'<span class="trail-line" aria-hidden="true">{fill}</span></li>')
    flags = [label for field, label in (('partial', 'Partial day'), ('sampled', 'Sampled')) if release[field]]
    note = ' · '.join(['December 25 UTC', *flags])
    return (f'<figure class="trail-chart"><figcaption>What share of the airports each crawler reached was in the sitemap?</figcaption>'
            f'<ol>{"".join(bars)}</ol><p>{note}. Each airport counts once per reported name across the available day. '
            'This comparison uses a separate query from the replay. It includes only names with both counts released. '
            'Sampling can miss pages.</p></figure>')


def airport_replay(replay, level, prefix, study):
    """The approved trace joins its first two minutes into one column."""
    def clock(minute):
        return f'{minute // 60:02}:{minute % 60:02}'

    bins = replay['bins']
    positions = {p for _, _, records in bins for p in records}
    # The comparison with the directory, status and sitemap covers only
    # the six minutes beginning four minutes into this observation.
    focus = [row for row in bins if 4 <= row[0] - bins[0][0] < 10]
    records = {p for _, _, pages in focus for p in pages}
    listed = f'{replay["listed"]:,}' if replay['listed'] else 'None'
    rows = []
    for i, (minute, count, pages) in enumerate(bins):
        label = clock(minute)
        if i == 0:
            label += '–' + clock(bins[1][0] - 1)
        rows.append(f'<tr><th scope="row">{label}</th><td>{count:,}</td>'
                    f'<td>{len(pages):,}</td><td>{pages[0]:,}–{pages[-1]:,}</td></tr>')
    # Only the numeric bins and scale reach the chart. Even without the
    # script, the evidence and a complete interval table remain available.
    data = escape(json.dumps(bins, separators=(',', ':')), quote=True)
    return f'''<h{level}>A trail down the airport directory</h{level}>
<p>Picture a robot working its way down <a href="/flightweather/airports/">Flight Weather’s airport directory</a>. Between {clock(bins[0][0])} and {clock(bins[-1][0]+1)} UTC, requests bearing this name reached <b>{len(positions):,} different airport pages</b>. Compare where one column ends with where the next one starts.</p>
<figure class="airport-replay" hidden data-airport-replay="{data}" data-size="{replay['size']}">
<figcaption><b>Directory position ↓</b><span class="mono" data-replay-time></span></figcaption>
<div class="replay-axes">
<div class="replay-scale" aria-hidden="true"><span>1</span><span data-replay-middle></span><span data-replay-limit></span></div>
<div><svg class="replay-plot" role="img" aria-label="Directory positions progress down the list over time. The table below gives the counts and ranges for each interval."></svg>
<div class="replay-times" aria-hidden="true"><span>{clock(bins[0][0])}</span><span>UTC →</span><span>{clock(bins[-1][0])}</span></div></div>
</div>
<div class="replay-controls">
<label>Inspect an interval<input type="range" data-replay-range min="0" max="{len(bins)-1}" step="1"></label>
<div class="replay-buttons">
<button type="button" data-replay-play>Play trail</button>
<button type="button" data-replay-prev>← Earlier</button>
<button type="button" data-replay-next>Later →</button>
<button type="button" data-replay-peak>Busiest minute</button>
</div>
</div>
<div class="replay-readout" data-replay-readout role="status" aria-atomic="true"></div>
<label class="replay-zoom"><input type="checkbox" data-replay-full>Show all {replay['size']:,} directory positions</label>
<p>Each dot marks a different airport page within a column. The first column combines two minutes to protect small counts. Each later column covers one minute. Dots spread sideways for visibility. Select a column or move the slider.</p>
</figure>
<details class="replay-table"><summary>Read the interval counts</summary>
<div class="table-wrap"><table>
<thead><tr><th scope="col">UTC</th><th scope="col">Requests</th><th scope="col">Pages</th><th scope="col">Positions</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table></div>
<p class="quiet small">The replay uses a separate sample of HTTP requests for airport pages. Counts are estimates. Sampling and repeat requests can both make the request count higher than the number of distinct pages. Gaps can indicate skipped pages or missing observations.</p></details>
<h{level}>How did it find closed airports?</h{level}>
<p>Look at the six minutes starting at {clock(focus[0][0])} UTC. We saw <b>{sum(r[1] for r in focus):,} requests</b> for {len(records):,} different airports across {replay['regions']} provinces and territories. Of those airports, <b>{replay['closed']:,} were marked closed</b>.</p>
<p>All {len(records):,} appeared in the directory. <b>{listed} appeared in the <a href="/flightweather/sitemap.xml">sitemap</a></b>, a file that helps crawlers discover pages. On December 25, the directory linked to {replay['size']:,} airports and the sitemap listed just {replay['sitemap']:,}.</p>
<p>Following links in directory order could explain the pattern. We cannot tell where the crawler got its list or the order of requests within a column. <a href="https://github.com/jsdyer/flightweather/blob/main/scripts/airport_pages.py" rel="noreferrer">See how the two lists are built</a>.</p>
<h{level}>Could this have slowed the site down?</h{level}>
<p>Those six minutes averaged <b>{sum(row[1] for row in focus)/360:.1f} requests a second</b>. The busiest minute averaged {max(row[1] for row in bins[1:])/60:.1f} per second. Requests can bunch up within a second, too. To check for disruption, compare sitewide rate-limit responses (429), server errors (5xx) and response times before, during and after a spike. A busy crawler alone doesn’t establish that anyone lost access.</p>
<h{level}>Do other crawlers leave the same gaps?</h{level}>
{compare_airports(study)}
<p>Every listed airport also had a directory link. The sitemap selected open airports with an IATA or ICAO code. That mixes two possible explanations. The crawler might already have known the listed pages, or it might have chosen different kinds of airports. We can’t see its queue.</p>
<p><a href="{prefix}?study-day={DAY}#experiments">Compare the available day with other crawlers</a> and try the same question on 24 HTTP lessons where we control which pages have links and sitemap entries.</p>
<h{level}>Across CoolCode that day</h{level}>'''


def body(packet, bot, names, prefix, level, replay=None, study=None, reviewed=None):
    def count(key):
        return 'Unavailable' if bot.get(key) is None else format(bot[key], ',')
    coverage = 'Partial day' if packet['partial'] else 'Full collection window'
    sampling = 'Sampled estimates' if packet['sampled'] else 'No sampling reported'
    clue = ''
    if replay:
        clue = airport_replay(replay, level, prefix, study)
    elif any(row['tool'] == 'flightweather' for row in bot['tools']):
        clue = f'''<h{level}>How does a crawler find a closed airport?</h{level}>
<p>Try opening <a href="/flightweather/airports/">Flight Weather’s airport directory</a>. On December 25 it linked to 3,369 records, including closed airports. Its <a href="/flightweather/sitemap.xml">sitemap</a> listed just 489 individual airports. A crawler following the links on that one page could find thousands of records missing from the sitemap.</p>
<p>The chart counts requests anywhere in Flight Weather. It cannot tell us which links the crawler followed. <a href="https://github.com/jsdyer/flightweather/blob/main/scripts/airport_pages.py" rel="noreferrer">See how the two lists are built</a>.</p>'''
    lead = ''
    if bot['tools']:
        top = max(bot['tools'], key=lambda row: row['requests'])
        share = top['requests'] / bot['requests']
        lead = f'''<p>Of all requests carrying this name, <b>{share:.1%}</b> went to <b>{escape(names[top["tool"]])}</b> and its files. That was the largest share among the tools shown here.</p>'''
    return f'''<div class="trail">
<p class="trail-note">{coverage} · {sampling}</p>
<p>On December 25, CoolCode recorded <b>{count("requests")} HTTP requests</b> carrying the MirendilBot name.
Each request asked for one thing. Opening a single tool can fetch the page, a script and a data file.</p>
{comparison.render(reviewed, prefix, level) if reviewed else ''}
{clue if replay else ''}
<dl class="trail-stats">
<div><dt>Response bytes</dt><dd>{count("bytes")}</dd></div>
<div><dt>404 responses</dt><dd>{count("missing")}</dd></div>
<div><dt>Watched file requests</dt><dd>{count("large")}</dd></div>
</dl>
<p class="quiet small">A watched file can also return a 404. These counts can overlap. Unavailable figures may be withheld to protect small groups.</p>
{lead}
{tool_chart(bot['tools'],names)}
{clue if not replay else ''}
<h{level}>Who uses this name?</h{level}>
<p><a href="https://crawler.mirendil.dev/bot" rel="noreferrer">Mirendil Research</a> describes a crawler that collects public pages for research and selects material for training AI models. It says it follows site crawl rules, signs its requests and publishes a <a href="https://crawler.mirendil.dev/ips.json" rel="noreferrer">network list</a>.</p>
<h{level}>How did we recognize a name missing from the directory?</h{level}>
<p>A program can introduce itself in a request header called the user agent. <a href="https://github.com/jsdyer/jsdyer.github.io/blob/6f6e85d984a9af2dea99ad4fe89e5e899213dd48/services/cloudflare-edge/labels.mjs#L39-L46" rel="noreferrer">CoolCode’s rule</a> looks for the word <b>MirendilBot</b> after removing web addresses. The December 25 snapshot of Cloudflare’s Radar directory had 2,334 entries and no entry for this name. The directory and the name check work independently.</p>
<p>Anyone can send this name. The public totals carry no signature or network check. They cannot establish who sent the requests, how the pages were used or whether there was an attack.</p>
<h{level}>Would this trigger the burst detector?</h{level}>
<p>The browser detector looks for 100 pageview reports on one tool within five minutes. A crawler can download pages without running that counter. Our <a href="{prefix}#crawler-runs">crawler run detector</a> looks for many different pages under the same name, even when JavaScript never runs.</p>
<p class="quiet small">Source · <a href="{prefix}data/requests.json">Released HTTP archive</a> · December 25, 2026 UTC · MirendilBot.
Each published name and tool needs at least ten requests. <a href="{prefix}#requests">Explore other names and dates</a></p></div>'''


def comparison_assets(prefix):
    return (f'<link rel="stylesheet" href="{prefix}directory-replay.css">'
            f'<script defer src="{prefix}directory-replay.js"></script>')


def render(case, names, origin, replay=None, study=None, reviewed=None):
    packet, bot = case
    if not any(row['tool'] == 'flightweather' for row in bot['tools']):
        replay = None
    title = 'MirendilBot and the trail of closed airports' if replay else TITLE
    label = FAMILY + (' · The airport trail' if replay else '')
    assets = ('<link rel="stylesheet" href="../../replay.css"><script defer src="../../replay.js"></script>'
              if replay else '')
    keywords = ' Flight Weather airport directory closed records replay' if replay else ''
    if reviewed:
        title = 'Two crawlers, nine directories and a trail of gaps'
        label = 'MirendilBot and KeenableBot'
        assets += comparison_assets('../../')
        keywords += ' sitemap comparison ' + ' '.join(t[0] for t in comparison.DIRECTORIES.values())
    heading = '<p class="eyebrow">25 Dec 2026 UTC</p><span class="badge">Sitewide study</span>'
    section = f'''<section class="box paper study" id="mirendilbot" aria-labelledby="mirendil-title"
 data-day="{DAY}" data-name="{label}" data-keywords="HTTP requests crawler tools AI research training 404 watched files{keywords}">
<div class="flex">{heading}</div><h3 id="mirendil-title" tabindex="-1">{title}</h3>
<div class="actions"><a href="./cases/{SLUG}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print study</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
{body(packet, bot, names, './', 4, replay, study, reviewed)}
<p class="print-link">{origin}cases/{SLUG}/</p></section>'''
    article = f'''<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Robot Watch</title>
<meta name="description" content="Explore requests under the MirendilBot name on December 25, 2026. Compare crawler activity in the server records with what a browser pageview counter can see.">
<link rel="canonical" href="{origin}cases/{SLUG}/">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css">{assets}</head>
<body><main class="study-page box paper">
<a href="../../#mirendilbot">Open this case in Robot Watch →</a>
<div class="flex">{heading}</div><h1>{title}</h1>
{body(packet, bot, names, '../../', 2, replay, study, reviewed)}
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>'''
    return section, article
