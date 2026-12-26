"""Render reviewed editorial studies as casebook and standalone pages."""
from datetime import datetime, timedelta
from pathlib import Path

from patterns import COMPARISONS
from refresh import require

# Only the builder imports this file. The rows come exclusively from a
# successful release check. The source template contains no saved observations.
TITLES = {
    'shapbot': ('ShapBot', 'Did a sitemap shape this crawl?', 'Lake Profiles stocking directories 404s redirects'),
    'perplexitybot': ('PerplexityBot', 'Why stop at the provincial border?',
                      'Lake Profiles stocking Manitoba Ontario records links Adair Dam 44 Trout Pond'),
    'riverbot': ('RiverBot', 'Can you set a clock by a crawler?', 'robots.txt intervals rhythm request waves'),
    'planet-papers': ('GPTBot and OAI-SearchBot', 'Same sky, different routes',
                      'Planet Papers tool homepage astronomy catalogue records JSON'),
    'meta-webindexer': ('meta-webindexer and SemrushBot', 'Does a busy crawler ever sleep?',
                        'nearly continuous requests coverage activity rates gaps rhythm'),
    'seranking': ('SERankingBacklinksBot', 'How long is a crawler’s coffee break?',
                  'meta-webindexer similar pauses gaps silence rhythm intervals'),
    'baiduspider': ('Baiduspider and Baiduspider-render', 'Who asked for the second half of the page?',
                    'pages and files JSON scripts JavaScript HTML assets rendering'),
}


def comparison(case, key):
    first, second = case['series']
    start, stop = (datetime.fromisoformat(case[field].replace('Z', '+00:00')) for field in ('from', 'until'))
    last = stop - timedelta(minutes=1)
    window = f'<p class="quiet">From {start:%Y-%m-%d %H:%M} through {last:%Y-%m-%d %H:%M} UTC · All response codes</p>'
    if key == 'meta-webindexer':
        minutes = case['ends'][-1]
        return (f'<p>Requests under meta-webindexer appeared in <b>{sum(first["active"]):,} of {minutes:,} minutes</b>. '
                f'SemrushBot appeared in <b>{sum(second["active"]):,}</b>. How much traffic did each name need '
                'to keep up that pace?</p>' + window,
                f'<p>At their busiest, the two names reached an estimated {first["peak"]:,} and '
                f'{second["peak"]:,} requests in a minute respectively. Both a single request and a burst '
                'count as one active minute. Choose “Same scale” to compare the rates directly.</p>'
                '<p>Several computers can report the same name, so this comparison cannot tell how long any '
                'one of them kept working.</p>')
    if key == 'seranking':
        longest = sorted(first['gaps'], key=lambda g: g[1], reverse=True)[:2]
        durations = ' and '.join(str(length) for _, length in sorted(longest))
        overlap = sum(max(0, min(a + n, b + m) - max(a, b))
                      for a, n in longest for b, m in second['gaps'])
        return (f'<p>The two longest breaks between requests carrying the SERankingBacklinksBot name lasted '
                f'<b>{durations} minutes</b>. Zoom in on those gaps. Does meta-webindexer go quiet too?</p>' + window,
                f'<p>Of the {sum(n for _, n in longest):,} minutes in those two gaps, <b>{overlap:,}</b> '
                'also had no observed meta-webindexer request. A second name gives us a way to check whether '
                'the whole site went quiet.</p>'
                '<p>A schedule is one possible explanation. Sampling, a change of name or an interruption '
                'could also leave gaps. Two similar breaks alone cannot establish a schedule.</p>')

    def share(lower):
        return '100%' if lower == 100 else f'{lower}% to under {lower + 10}%'

    return (f'<p>Page paths accounted for <b>{share(first["pageBand"])}</b> of Baiduspider requests. '
            f'Under Baiduspider-render, <b>{share(second["assetBand"])}</b> of requests went to JSON data '
            'or scripts. Compare how often the names appeared on each type of file.</p>' + window,
            '<p>A page can ask for extra files to draw a chart or fill a table. Here a page path ends in a '
            'slash or .html, and a script ends in .js or .mjs. Shares use all requests under each name, '
            'including file types outside the chart. Small counts stay hidden.</p>'
            '<p>We cannot join the requests into one visit, say whether the programs were working together '
            'or tell whether any script ran.</p>')


def narrative(case):
    """Provide a complete, readable summary even with JavaScript off."""
    key = case['id'][11:]
    if key in COMPARISONS:
        return comparison(case, key)
    if key == 'shapbot':
        observed = case['steps'][-1][1]
        return (f'<p>Requests carrying the ShapBot name reached <b>{observed:,} distinct waterbody pages</b> in '
                '<a href="/lakeprofiles/stocking/">Lake Profiles</a>. The crawler reached at least '
                f'{case["listedBand"]}% of the pages listed in the sitemap and fewer than {case["outsideBand"]+10}% '
                'of those outside it. The directory linked to both groups.</p>',
                f'<p>Across CoolCode, the same name appeared on an estimated {case["redirects"]:,} redirects and '
                f'{case["missing"]:,} missing-page responses. We cannot pair the redirects with the missing pages. '
                'The sampled site totals cover the opening day from 07:09:07 UTC to midnight.</p>'
                '<p>The sitemap favoured named waterbodies with multiple stocking events. A crawler looking for '
                'more substantial records might make similar choices without ever reading the sitemap.</p>')
    if key == 'perplexitybot':
        observed = len(case['first'])
        return (f'<p>In the first four hours of this UTC day, the PerplexityBot name appeared on '
                f'<b>{observed:,} of 594 Manitoba stocking histories</b> and none of Ontario’s 2,125. '
                f'Of those Manitoba pages, {case["listed"]:,} appeared in the sitemap and {case["unlisted"]:,} did not.</p>',
                '<p>The first Manitoba entry, <a href="/lakeprofiles/stocking/10515e06e56ed009/">Adair Dam</a> '
                '(#1), links directly to the last one, <a href="/lakeprofiles/stocking/c621498e551f50ce/">44 Trout Pond</a> '
                '(#594). Follow related waterbodies and you can travel within the province. To cross provinces, '
                'try the <a href="/lakeprofiles/stocking/">full directory</a>.</p>'
                '<p>We reconstructed the links using the '
                '<a href="https://github.com/jsdyer/lakeprofiles/blob/d8774826e9cad0dddf16831f2a615c51dac3e999/scripts/stocking_pages.py" '
                'rel="noreferrer">page generator</a>. It groups records by province and wraps from the first entry '
                'in a group to the last. That could explain the border even without a geographic preference. '
                'A possible route cannot tell us which links the crawler followed.</p>')
    if key == 'riverbot':
        checks = case['checks']
        return (f'<p>Across <b>{checks:,} checks</b> of <a href="/robots.txt">robots.txt</a> under the RiverBot name, '
                f'the median wait was {case["median"]:,} minutes. The shortest was {case["low"]:,} minutes and the '
                f'longest was {case["high"]:,}. The observation window began at 07:09:07 UTC on the previous day '
                'and ended at 04:00 UTC on the date above.</p>',
                f'<p>In the last four hours of that window, each of {len(case["waves"]):,} request waves began '
                'in a minute that also contained a rules check. The archive has no sequence within that minute. '
                'We cannot tell if the program used the rules it fetched or if the same machine returned.</p>'
                '<p>These waves use a break of more than ten silent minutes. The separate daily rhythm detector '
                'compares intervals with that day’s median, so a reviewed case spanning midnight may have no daily match.</p>')
    def clock(minute):
        return f'{minute // 60:02d}:{minute % 60:02d}'

    start = case['start']
    totals = {line['family']: sum(line['minutes']) for line in case['series']}
    return (f'<p>From {clock(start)} through {clock(start+7)} UTC, <a href="/planetpapers/">Planet Papers</a> saw an estimated '
            f'<b>{totals["GPTBot"]:,} successful requests under GPTBot</b> and <b>{totals["OAI-SearchBot"]:,} '
            'under OAI-SearchBot</b>. Compare the total activity with how much of it reached the tool’s front page.</p>',
            '<p>The counts include successful GETs for the tool root, individual records and JSON data. '
            'Requests for the root can carry different parameters. We discard query strings, so the same path '
            'could represent different views. A hidden record count is unknown.</p>'
            '<p>The automatic comparison uses fixed quarter hours and omits JSON. This case zooms in on a shared '
            'interval and includes the underlying data files.</p>')


def assets(prefix, rhythms):
    extra = f'<link rel="stylesheet" href="{prefix}rhythm-charts.css">\n' if rhythms else ''
    return (f'<link rel="stylesheet" href="{prefix}field-cases.css">\n{extra}'
            f'<script defer src="{prefix}field-cases.js"></script>\n')


def render_case(case, origin):
    slug, date = case['id'], case['day']
    name, title, keywords = TITLES[slug[11:]]
    intro, note = narrative(case)
    anchor = 'study-' + slug
    url = f'{origin}cases/{slug}/'

    def content(prefix):
        return f"""{intro}
<section data-field-case="{slug}" data-field-src="{prefix}data/patterns.json" aria-label="Interactive comparison for {name}"></section>
{note}
<p class="quiet">Source · <a href="{prefix}data/patterns.json">CoolCode’s delayed Cloudflare observations</a>.
Names come from user agents and can be copied. Sampling can miss pages and inflate request estimates.
The figures describe HTTP activity. They cannot establish an operator, intent or an outage.</p>
<p><a href="{prefix}#patterns">Look for similar patterns</a> · <a href="/observatory/#patterns">Compare across dates in Observatory</a></p>"""

    heading = f'<p class="eyebrow">{date} UTC · {name}</p>'
    section = f"""<section class="box paper study" id="{anchor}" aria-labelledby="title-{slug}"
 data-day="{date}" data-name="{name}" data-keywords="{keywords}">
<div class="flex">{heading}<span class="badge">Sitewide study</span></div>
<h3 id="title-{slug}">{title}</h3>
<div class="actions"><a href="./cases/{slug}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print study</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
{content('./')}
<p class="print-link">{url}</p></section>"""
    article = f"""<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{name} · {title} · Robot Watch</title><link rel="canonical" href="{url}">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css">
{assets('../../', slug[11:] in COMPARISONS)}</head><body><main class="study-page box paper">
<a href="../../#{anchor}">Open this case in Robot Watch →</a>
{heading}<h1>{title}</h1>
{content('../../')}
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>"""
    link = f'<a href="./cases/{slug}/">{name} · {date}</a>'
    return section, article, link


def render(stage, page, field, origin, links, study_slugs):
    sections, releases = [], []
    directory = stage / 'data/manitoba-records.json'
    directory.unlink(missing_ok=True)
    for case in sorted(field['cases'], key=lambda c: c['id'], reverse=True):
        slug = case['id']
        if slug.endswith('-perplexitybot'):
            reference = Path(__file__).with_name('manitoba-records.json')
            directory.write_bytes(reference.read_bytes())
        section, article, link = render_case(case, origin)
        destination = stage / 'cases' / slug
        destination.mkdir(parents=True)
        (destination / 'index.html').write_text(article)
        study_slugs.append(slug)
        sections.append(section)
        releases.append(link)
        links.append(f'<li>{link} · Sitewide study</li>')
    if sections:
        rhythms = any(c['id'][11:] in COMPARISONS for c in field['cases'])
        page = page.replace('</head>', assets('./', rhythms) + '</head>')
    for marker, replacement in [('<!-- reviewed field cases -->', '\n'.join(sections)),
                                ('<!-- reviewed field links -->', release_links(releases))]:
        require(page.count(marker) == 1)
        page = page.replace(marker, replacement)
    return page


def release_links(links):
    if not links:
        return ''
    return '<div class="rp-cases"><b>Open a reviewed case</b>' + ''.join(links) + '</div>'
