"""Build the reader and a durable, independently usable page for each release."""
import json
from html import escape

from refresh import require


def assets(prefix):
    return (f'<link rel="stylesheet" href="{prefix}http-case.css">'
            f'<script type="module" src="{prefix}http-replay.mjs"></script>')


def summary(case):
    """Lead with what made this day stand out. Keep the counts readable offline."""
    total, peak = case['requests'], case['peak']
    top, gap = case['top'], case['gap']
    name = case['family']
    signals = []
    if gap:
        signals.append(f'{gap["unique"]:,} Salmon Lines records returned a 404 at paths missing /series/')
    if 'burst' in case['reasons']:
        signals.append(f'{peak:,} requests in five minutes')
    if 'volume' in case['reasons']:
        signals.append(f'{total:,} requests in one UTC day')
    if 'missing' in case['reasons']:
        signals.append(f'{case["missing"]:,} requests returned a 404')
    if 'redirects' in case['reasons']:
        signals.append(f'{case["redirects"]:,} redirects')
    if top:
        signals.append(f'{top["requests"]:,} requests to /{top["tool"]}/')
    title = 'What happens when a link skips a folder?' if gap else signals[0]
    lead = f'Cloudflare recorded {"an estimated " if case["sampled"] else ""}{total:,} HTTP requests carrying the name {name}.'
    if case['partial']:
        lead += ' Only part of the day is covered.'
    if gap:
        lead += ' Try resolving a relative link on either side of a redirect.'
    elif case['bins'] and any(case['bins']):
        lead += ' Trace the traffic in 15-minute intervals.'
    return title, lead, signals


def render(stage, page, packet, origin, links, study_slugs):
    sections, recent = [], ''
    ordered = sorted(packet['cases'], key=lambda c: (c['day'], bool(c['gap']), c['requests']), reverse=True)
    for case in ordered:
        slug, date, name = case['id'], case['day'], case['family']
        anchor = 'auto-' + slug
        title, lead, signals = summary(case)
        keywords = 'HTTP automatic ' + ' '.join(case['reasons'] + signals)
        if case['gap']:
            keywords += ' salmonlines URL sitemap redirect slash ' + title
        label = f'{name} · {date} UTC'
        heading = f'{name} · <time datetime="{date}">{date} UTC</time>'
        url = origin + 'cases/' + slug + '/'
        chart = f'<div data-http-case="{slug}"><noscript>Enable JavaScript for the interactive chart.</noscript></div>'
        metrics = ' '.join(f'data-{key}="{case[key]}"' for key in ('requests', 'missing', 'redirects') if case[key] is not None)
        sections.append(f"""<section class="box paper study" id="{anchor}" data-auto="http" data-day="{date}" data-name="{name}" data-keywords="{escape(keywords)}" {metrics} aria-labelledby="title-{slug}">
<div class="flex"><p class="eyebrow">{heading}</p><span class="badge">Automatic HTTP case</span></div>
<h3 id="title-{slug}">{title}</h3>
<div class="actions"><a href="./cases/{slug}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print case</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
<p>{lead}</p>{chart}
<p class="quiet"><a href="#http-method">Why this case qualified</a> · <a href="./cases/{slug}/record.json">Case data</a> · <a href="#requests">Explore HTTP requests</a></p>
<p class="print-link">{url}</p></section>""")
        observations = ''.join(f'<li>{s}</li>' for s in signals)
        if case['gap'] and case['gap']['paired'] is not None:
            observations += (f'<li>{case["gap"]["paired"]:,} of the {case["gap"]["unique"]:,} records also returned '
                             'HTTP 200 or 304 under the same name at the listed address that day. The order is unknown.</li>')
        article = f"""<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{label} · {title} · Robot Watch</title>
<meta name="description" content="{escape(lead)}">
<link rel="canonical" href="{url}"><link rel="icon" href="../../favicon.svg">
<link rel="stylesheet" href="../../style.css">{assets('../../')}</head>
<body><main class="study-page box paper">
<a href="../../#{anchor}">Open this case in Robot Watch →</a>
<p class="eyebrow">Automatic HTTP case · {heading}</p>
<h1>{title}</h1><p>{lead}</p>{chart}
<h2>What stood out?</h2><ul>{observations}</ul>
<p>One page can involve many requests. A crawler name can be imitated. These counts alone cannot establish who sent the requests, why, or whether service was disrupted.</p>
<p>Source · CoolCode’s delayed Cloudflare summaries · <a href="./record.json">Case data</a> · <a href="../../#http-method">Detection rules and limits</a></p>
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>"""
        destination = stage / 'cases' / slug
        destination.mkdir(parents=True)
        (destination / 'index.html').write_text(article)
        (destination / 'record.json').write_text(json.dumps(case, separators=(',', ':')) + '\n')
        study_slugs.append(slug)
        links.append(f'<li><a href="./cases/{slug}/">{label} · {title}</a> · Automatic HTTP case</li>')
        if not recent:
            recent = f'<p id="recent-http"><a href="#{anchor}">Latest automatic HTTP case →</a> {label} · {title}</p>'
    if sections:
        page = page.replace('</head>', assets('./') + '</head>')
    for marker, html in [('<!-- automatic HTTP cases -->', '\n'.join(sections)),
                         ('<!-- latest HTTP case -->', recent)]:
        require(page.count(marker) == 1)
        page = page.replace(marker, html)
    return page
