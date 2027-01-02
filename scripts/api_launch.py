"""A fixed, reviewed public case. No live queries or request records at build time."""
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
from claim_comparison import check_study, render_study

DAY = '2027-01-02'
HOST = 'api.coolcode.ca'
SLUG = DAY + '-api-launch'
FILE = 'api-launch-' + DAY + '.json'
TITLE = 'How did they find our new address so fast?'
LABELS = ('WhiteWebSecurity', 'LeakIX', 'Claude-User', 'Go HTTP client', 'Other')
MARKERS = ('<!-- API launch preview -->', '<!-- API launch study -->')


def validate(data):
    def check(condition):
        if not condition:
            raise ValueError('Invalid reviewed API launch comparison')

    def count(x):
        return type(x) is int and 10 <= x <= 2**53-1

    check(type(data) is dict and set(data) == {'day','host','requests','notFound','paths','blocks','labels','comparison'})
    check_study(data['comparison'])
    check(data['day'] == DAY and data['host'] == HOST)
    check(all(count(data[k]) for k in ('requests','notFound','paths')))
    total = data['notFound']
    check(data['requests'] - total >= 10 and data['paths'] <= total)
    blocks, labels = data['blocks'], data['labels']
    check(type(blocks) is list and len(blocks) == 6 and all(map(count, blocks)) and sum(blocks) == total)
    check(type(labels) is dict and set(labels) == set(LABELS))
    for name, pair in labels.items():
        check(type(pair) is list and len(pair) == 2 and count(pair[0]))
        paths = pair[1]
        check(paths is None or (count(paths) and paths <= min(data['paths'], pair[0])))
    check(sum(v[0] for v in labels.values()) == total)
    # The accompanying timeline and behavioural observations were reviewed for this edition.
    check(total == 599 and data['requests'] == 658 and data['paths'] == 224)
    check(labels['Claude-User'] == [122, None])
    return data


def load():
    return validate(json.loads(Path(__file__).with_name(FILE).read_text(encoding='utf-8')))


def timing():
    steps = [
        ('08:56:28', 'DNS record created', 'Cloudflare connects api.coolcode.ca to our existing Worker.'),
        ('08:58:38.389', 'Certificate log entry', 'DigiCert records a precertificate that names the address explicitly.'),
        ('08:58:40', 'First recorded 404', 'The home page and its browser icon are missing. An ordinary browser could also ask for both.'),
        ('08:58:50', 'The requests change', 'Requests with the Go HTTP client label check 25 distinct paths in one second, including settings and configuration files.'),
        ('09:03:02', 'First public code push we found', 'Headline Vault and Domain Biography publish the new address on GitHub.'),
        ('09:04:21', 'First updated tool deployment', 'Art Timeline is the first of the migrated tools to finish publishing through GitHub Pages.'),
    ]
    return ''.join(f'<li><time datetime="{DAY}T{t}Z">{t}</time><div><b>{name}</b><p>{detail}</p></div></li>'
                   for t, name, detail in steps)


def chart(data):
    blocks = data['blocks']
    bars = []
    for i, n in enumerate(blocks):
        start = 8*60 + 58 + i*3
        at = f'{start//60:02d}:{start%60:02d}'
        bars.append(f'<li><b>{n}</b><i style="height:{100*n/max(blocks):.2f}%" aria-hidden="true"></i><time>{at}</time></li>')
    return f"""<figure class="al-plot">
<figcaption><b>Two waves of requests</b><span>Estimated 404s per three minutes</span></figcaption>
<ol aria-label="Estimated 404 responses by start time in UTC">{''.join(bars)}</ol>
<p>Start times in UTC · The last block ends at 09:16.</p></figure>
<p>Cloudflare returned no matching 404s for 08:54–08:58. The first wave then reached
<b>{blocks[0]} in three minutes</b>. After a lull, the final block reached <b>{blocks[-1]}</b>.
Each bar uses the same scale. The last bar is where this study stops, so the wave may have continued.</p>"""


def comparison(data):
    notes = {
        'WhiteWebSecurity': 'Most requests used HEAD, checking a wide range of names including configuration files.',
        'LeakIX': 'These software labels included a LeakIX link. They clustered between 08:59:17 and 08:59:45 and included several kinds of HTTP request.',
        'Claude-User': 'All of these were HEAD checks for a small set of .env-style paths. Those names often refer to application settings. The label alone cannot establish that Anthropic sent the requests.',
        'Go HTTP client': 'This generic software label appeared at 08:58:50. Each of its requests checked a different path. Many programs use the same HTTP library.',
        'Other': 'All remaining software labels combined, including browser-like names. No individual operator can be inferred from this group.',
    }
    rows = []
    for label in LABELS:
        calls, paths = data['labels'][label]
        shown = f'{paths} paths' if paths is not None else 'Under 10 paths'
        rows.append(f"""<details><summary><span>{label}</span><b>{calls} calls</b>
<span>{shown}</span></summary><p>{notes[label]}</p></details>""")
    return f"""<h4>Who did the requests claim to be?</h4>
<p>Open a row to compare the behaviour behind each name. A program can choose the name it sends.
Cloudflare supplied no verified bot category for any of the four named groups.</p>
<div class="al-list">{''.join(rows)}</div>
<p class="al-small">The calls add up to {data['notFound']}. The same path can appear in several rows.
We group small path counts for privacy.</p>
<p><b>Why check a file without downloading it?</b> A HEAD request asks for the response headers.
It can tell a program whether the server recognizes a name without sending the file contents.
That is useful for routine monitoring as well as scanning.</p>"""


def body(data, prefix):
    n = data['notFound']
    total = data['requests']
    return f"""<div class="al-case">
<p>We added <strong>{HOST}</strong> to handle live lookups on CoolCode. Requests were already reaching
it before we published the address in the updated tools.</p>
<div class="al-hero"><div><strong>≈ 2 s</strong><span>from a certificate log entry to the first recorded 404</span></div>
<div class="al-pair"><span>Certificate log <b>08:58:38.389</b></span>
<span>First 404 <b>08:58:40</b></span></div></div>
<p>A <b>404</b> means the server answered “not found”. Cloudflare estimates that
<strong>{n} of {total} requests</strong> ({100*n/total:.1f}%) got that answer across
<strong>{data['paths']} different paths</strong> in our 22-minute window. One program can make many requests.</p>
<h4>Which came first?</h4>
<ol class="al-time" aria-label="2 January 2027 in UTC">{timing()}</ol>
<div class="al-verdict"><h4>Was it Certificate Transparency?</h4>
<p><strong>The timing fits.</strong> Public certificate logs help people spot unexpected certificates.
They also give observers a way to learn new website names. Our older wildcard covered many possible
names. The new entry spelled out <b>{HOST}</b>.</p>
<p>The log time records acceptance. It cannot tell us when a particular observer saw the name.
We also saw DNS lookups before the certificate appeared. Those could be part of setting up the service.
A program could simply guess the common name <b>api</b>. The first
missing-page response came <strong>4 minutes 22 seconds before</strong> the earliest public
GitHub push we found in this rollout.</p></div>
{chart(data)}
{comparison(data)}
<h4>Did anyone get a file?</h4>
<p>None of the {data['paths']} paths in the 404 results also showed a successful 2xx response
in this window. This check cannot rule out access at another time or on another service.</p>
{render_study(data)}
<details class="al-method"><summary>How we checked the evidence</summary>
<p>2 January 2027, 08:54 inclusive to 09:16 exclusive, UTC. We selected the exact hostname in
Cloudflare HTTP analytics, filtered the edge response status to 404 and grouped the estimates
by time, software label and path. Queries and fragments are excluded from path counts.
This includes requests that never ran JavaScript. The original 599 count excludes the old Worker address, the main site and the VPS intake.</p>
<p>Cloudflare uses adaptive sampling. Some sample intervals exceeded one, so request counts
are estimates and distinct paths are those represented in the results. HTTP times are grouped by second.
The first response here means the first matching time bucket. A health check had already succeeded.
We did not link requests to individuals.</p>
<p>We matched the precertificate in DigiCert’s Wyvern log with an independent copy from Cert Spotter.
The log time comes from the entry itself. A certificate’s validity start can be earlier.
We compared it with the DNS record creation time and public GitHub activity for the migration.</p>
<p>The comparison uses the exact same User-Agent string and whole UTC seconds on both hosts.
We counted a second once if it contained a settings check. We separately checked whether any
of the filenames matched in that second. The full comparison covers all sampled hosts in the coolcode.ca zone, ending at 09:46 exclusive on 2 January. We grouped requests by exact User-Agent, method, settings filename pattern, network country and verified bot category. The earlier GET comparison covers seven complete UTC days
on the main site, filtered to the identical label and Cloudflare’s AI Assistant category.
The seven-day figure and the API window are subsets of the full comparison. Do not add them again.
The samples can miss calls. No reader request is sent when you move the comparison.</p>
<ul>
<li><a href="https://support.claude.com/en/articles/8896518">Anthropic crawler policy</a> ·
<a href="https://developers.cloudflare.com/ai-crawl-control/reference/bots/">Cloudflare bot categories</a> ·
<a href="https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.2">How HEAD works</a></li>
<li><a href="{prefix}data/{FILE}">Reviewed figures (JSON)</a> ·
<a href="https://developers.cloudflare.com/analytics/graphql-api/sampling/">Cloudflare sampling</a></li>
<li><a href="https://api.ctlogs.dev/v1/cert/0000031c5978ded2eea458dd1392985b3609b571">Precertificate record</a> ·
<a href="https://wyvern.ct.digicert.com/2027h1/ct/v1/get-entries?start=1451097148&amp;end=1451097148">DigiCert entry 1451097148</a></li>
<li><a href="https://developers.cloudflare.com/workers/configuration/routing/custom-domains/">Cloudflare custom domains</a> ·
<a href="https://netd.inf.tu-dresden.de/pub/sgnab-rctii-18.html">Research on certificate logs and scanning</a></li>
<li><a href="https://github.com/jsdyer/headlinevault/commit/2dcd7edd3b30acc38ef6f78f0dc60b3a5ee0edb6">Headline Vault commit</a> ·
<a href="https://github.com/jsdyer/domain-biography/commit/90a3ff5a77bc2a547cff781020391c51aee06b83">Domain Biography commit</a> ·
<a href="https://github.com/jsdyer/arttimeline/actions/runs/53275841579">Art Timeline deployment</a></li>
</ul></details></div>"""


def render(stage, page, origin, links, slugs, today):
    if today < date.fromisoformat(DAY) + timedelta(days=2):
        return page.replace(MARKERS[0], '').replace(MARKERS[1], '')
    data = load()
    if not all(page.count(m) == 1 for m in MARKERS):
        raise ValueError('Missing API launch case placement')
    folder = stage / 'data'
    folder.mkdir(exist_ok=True)
    (folder / FILE).write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')
    css = Path(__file__).with_name('api-launch.css').read_bytes()
    css_name = 'api-launch-' + sha256(css).hexdigest()[:16] + '.css'
    (stage / css_name).write_bytes(css)
    page = page.replace('</head>', f'<link rel="stylesheet" href="./{css_name}"></head>')
    teaser = f"""<aside class="al-teaser"><b>Case study · 2 January 2027</b>
<span>The first 404 came about two seconds after a certificate log entry.</span>
<a href="#api-launch">See the timeline →</a></aside>"""
    section = f"""<section class="box paper study" id="api-launch" data-name="The new API address"
data-day="{DAY}" data-keywords="certificate transparency scanning discovery hostname api.coolcode.ca HTTP 404 WhiteWebSecurity LeakIX Claude-User" aria-labelledby="al-title">
<p class="eyebrow">2 January 2027 UTC · API discovery</p>
<h3 id="al-title" tabindex="-1">{TITLE}</h3>
<div class="actions"><a href="./cases/{SLUG}/">Permanent page</a><button data-study-copy>Copy link</button>
<button data-study-print>Print study</button></div>
<p class="quiet small" role="status" data-study-feedback></p>
{body(data, './')}<p class="print-link">{origin}cases/{SLUG}/</p></section>"""
    url = f'{origin}cases/{SLUG}/'
    article = f"""<!doctype html><html lang="en-CA"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{TITLE} · Robot Watch</title>
<meta name="description" content="Compare certificate logs, publication times and the estimated 599 HTTP 404 responses on a new CoolCode API address.">
<link rel="canonical" href="{url}"><link rel="icon" href="../../favicon.svg">
<link rel="stylesheet" href="../../style.css"><link rel="stylesheet" href="../../{css_name}"></head>
<body><main class="study-page box paper"><a href="../../#api-launch">All Robot Watch case files →</a>
<p class="eyebrow">Robot Watch · 2 January 2027 UTC · API discovery</p><h1>{TITLE}</h1>
<p><a href="#al-label">Jump to the Claude-User timing experiment ↓</a></p>
{body(data, '../../')}
<p>By Jeffrey Dyer · <a href="/">CoolCode.ca</a> · <a href="/report/?tool=robotwatch">Corrections</a></p>
</main></body></html>"""
    dest = stage/'cases'/SLUG
    dest.mkdir(parents=True)
    (dest/'index.html').write_text(article, encoding='utf-8')
    links.insert(0, f'<li><a href="./cases/{SLUG}/">API discovery · {DAY} · {TITLE}</a></li>')
    slugs.append(SLUG)
    return page.replace(MARKERS[0], teaser).replace(MARKERS[1], section)
