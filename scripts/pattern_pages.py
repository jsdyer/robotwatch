"""Render reviewed editorial studies as casebook and standalone pages."""
from datetime import datetime, timedelta
from pathlib import Path
from statistics import median

from patterns import COMPARISONS, DIRECTORIES, STUDIES, WATCH
from refresh import require

# Only the builder imports this file. The rows come exclusively from a
# successful release check. The source template contains no saved observations.
TITLES = {
    'airport-gap': ('MirendilBot and SERankingBacklinksBot', 'Two crawlers, the same missing airports?',
                    'Flight Weather airport directory outside sitemap SE Ranking Lake Profiles Gambling Regulator Watch'),
    'ix-ledger': ('GPTBot · IX Ledger', 'What makes a tool look popular?',
                  'requests filtered opens browser counter query strings concentration GPTBot IX Ledger'),
    'sitemap-clock': ('SeltzSitemapFetcher and AhrefsBot', 'Can you predict the next sitemap pass?',
                      'sitemap clock interval regular cadence Import Trail OpenSeed'),
    'browser-tasks': ('CoolCode checks', 'How much traffic comes from testing our own site?',
                      'browser tasks automation checks jobs data transfer bandwidth requests'),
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
    'seranking-errors': ('SERankingBacklinksBot · Error pauses', 'Where did the crawler pick up?',
                         'backoff errors failures quiet pauses directory sorted URL sitemap order record'),
    'mj12bot': ('MJ12bot', 'Does this crawler work in batches?',
                'requests burst size similar batches fixed count busiest path'),
    'ahrefsbot': ('AhrefsBot', 'What happened in the last second of each sitemap run?',
                  'sitemap finishes same stopping point cutoff boundary index child sitemap limit ties'),
    'keenable-redirects': ('KeenableBot · Redirects', 'Does one destination count twice?',
                           'pairs trailing slash HTTP redirects follow-up requests'),
    'baiduspider': ('Baiduspider and Baiduspider-render', 'Who asked for the second half of the page?',
                    'pages and files JSON scripts JavaScript HTML assets rendering'),
}


def window(case):
    start, stop = (datetime.fromisoformat(case[field].replace('Z', '+00:00')) for field in ('from', 'until'))
    last = stop - timedelta(minutes=1)
    return f'<p class="quiet">From {start:%Y-%m-%d %H:%M} through {last:%Y-%m-%d %H:%M} UTC</p>'


def study(case, key):
    span = window(case)
    if key == 'seranking-errors':
        gaps = case['gaps']
        long = [g for g in gaps if g['quiet'] >= 60]
        errors = sum(g['status'] >= 400 for g in long)
        adjacent = sum(g['adjacent'] is True for g in long)
        return (f'<p>What happens when a crawler hits an error? Of {len(long)} pauses with at least an hour '
                f'of silence, <b>{errors} followed a failed request</b>. The next request we saw after each '
                f'long pause went to the same tool. In {adjacent} cases it went to the very next record '
                'when the published addresses were sorted alphabetically.</p>' + span,
                '<p>Try switching between sorted addresses and sitemap order. Two records can be neighbours '
                'in one list and far apart in the other. Import Trail compares records for the same year. '
                'We leave the position unknown when we cannot locate a record.</p>'
                '<p>One group here combines requests sharing a second, path, response code, method and '
                'reported software name. The timeline counts observed groups before weighting. We include '
                'pauses of at least three minutes between observations and show fully quiet minutes. '
                'A gap following an error could reflect a crawler waiting before it continues, but timing '
                'cannot prove a policy or link two requests to one machine.</p>')
    if key == 'mj12bot':
        counts = [b['count'] for b in case['bursts']]
        return (f'<p>Count the requests in each of <b>{len(counts)} bursts</b>. The smallest had '
                f'{min(counts):,} and the largest had {max(counts):,}. Were the bursts this similar '
                'because the same page was busy every time?</p>' + span,
                '<p>Switch to the busiest path to see how much of each burst went to one destination. '
                'We separate bursts when more than two minutes pass without another observed request. '
                'A crawler working through fixed batches could leave this pattern. Several machines '
                'sharing one name could also contribute. Different searches can share one path because '
                'the chart omits query strings.</p>')
    if key == 'ahrefsbot':
        passes = case['passes']
        return (f'<p>One child sitemap appeared in the final second of each of <b>{len(passes)} passes</b>. '
                'It held the highest position reached in each version of the index. In the second pass, '
                'two sitemaps shared that final second. We cannot tell which request came last. '
                'Can you find how far the shared sitemap moved in the index?</p>' + span,
                '<p>A sitemap index lists other sitemaps. Each position in the chart comes from the version '
                'of the index published at the time. The totals count distinct child sitemaps within '
                'each pass, excluding the index and robots.txt. An empty position could reflect missing '
                'observations. More passes would help distinguish a recurring boundary from coincidence.</p>')
    redirects = sum(group['redirects'] for group in case['groups'])
    paired = sum(group['paired'] for group in case['groups'])
    return (f'<p>One destination can generate two requests. A server can answer with directions to a second '
            f'address that ends in a slash. We found a possible follow-up for <b>{paired:,} of '
            f'{redirects:,} redirects</b> under the KeenableBot name.</p>' + span,
            '<p>Compare the busiest intervals with the highest pairing rates. A matching GET must return '
            '200 for the same path plus a slash, under the same name, in the same second or either of the '
            'next two. We pair each request at most once. A shared name, sampling or different query strings '
            'can make two unrelated requests look like one visit.</p>')


def comparison(case, key):
    first, second = case['series']
    span = window(case)
    if key == 'meta-webindexer':
        minutes = case['ends'][-1]
        return (f'<p>Requests under meta-webindexer appeared in <b>{sum(first["active"]):,} of {minutes:,} minutes</b>. '
                f'SemrushBot appeared in <b>{sum(second["active"]):,}</b>. How much traffic did each name need '
                'to keep up that pace?</p>' + span,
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
                f'<b>{durations} minutes</b>. Zoom in on those gaps. Does meta-webindexer go quiet too?</p>' + span,
                f'<p>Of the {sum(n for _, n in longest):,} minutes in those two gaps, <b>{overlap:,}</b> '
                'also had no observed meta-webindexer request. A second name gives us a way to check whether '
                'the whole site went quiet.</p>'
                '<p>A schedule is one possible explanation. Sampling, a change of name or an interruption '
                'could also leave gaps. Two similar breaks alone cannot establish a schedule.</p>')

    def share(lower):
        return '100%' if lower == 100 else f'{lower}% to under {lower + 10}%'

    return (f'<p>Page paths accounted for <b>{share(first["pageBand"])}</b> of Baiduspider requests. '
            f'Under Baiduspider-render, <b>{share(second["assetBand"])}</b> of requests went to JSON data '
            'or scripts. Compare how often the names appeared on each type of file.</p>' + span,
            '<p>A page can ask for extra files to draw a chart or fill a table. Here a page path ends in a '
            'slash or .html, and a script ends in .js or .mjs. Shares use all requests under each name, '
            'including file types outside the chart. Small counts stay hidden.</p>'
            '<p>We cannot join the requests into one visit, say whether the programs were working together '
            'or tell whether any script ran.</p>')


def watch(case, key):
    if key == 'airport-gap':
        counts = {row['family']: row['unlisted'] for row in case['rows']
                  if row['tool'] == 'flightweather' and row['day'] in ('2026-12-25', case['day'])}
        listed, outside = DIRECTORIES['flightweather']
        return (f'<p><a href="/flightweather/">Flight Weather</a> has a directory of {listed + outside:,} airports. '
                f'The December 25 <a href="/flightweather/sitemap.xml">sitemap</a> listed {listed:,}. '
                'In the samples below, neither crawler name appeared on a successful request for any of those '
                f'{listed:,} records. Outside that list, MirendilBot reached <b>{counts["MirendilBot"]:,}</b> '
                f'and SE Ranking reached <b>{counts["SERankingBacklinksBot"]:,}</b> of {outside:,} airports.</p>',
                '<p>Try <a href="/lakeprofiles/stocking/">Lake Profiles</a> to see how the balance changed '
                'between days. The bars count each record once per name and UTC date against a fixed December 25 '
                'reference. Both the first and last observation days are partial. A missing request cannot tell us '
                'whether the crawler read the sitemap, obtained links elsewhere or had already fetched a page.</p>')
    if key == 'ix-ledger':
        current = case['days'][-1]
        share = 100 * current['paired'] / current['familyTotal']
        opens = current['opens']
        caption = ('The filtered count was withheld.' if opens is None else
                   f'The browser counter recorded <b>{opens:,} filtered opens</b> of the tool.')
        return (f'<p>Of {current["familyTotal"]:,} requests carrying the GPTBot name across CoolCode, '
                f'<b>{current["paired"]:,} ({share:.1f}%)</b> went to <a href="/ix-ledger/">IX Ledger</a>. '
                f'{caption} Switch the denominator to see how large the same burst looks across the site.</p>',
                '<p>One saved link can open a tool with different settings. This archive counts requests '
                'across all paths under the tool and discards query strings. It cannot count distinct searches. '
                'The <a href="/about/#counting">filtered counter</a> needs a JavaScript report and excludes '
                'detected automation, reloads and unknown navigation types. It cannot tell us how many people visited.</p>')
    if key == 'sitemap-clock':
        passes = [row for row in case['passes'] if row['family'] == 'SeltzSitemapFetcher']
        starts = [row['start'] % 3600 for row in passes]

        def offset(t):
            return f'{t // 60:02d} min {t % 60:02d} s'

        return (f'<p>Each of the <b>{len(passes):,} passes</b> under the SeltzSitemapFetcher name began between '
                f'{offset(min(starts))} and {offset(max(starts))} past the hour. How evenly were they spaced? '
                'Switch to AhrefsBot to see whether two crawlers can have similar finishes and different schedules.</p>',
                '<p>We start a pass at the <a href="/sitemap.xml">root sitemap</a> and count different recognized '
                'child sitemaps, even if a file appears several times. A file in the final second may share that second '
                'with others. This case spans dates. The automatic clock check compares intervals between starts '
                'within one UTC date. A pattern in this sample cannot guarantee another visit.</p>')
    earlier, current = case['days']
    first, last = [next(j['requests'] for j in row['jobs'] if j['job'] == 'Browser tasks')
                   for row in (earlier, current)]
    total = sum(j['requests'] for j in current['jobs'])
    windows = case['windows']
    middle = median(w['requests'] for w in windows)
    return (f'<p>Browser checks can load a page, its scripts, pictures and data. Requests labelled as browser '
            f'tasks rose from <b>{first:,} to {last:,}</b> in a day. That second figure accounts for '
            f'{100 * last / total:.1f}% of our checks and {100 * last / current["site"]:.1f}% of all site requests.</p>',
            f'<p>In a separate sample for {current["day"]} UTC we found <b>{len(windows):,} waves</b> '
            f'with a median of {middle:,.0f} requests. A single browser test can fetch dozens of files. '
            'Our <a href="https://github.com/jsdyer/jsdyer.github.io/blob/8120a579109f5fe0ef32f5555352ef5ab040db7a/scripts/replay_litmus.py#L2497">checks</a> '
            'open fresh phone and desktop sessions for each example. Try switching to data transfer to see which '
            'jobs fetched the most bytes.</p>'
            '<p>Changes to the <a href="https://github.com/jsdyer/jsdyer.github.io/actions/workflows/service-monitor.yml">monitor</a> '
            'and forced reruns can start more checks. Several runs can share a wave. A run can also cross midnight. '
            'The software labels and timing do not identify the exact run behind a request.</p>')


def narrative(case):
    """Provide a complete, readable summary even with JavaScript off."""
    key = case['id'][11:]
    if key in WATCH:
        return watch(case, key)
    if key in STUDIES:
        return study(case, key)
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


def assets(prefix, rhythms, sequences, watches):
    extra = f'<link rel="stylesheet" href="{prefix}rhythm-charts.css">\n' if rhythms else ''
    if watches:
        extra += f'<link rel="stylesheet" href="{prefix}watch-charts.css">\n'
    if sequences:
        extra += f'<link rel="stylesheet" href="{prefix}study-charts.css">\n'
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
The observations cannot establish an operator, intent or an outage.</p>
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
<title>{name} · {title} · Robot Watch</title>
<meta name="description" content="{title} Explore the pattern in HTTP requests under {name} on {date} UTC and check the evidence in the published counts.">
<link rel="canonical" href="{url}">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css">
{assets('../../', slug[11:] in COMPARISONS, slug[11:] in STUDIES, slug[11:] in WATCH)}</head><body><main class="study-page box paper">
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
        sequences = any(c['id'][11:] in STUDIES for c in field['cases'])
        watches = any(c['id'][11:] in WATCH for c in field['cases'])
        page = page.replace('</head>', assets('./', rhythms, sequences, watches) + '</head>')
    for marker, replacement in [('<!-- reviewed field cases -->', '\n'.join(sections)),
                                ('<!-- reviewed field links -->', release_links(releases))]:
        require(page.count(marker) == 1)
        page = page.replace(marker, replacement)
    return page


def release_links(links):
    if not links:
        return ''
    return '<div class="rp-cases"><b>Open a reviewed case</b>' + ''.join(links) + '</div>'
