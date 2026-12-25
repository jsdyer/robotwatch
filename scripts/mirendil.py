"""Build one editorial case from a validated, released HTTP archive only."""
from html import escape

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


def body(packet, bot, names, prefix, level):
    def count(key):
        return 'Unavailable' if bot.get(key) is None else format(bot[key], ',')
    coverage = 'Partial day' if packet['partial'] else 'Full collection window'
    sampling = 'Sampled estimates' if packet['sampled'] else 'No sampling reported'
    clue = ''
    if any(row['tool'] == 'flightweather' for row in bot['tools']):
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
<p>On December 25, CoolCode recorded <b>{count("requests")} HTTP requests</b> carrying this name.
Each request asked for one thing. Opening a single tool can fetch the page, a script and a data file.</p>
<dl class="trail-stats">
<div><dt>Response bytes</dt><dd>{count("bytes")}</dd></div>
<div><dt>404 responses</dt><dd>{count("missing")}</dd></div>
<div><dt>Watched file requests</dt><dd>{count("large")}</dd></div>
</dl>
<p class="quiet small">A watched file can also return a 404. These counts can overlap. Unavailable figures may be withheld to protect small groups.</p>
{lead}
{tool_chart(bot['tools'],names)}
{clue}
<h{level}>Who uses this name?</h{level}>
<p><a href="https://crawler.mirendil.dev/bot" rel="noreferrer">Mirendil Research</a> describes a crawler that collects public pages for research and selects material for training AI models. It says it follows site crawl rules, signs its requests and publishes a <a href="https://crawler.mirendil.dev/ips.json" rel="noreferrer">network list</a>.</p>
<h{level}>How did we recognize a name missing from the directory?</h{level}>
<p>A program can introduce itself in a request header called the user agent. <a href="https://github.com/jsdyer/jsdyer.github.io/blob/6f6e85d984a9af2dea99ad4fe89e5e899213dd48/services/cloudflare-edge/labels.mjs#L39-L46" rel="noreferrer">CoolCode’s rule</a> looks for the word <b>MirendilBot</b> after removing web addresses. The December 25 snapshot of Cloudflare’s Radar directory had 2,334 entries and no entry for this name. The directory and the name check work independently.</p>
<p>Anyone can send this name. The public totals carry no signature or network check. They cannot establish who sent the requests, how the pages were used or whether there was an attack.</p>
<h{level}>Would this trigger the burst detector?</h{level}>
<p>The detector looks for 100 browser pageview reports on one tool within five minutes. A program can download files without running that counter. A daily request count cannot tell us whether a burst occurred.</p>
<p class="quiet small">Source · <a href="{prefix}data/requests.json">Released HTTP archive</a> · December 25, 2026 UTC · MirendilBot.
Each published name and tool needs at least ten requests. <a href="{prefix}#requests">Explore other names and dates</a></p></div>'''


def render(case, names, origin):
    packet, bot = case
    heading = '<p class="eyebrow">25 Dec 2026 UTC</p><span class="badge">Sitewide study</span>'
    section = f'''<section class="box paper study" id="mirendilbot" aria-labelledby="mirendil-title"
 data-day="{DAY}" data-name="{FAMILY}" data-keywords="HTTP requests crawler tools AI research training 404 watched files">
<div class="flex">{heading}</div><h3 id="mirendil-title" tabindex="-1">{TITLE}</h3>
<div class="actions"><a href="./cases/{SLUG}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print study</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
{body(packet, bot, names, './', 4)}
<p class="print-link">{origin}cases/{SLUG}/</p></section>'''
    article = f'''<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{TITLE} · Robot Watch</title><link rel="canonical" href="{origin}cases/{SLUG}/">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css"></head>
<body><main class="study-page box paper">
<a href="../../#mirendilbot">Open this case in Robot Watch →</a>
<div class="flex">{heading}</div><h1>{TITLE}</h1>
{body(packet, bot, names, '../../', 2)}
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>'''
    return section, article
