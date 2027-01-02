"""Render only public, delayed network checks. No lookup runs in a reader's browser."""
from datetime import date, timedelta
from hashlib import sha256
from html import escape
from pathlib import Path
import re


MARKERS = ('<!-- Identity overview -->', '<!-- Identity studies -->', '<!-- Identity experiment -->')
FIRST_API = date(2027, 1, 2)
LAST_CERTIFICATE = date(2027, 4, 1)
SOURCES = {
    'worker': ('Visitor API', 'API requests',
               'Samples from api.coolcode.ca and the original Worker address. Coverage on 2 January 2027 UTC is partial.'),
    'browser': ('Pageview reports', 'pageviews',
                'Reports from CoolCode tools and site pages. Published records start on 26 December 2026 UTC.')
}


def controls(bots, cutoff):
    """Historical context comes from the separate public archive, never the case feed."""
    bars = []
    for name in ('OAI-SearchBot', 'Googlebot'):
        rows = [r for r in bots if r['family'] == name and r.get('network')
                and date.fromisoformat(r['day']) <= cutoff]
        if not rows:
            continue
        days = sorted({r['day'] for r in rows})
        period = days[0] if len(days) == 1 else f'{days[0]} to {days[-1]}'
        match = sum(r['network']['match'] for r in rows)
        outside = sum(r['network']['outside'] for r in rows)
        bars.append(f"""<div class="iw-observed">
<h4>{name}</h4>
<p class="small quiet">{len(days)} {'day' if len(days) == 1 else 'days'} checked · {period} UTC</p>
<div class="iw-track" aria-hidden="true"><i style="width:{100*match/(match+outside):.6f}%"></i></div>
<p><b>{match:,}</b> on the list · <b>{outside:,}</b> outside</p></div>""")
    if not bars:
        return ''
    return f"""<div class="box iw-history"><h3>What did the checks find?</h3>
<div class="iw-grid">{''.join(bars)}</div>
<p class="quiet small">Each bar shows the share on and outside the list for pageviews with published checks in the
<a href="./data/archive.json">pageview archive</a>. Dates can have gaps. A pageview can also appear in a case below.</p></div>"""


def overview(records):
    cards = []
    for key, (source, _, description) in SOURCES.items():
        group = [(day, item, slug) for day, item, slug in records if item['source'] == key]
        if group:
            summary = f'<b>{len(group):,} published {"case" if len(group) == 1 else "cases"}</b>'
            if len(group) > 3:
                summary += ' · Latest three'
            recent = ''.join(f'<li><a href="#{slug}">{day} · {escape(item["bot"])} · '
                             f'{item["outside"]:,} outside</a></li>' for day, item, slug in group[:3])
            summary += f'<ul>{recent}</ul>'
        else:
            summary = '<b>No public case yet</b>'
        cards.append(f'<div class="box"><h3>{source}</h3><p>{description}</p>{summary}</div>')
    search = ('<p>Search <a href="#archive">Case files</a> for “impersonation” or a bot’s name.</p>'
              if records else '')
    return f'<h3>Cases outside the published networks</h3><div class="iw-grid iw-feed">{"".join(cards)}</div>{search}'


def findings(item, prefix):
    source, unit, description = SOURCES[item['source']]
    outside, bot = item['outside'], escape(item['bot'])
    label = f'filed under <b>{bot}</b>'
    detail = ''
    if item['source'] == 'worker':
        label = f'carrying the name <b>{bot}</b>'
        if item['settings'] is None:
            detail = '<p>The settings file breakdown is withheld to protect small groups.</p>'
        else:
            checks = item['settings']
            detail = f"""<p>Of these requests, <b>{checks:,}</b> looked for settings files
such as <code>.env</code>. A request alone can’t tell us whether anyone read a file.</p>"""
    return f"""<div class="iw-finding"><strong>{outside:,}</strong>
<span>{unit} {label} came from outside the published networks.</span></div>
{detail}
<h4>Could someone be borrowing the name?</h4>
<p>Possibly. Programs choose the names they send. A relay or an outdated address list could also explain a mismatch.
A mismatch can’t identify the operator or establish intent. The check never blocks traffic.</p>
<h4>What this counts</h4>
<p><b>{source}.</b> {description} One program can account for many {unit}.
A visit can reach both sources, so we keep them separate.</p>
<p class="small quiet">Cases require at least ten mismatches per name, source and UTC day.
They omit daily totals, matches and individual addresses. We exclude requests we couldn’t check.
<a href="{prefix}#bot-impersonation">How checks work</a> · <a href="{prefix}data/bot-claims.json">Released cases (JSON)</a></p>"""


def study(stage, origin, css_name, links, slugs, day, item, slug):
    source, unit, _ = SOURCES[item['source']]
    bot = escape(item['bot'])
    title = f'{bot} · {item["outside"]:,} {unit} outside the published networks'
    stamp = f'{day} UTC · Bot impersonation check · {source}'
    url = f'{origin}cases/{slug}/'
    article = f"""<!doctype html><html lang="en-CA"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · {day} · Robot Watch</title>
<meta name="description" content="{stamp}. {title}. What can this tell us about the sender?">
<link rel="canonical" href="{url}"><link rel="icon" href="../../favicon.svg">
<link rel="stylesheet" href="../../style.css"><link rel="stylesheet" href="../../{css_name}"></head>
<body><main class="study-page box paper"><a href="../../#{slug}">Open in Robot Watch →</a>
<p class="eyebrow">{stamp}</p><h1>{title}</h1>
{findings(item, '../../')}
<p>By Jeffrey Dyer · <a href="/">CoolCode.ca</a> · <a href="/report/?tool=robotwatch">Corrections</a></p>
</main></body></html>"""
    dest = stage / 'cases' / slug
    dest.mkdir(parents=True)
    (dest / 'index.html').write_text(article, encoding='utf-8')
    links.append(f'<li><a href="./cases/{slug}/">Bot impersonation check · {day} · {title}</a></li>')
    slugs.append(slug)
    return f"""<section class="box paper study" id="{slug}" data-name="{bot} · {source}"
data-day="{day}" data-keywords="bot impersonation network mismatch {item['source']} {unit}" aria-labelledby="{slug}-title">
<p class="eyebrow">{stamp}</p>
<h3 id="{slug}-title" tabindex="-1">{title}</h3>
<div class="actions"><a href="./cases/{slug}/">Permanent page</a><button data-study-copy>Copy link</button>
<button data-study-print>Print study</button></div>
<p class="quiet small" role="status" data-study-feedback></p>
{findings(item, './')}<p class="print-link">{url}</p></section>"""


def certificate_watch(packet, cutoff):
    """A host can lack a check on a published date. Other dates can be absent entirely."""
    end = min(cutoff, LAST_CERTIFICATE)
    rows = packet['days'] if packet is not None else []
    choices = {'exact': 'Exact only', 'wildcard': 'Wildcard only', 'both': 'Both', None: 'Unknown'}
    dates = set()
    for row in rows:
        stamp = date.fromisoformat(row['day'])
        if not FIRST_API <= stamp <= end or stamp in dates:
            raise ValueError('Invalid or unreleased certificate date')
        dates.add(stamp)
        if any(row[host] not in choices for host in ('www', 'api')):
            raise ValueError('Unknown certificate result')

    if end < FIRST_API:
        result = '<p>First results can appear on 4 January 2027.</p>'
    elif not rows:
        result = '<p>No daily records published yet.</p>'
    else:
        cards = []
        for host in ('www', 'api'):
            values = [row[host] for row in rows]
            observed = len(values) - values.count(None)
            counts = []
            for value, label in choices.items():
                count = values.count(value) if observed or value is None else '—'
                counts.append(f'<div class="iw-{value or "unknown"}"><dt>{label}</dt><dd>{count}</dd></div>')
            days = f'{observed} {"day" if observed == 1 else "days"} observed' if observed else 'No usable checks'
            cards.append(f'<div><h4>{host}.coolcode.ca</h4><p>{days}</p><dl>{"".join(counts)}</dl></div>')
        eligible = (end - FIRST_API).days + 1
        period = 'date' if eligible == 1 else 'dates'
        result = f"""<p>Through {end} UTC · {len(rows)} of {eligible} eligible {period} published · {eligible-len(rows)} without a record</p>
<div class="iw-grid iw-cert-counts">{''.join(cards)}</div>
<p class="quiet small">“Both” means one certificate listed the full name and <code>*.coolcode.ca</code>.
“Unknown” means a published date lacked a usable check for that host. Dates without a record stay out of both summaries.</p>"""
    return f"""<div class="box iw-survey"><h3>Which certificate did CoolCode serve?</h3>
<p><b>90-day survey · Daily checks planned</b> · 2 January to 1 April 2027 UTC · Two-day publication delay</p>
{result}
<p class="quiet small">Each snapshot shows the site certificate served over HTTPS to a scheduled GitHub Actions check.
It can’t tell us what other certificates exist, when a name appeared in public logs or why a scanner visited.
<a href="./data/certificate-watch.json">Daily snapshots (JSON)</a></p></div>"""


def render(stage, page, origin, links, study_slugs, today, packet, bots=(), certificates=None):
    if not all(page.count(marker) == 1 for marker in MARKERS):
        raise ValueError('Missing network case placement')
    cutoff = today - timedelta(days=2)
    survey = certificate_watch(certificates, cutoff)
    records = []
    seen = set()
    for block in sorted(packet['days'], key=lambda row: row['day'], reverse=True):
        stamp = date.fromisoformat(block['day'])
        if stamp > cutoff:
            raise ValueError('Network case has not cleared the publication delay')
        for item in block['cases']:
            source = item['source']
            if source not in SOURCES or (source == 'worker' and stamp < FIRST_API) or item['outside'] < 10:
                raise ValueError('Ineligible network case')
            safe = re.sub('[^a-z0-9]+', '-', item['bot'].lower()).strip('-')
            slug = f'{stamp}-identity-{source}-{safe}'
            if not safe or slug in seen:
                raise ValueError('Invalid network case identifier')
            seen.add(slug)
            records.append((stamp.isoformat(), item, slug))
    css = Path(__file__).with_name('identity.css').read_bytes()
    css_name = 'identity-' + sha256(css).hexdigest()[:16] + '.css'
    (stage / css_name).write_bytes(css)
    page = page.replace('</head>', f'<link rel="stylesheet" href="./{css_name}"></head>')
    content = controls(bots, cutoff) + overview(records)
    sections = ''.join(study(stage, origin, css_name, links, study_slugs, *record) for record in records)
    experiment = ''
    if cutoff >= FIRST_API:
        experiment = """<p class="iw-related">What happened when we launched our own API?
<a href="#api-launch">See the first requests</a> ·
<a href="./cases/2027-01-02-api-launch/#al-label">Follow the Claude-User experiment</a></p>"""
    return page.replace(MARKERS[0], content).replace(MARKERS[1], sections).replace(MARKERS[2], survey + experiment)
