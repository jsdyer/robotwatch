"""Delayed, aggregate-only case study. No per-request fields cross the release boundary."""
import csv
import json
from pathlib import Path
from datetime import date, timedelta
from refresh import integer, keys, require

DAY = '2027-01-01'
SLUG = DAY + '-singapore'
MAX = 2**53 - 1


def gap(a, b):
    require(a >= b and (a == b or a - b >= 10))


def pair(calls, singapore):
    if calls is not None:
        integer(calls, 10, MAX)
    if singapore is not None:
        integer(singapore, 10, MAX)
        require(calls is not None)
        gap(calls, singapore)


def check_study(panel):
    keys(panel, 'version hours singapore peak')
    integer(panel['version'], 1, 1)
    for series in (panel['hours'], panel['singapore']):
        require(isinstance(series, list) and len(series) == 24)
    require(any(x is not None for x in panel['hours']))
    for calls, singapore in zip(panel['hours'], panel['singapore']):
        pair(calls, singapore)
    p = panel['peak']
    if p is None:
        return
    keys(p, 'minute calls singapore')
    integer(p['minute'], 0, 1439)
    integer(p['calls'], 10, MAX)
    pair(p['calls'], p['singapore'])
    h = p['minute'] // 60
    total, sin = panel['hours'][h], panel['singapore'][h]
    require(total is not None)
    gap(total, p['calls'])
    if p['singapore'] is not None:
        require(sin is not None)
        gap(sin, p['singapore'])
        gap(total - sin, p['calls'] - p['singapore'])


WINDOWS = ((788, 60), (824, 1), (1180, 60))


def check_followup(sample):
    keys(sample, 'start end samples post options postSG optionsSG views suggestions html scripts chrome')
    integer(sample['start'], 1329, 1329)
    integer(sample['end'], 1389, 1389)
    for name, value in sample.items():
        if name not in ('start', 'end'):
            integer(value, 10, MAX)
    require(sample['views'] + sample['suggestions'] == sample['post'])
    gap(sample['samples'], sample['post'] + sample['options'])
    for method in ('post', 'options'):
        gap(sample[method], sample[method + 'SG'])
    gap(sample['html'], sample['chrome'])


def check_headers(sample):
    keys(sample, 'start end plain otherHeader viewsSG suggestionsSG otherHeaderSG')
    integer(sample['start'], 1367, 1367)
    integer(sample['end'], 1427, 1427)
    for name, value in sample.items():
        if name not in ('start', 'end'):
            integer(value, 10, MAX)
    gap(sample['plain'], sample['viewsSG'] + sample['suggestionsSG'])
    gap(sample['otherHeader'], sample['otherHeaderSG'])


def header_notes(sample):
    if sample is None:
        return ''
    return f"""<details><summary>Which reports came from Singapore networks?</summary>
<p><b>Separate sample · 22:47–23:47 UTC.</b> Both boundary minutes were partial.
This overlaps the earlier hour, so don’t add the counts.</p>
<p>All {sample['plain']:,} successful reports sampled worldwide at the old address used plain text.
Addresses mapped to Singapore sent <b>{sample['viewsSG']:,} pageview reports</b>
and <b>{sample['suggestionsSG']:,} suggestion reports</b>.</p>
<p>All {sample['otherHeader']:,} sampled permission checks asked about headers beyond <code>Content-Type</code> alone.
Of these, {sample['otherHeaderSG']:,} came from addresses mapped to Singapore.
We saved the category only. We can’t match checks to reports.</p></details>"""


def followup_chart(sample, headers=None):
    if sample is None:
        return ''
    total = sample['samples']
    post, checks = sample['post'], sample['options']
    older = post + checks
    groups = [('views', 'Pageview reports', sample['views']),
              ('suggestions', 'Suggestion reports', sample['suggestions']),
              ('checks', 'Permission checks', checks)]
    if total > older:
        groups.append(('other', 'Other calls', total - older))
    strip = ''.join(f'<i class="sg-{key}" style="flex:{n}"></i>' for key, _, n in groups)
    labels = ''.join(f'<li><i class="sg-{key}" aria-hidden="true"></i>{label} <b>{n:,}</b></li>'
                     for key, label, n in groups)
    return f"""<section class="sg-followup" aria-labelledby="sg-followup-title">
<p class="eyebrow">1 January 2027 · 22:09–23:09 UTC</p>
<h4 id="sg-followup-title">An old page or a replay?</h4>
<p>We moved reporting to a new server. Hours later, the old address still accounted for
<b>{older:,} of {total:,}</b> sampled calls to the visitor Worker.</p>
<figure>
<figcaption><strong>{100*older/total:.1f}%</strong><span>of worldwide HTTP samples were successful reports
or permission checks at the older <code>/event</code> address.</span></figcaption>
<div class="sg-strip" aria-hidden="true">{strip}</div>
<ul>{labels}</ul>
<p>Of the {post:,} reports (POST) and {checks:,} checks (OPTIONS), Cloudflare mapped
<b>{sample['postSG']:,} reports</b> and <b>{sample['optionsSG']:,} checks</b> to addresses in Singapore.</p>
</figure>
<p>A page can report a suggestion automatically when it appears. A pageview and a suggestion
can therefore come from one visit without a click. We can’t pair these reports.</p>
<div class="sg-possibilities">
<p><b>Running an old copy</b>A saved page that fetches today’s reporting script uses the new server.
A browser or crawler that kept the old script could still send fresh reports to the old address.</p>
<p><b>Replaying old requests</b>A program could resend a saved report. The old format lacks a stable
delivery ID, so the counts can’t tell a replay from a new report or identify who sent it.</p>
</div>
<details><summary>How old could a saved copy be?</summary>
<p>If an unchanged CoolCode script sent the suggestion reports, we can narrow down the version.
The <a href="https://github.com/jsdyer/jsdyer.github.io/commit/f7ec9777895318e049568187cab5f751fa5de937">27 December 2026 update</a>
introduced suggestion reports. The <a href="https://github.com/jsdyer/jsdyer.github.io/actions/runs/53120696220">1 January 2027 release</a>
switched browser reports to the new server at 09:51 UTC.</p>
<p>We compared all ten revisions of the reporting module between those changes, starting with the first.
Each used the same plain-text request to the old address. This dates the code a client could have used.
It can’t tell us when someone saved or ran it.</p></details>
<details><summary>Why the permission checks caught our attention</summary>
<p>We tested the old sender in Chromium, first with a fresh copy and then with the same script loaded from the browser cache. Both runs sent two plain-text reports without a permission check.
When we changed the format to JSON, the browser asked permission first.
Extra headers, different clients or separate requests could explain the checks in the live sample.
A browser can also ask permission without sending a report. <a href="https://github.com/jsdyer/jsdyer.github.io/blob/main/services/cloudflare-edge/README.md#older-reporting-address-test">See the test method</a>.</p>
</details>
{header_notes(headers)}
<details><summary>What did the website see at 22:09–23:09 UTC?</summary>
<p>For addresses mapped to Singapore, Cloudflare estimated <b>{sample['html']:,} HTML requests</b>
and <b>{sample['scripts']:,} JavaScript file requests</b> on coolcode.ca (successful GETs).
Of the HTML requests, {sample['chrome']:,} carried Chrome 150–159 labels. Clients can change those labels.
A browser with a warm cache can reuse a script without requesting it again. A crawler can skip scripts entirely.</p>
<p>These website totals are separate from Worker calls. No identifier links the two sources.
The sample covers a later hour and can’t explain the earlier peak.</p>
</details>
<p class="quiet">The Worker sample can miss calls. Minutes without samples have unknown traffic.</p>
</section>"""


def timing_notes(sample, earlier):
    # This review extends the first hour. If a correction or a missing
    # release makes the overlap inconsistent, omit the comparison.
    keys(sample, 'day start end viewsSG suggestionsSG checksSG equalMinutes')
    require(sample['day'] == DAY)
    integer(sample['start'], 1329, 1329)
    integer(sample['end'], 1436, 1436)
    elapsed = sample['end'] - sample['start']
    views, suggestions, checks = sample['viewsSG'], sample['suggestionsSG'], sample['checksSG']
    for count in (views, suggestions, checks):
        integer(count, 10, MAX)
    equal = sample['equalMinutes']
    integer(equal, 10, min(views, suggestions, elapsed))
    gap(elapsed, equal)
    if not earlier or views + suggestions - earlier['postSG'] < 10 or checks - earlier['optionsSG'] < 10:
        return ''
    return f"""<section class="sg-followup" aria-labelledby="sg-minutes-title">
<p class="eyebrow">1 January 2027 · 22:09–23:56 UTC · {elapsed} minutes</p>
<h4 id="sg-minutes-title">How often did the two counts match?</h4>
<p>We extended the first hour by 47 minutes. This time we counted only reports from addresses
mapped to Singapore, wherever Cloudflare processed them. This window includes the earlier hour, so don’t add the totals.</p>
<figure>
<figcaption><strong>{equal} minutes</strong><span>had exactly as many pageview reports as suggestion reports,
with at least one of each in that minute.</span></figcaption>
<div class="sg-strip" aria-hidden="true"><i class="sg-views" style="flex:{views}"></i><i class="sg-suggestions" style="flex:{suggestions}"></i></div>
<ul><li><i class="sg-views" aria-hidden="true"></i>Pageview reports <b>{views:,}</b></li>
<li><i class="sg-suggestions" aria-hidden="true"></i>Suggestion reports <b>{suggestions:,}</b></li></ul>
<p>The bars count reports across the full window. We also saw {checks:,} permission checks at
<code>/event</code>. A check can happen without a report.</p>
</figure>
<p>One page can trigger both reports automatically. A script could also replay both.
Matching totals in a minute can’t tell us whether the same browser sent them.
Minutes without samples remain unknown.</p>
<details><summary>How long will the old address keep getting calls?</summary>
<p>We left the original <code>workers.dev</code> address running. New API clients use
<code>api.coolcode.ca</code>. Both names reach the same Worker. Ordinary pageviews go directly to
the reporting server. The Worker can still take a backup report at <code>/event-backup</code>.</p>
<p>We can now compare calls by hostname and path. A call to <code>/event</code> alone can’t tell
us which address a client used. These January 1 samples predate that distinction.
The last minute we observe is a lower bound on how long the traffic lasted.</p>
<p><a href="https://github.com/jsdyer/jsdyer.github.io/blob/main/services/reporting-vps/OPERATIONS.md#robotwatch-on-the-vps">How the comparison works</a>
· <a href="https://github.com/jsdyer/robotwatch/blob/main/scripts/singapore-2027-01-01.json">Reviewed window totals</a></p>
</details></section>"""


def check_legacy(sample):
    keys(sample, 'start end post options postSin optionsSin postSG optionsSG views')
    integer(sample['start'], 1246, 1246)
    integer(sample['end'], 1262, 1262)
    for name, value in sample.items():
        if name not in ('start', 'end'):
            integer(value, 10, MAX)
    # Processing centre and address location overlap. Each is a subset
    # of its method total, independently of the pageview payload count.
    for name in ('post', 'options'):
        gap(sample[name], sample[name + 'Sin'])
        gap(sample[name], sample[name + 'SG'])
    gap(sample['post'], sample['views'])


def legacy_chart(sample):
    if sample is None:
        return ''
    post, checks = sample['post'], sample['options']
    total = post + checks
    return f"""<section class="sg-legacy" aria-labelledby="sg-later">
<p class="eyebrow">Later sample · 1 January 2027 UTC</p>
<h4 id="sg-later">How can one report use two calls?</h4>
<p>We measured an older reporting address on the Worker from 20:46 up to 21:02 UTC.
Both the first and last minutes were partial. This separate sample can’t explain the 13:44 spike.</p>
<figure><figcaption><strong>{total:,}</strong> calls to <code>/event</code> returned HTTP 204 for these two methods</figcaption>
<div class="sg-methods" aria-hidden="true" style="grid-template-columns:{checks}fr {post}fr"><i></i><i></i></div>
<ul><li><b>{checks:,} OPTIONS</b> · {100*checks/total:.1f}%</li><li><b>{post:,} POST</b> · {100*post/total:.1f}%</li></ul>
</figure>
<p>A browser may first ask permission to send data across sites (OPTIONS), then send the report (POST).
We saw <b>{sample['views']:,} pageview reports</b> among the POSTs. A permission check carries no pageview.
We can’t pair the two calls or tell whether a program replayed old requests from these totals.</p>
<table><caption>Two ways a call could show up under Singapore</caption>
<thead><tr><th scope="col">Location signal</th><th scope="col">OPTIONS</th><th scope="col">POST</th></tr></thead>
<tbody><tr><th scope="row">Worker ran there</th><td>{sample['optionsSin']:,}</td><td>{sample['postSin']:,}</td></tr>
<tr><th scope="row">Address mapped there</th><td>{sample['optionsSG']:,}</td><td>{sample['postSG']:,}</td></tr></tbody></table>
<p>A call can appear in both rows. Adding them would risk counting it twice.</p>
<details><summary>Did the backup take over?</summary>
<p>The older Worker address still accepts reports. Current pages normally send them directly to CoolCode’s server.
If delivery fails, the emergency Worker address is <code>/event-backup</code>.
This sample covers only the older Worker route. Seeing it in use doesn’t establish an outage.</p>
<p>Our server stored aggregate counts by route, method and response code. A 204 response has no content.
Privacy preferences and interruptions in collection can leave gaps. Reports do not measure distinct visitors.</p>
</details></section>"""


def check_pulse(panel):
    keys(panel, 'first later')
    for key, expected in (('first',824), ('later',1183)):
        row = panel[key]
        require(isinstance(row,list) and len(row) == 4)
        hour, minute, count, ten = row
        integer(minute, expected, expected)
        for n in (hour, count, ten):
            integer(n, 10, MAX)
        gap(hour, count)
        gap(count, ten)


def pulse_chart(panel):
    if panel is None:
        return ''
    first, later = panel['first'], panel['later']
    high_hour = max(first[0], later[0])
    high_minute = max(first[2], later[2])

    def bar(label, reading, total, scale, highlight=None):
        segment = (f'<i style="width:{100*highlight/total:.6f}%"></i>' if highlight is not None else '')
        return (f'<div class="sg-pulse-label"><b>{label}</b><span>{reading}</span></div>'
                f'<div class="sg-pulse-track" aria-hidden="true"><div style="width:{100*total/scale:.6f}%">'
                f'{segment}</div></div>')

    def peak(row):
        _, minute, count, ten = row
        return bar(f'{minute//60:02}:{minute%60:02} UTC',
                   f'{ten:,} of {count:,} in 10 seconds ({100*ten/count:.1f}%)', count, high_minute, ten)

    if later[0] < first[0]:
        lead = f'The later hour had {100*(first[0]-later[0])/first[0]:.1f}% fewer recorded pageviews.'
    elif later[0] > first[0]:
        lead = f'The later hour had {100*(later[0]-first[0])/first[0]:.1f}% more recorded pageviews.'
    else:
        lead = 'Both hours had the same number of recorded pageviews.'
    if later[2] == later[3]:
        lead += f' All {later[2]:,} reports in its busiest minute arrived within ten seconds.'
    return f"""<section class="sg-pulse" aria-labelledby="sg-pulse-heading">
<p class="eyebrow">Sitewide browser reports · 1 January 2027 UTC</p>
<h4 id="sg-pulse-heading">How much can happen in ten seconds?</h4>
<p>{lead}</p>
<figure>
<figcaption>Pageviews in each hour <small>Scale 0–{high_hour:,}</small></figcaption>
{bar('13:08–14:08 UTC', f'{first[0]:,} views', first[0], high_hour)}
{bar('19:40–20:40 UTC', f'{later[0]:,} views', later[0], high_hour)}
</figure>
<figure class="sg-pulse-zoom">
<figcaption>Busiest minute in each hour <small>Scale 0–{high_minute:,}</small></figcaption>
<p>Full bar = one minute’s views. <b>Green = its busiest ten seconds.</b></p>
{peak(first)}
{peak(later)}
</figure>
<p>The two charts use different scales. Each ten-second count is part of its minute, and each minute is part of its hour.</p>
<p>CoolCode’s server recorded pageviews across the whole site, including automation and reloads.
These counts cover pages that sent reports. Matching times can’t identify a caller or link a pageview to Singapore or to a particular Worker call.</p>
</section>"""


def check_mix(rows, care):
    require(isinstance(rows, list) and len(rows) == 10)
    total = 0
    for row in rows:
        require(isinstance(row, list) and len(row) == 2)
        for count in row:
            integer(count, 10, MAX)
            total += count
    # Only release the full breakdown of the later Care Compass GET total.
    require(total == care)


def mix_chart(rows):
    if rows is None:
        return ''
    counts = [n for row in rows for n in row]
    total, high, low = sum(counts), max(counts), min(counts)

    def bar(n):
        return (f'<td><div><span>{n:,}</span><i aria-hidden="true">'
                f'<b style="width:{100*n/high:.6f}%"></b></i></div></td>')

    body = ''.join(f'<tr>{bar(win)}<th scope="row">{version}</th>{bar(mac)}</tr>'
                   for version, (win, mac) in enumerate(rows, 150))
    return f"""<section class="sg-mix" aria-labelledby="sg-mix-title">
<p class="eyebrow">Care Compass · 19:40–20:40 UTC · 1 January 2027</p>
<h4 id="sg-mix-title">Why did all 20 browser labels appear in one hour?</h4>
<p>Cloudflare recorded <b>{total:,} successful requests</b> for <code>/carecompass/</code>
from addresses it mapped to Singapore. We found each of ten Chrome versions paired with both Windows and Macintosh in the labels
sent with those requests. Counts ranged from <b>{low:,} to {high:,}</b> per pairing.
An even split would average {total/20:,.1f} each.</p>
<div class="sg-mix-plot"><table>
<caption>GET requests with HTTP 200 by reported Chrome version and system.
Both sides start at zero in the middle and extend to {high:,}.</caption>
<thead><tr><th scope="col">Windows</th><th scope="col">Chrome</th><th scope="col">Macintosh</th></tr></thead>
<tbody>{body}</tbody></table></div>
<p><b>Why look for a pattern?</b> A program rotating through a list of browser labels
can produce an even spread like this. Anyone can change those labels.
The pattern alone can’t prove automation, identify a caller or connect these requests to a Worker call.</p>
</section>"""


def check_window(panel, stamp):
    require(stamp == DAY)
    require(isinstance(panel, dict))
    keys(panel, 'version rows ' + ' '.join(set(panel) & {'legacy','pulse','mix','followup','checks'}))
    if 'followup' in panel:
        check_followup(panel['followup'])
    if 'checks' in panel:
        check_headers(panel['checks'])
    if 'pulse' in panel:
        check_pulse(panel['pulse'])
    if 'legacy' in panel:
        check_legacy(panel['legacy'])
    integer(panel['version'], 1, 1)
    rows = panel['rows']
    require(isinstance(rows, list) and len(rows) == len(WINDOWS))
    for row, (start, duration) in zip(rows, WINDOWS):
        require(isinstance(row, list) and len(row) == 8)
        integer(row[0], start, start)
        integer(row[1], duration, duration)
        pair(row[2], row[3])
        for n in row[4:]:
            if n is not None:
                integer(n, 10, MAX)
    if 'mix' in panel:
        check_mix(panel['mix'], rows[2][7])
    # The minute is already inside the first hour. Recheck disclosure by subtraction.
    first, minute = rows[:2]
    for x, y in zip(first[2:], minute[2:]):
        if x is not None and y is not None:
            gap(x, y)
    if first[3] is not None and minute[3] is not None:
        gap(first[2] - first[3], minute[2] - minute[3])


def field_notes(panel):
    if panel is None:
        return ''
    rows = panel['rows']
    header = ''.join(f'<th scope="col">{h//60:02}:{h%60:02}<br><small>{m} min</small></th>'
                     for h, m in WINDOWS)
    def group(title, labels, start):
        result = f'<tr><th colspan="4">{title}</th></tr>'
        for index, label in enumerate(labels, start):
            cells = ''.join(f'<td>{value(row[index])}</td>' for row in rows)
            result += f'<tr><th scope="row">{label}</th>{cells}</tr>'
        return result
    workers = group('Where the Worker ran', ['Worldwide', 'Singapore'], 2)
    zone = group('Web requests from addresses mapped to Singapore',
                 ['Homepage', 'Price Atlas data', 'Event Radar data', 'Care Compass'], 4)
    before, after = rows[0][3], rows[2][3]
    change = ''
    if before and after:
        change = (f'<p>In the hour starting at 13:08 UTC, Singapore handled <b>{before:,}</b> Worker calls. '
                  f'In the hour starting at 19:40 UTC, it handled <b>{after:,}</b>.</p>')
    return f"""<div class="sg-window"><h4>What else was happening at the same time?</h4>
{change}
<table><caption>1 January 2027 · UTC start and duration</caption>
<thead><tr><th scope="col">Measure</th>{header}</tr></thead>
<tbody>{workers}{zone}</tbody></table>
<p>The 13:44 minute falls inside the first hour. It’s a closer look at that hour, so don’t add the columns.
A dash means there’s no published count.</p>
<p>Cloudflare separately estimated successful GET requests (HTTP 200) for two pages and two data files.
Their location comes from the connecting address. A page can load more than one file.
Even identical counts would leave us unable to pair a website request with a Worker call.</p>
<details><summary>Which addresses did we count?</summary>
<p>We compared <code>/</code>, <code>/priceatlas/quick.json</code>, <code>/eventradar/regions.json</code>
and <code>/carecompass/</code>. These selected paths give context for the spike and cover only part of site activity.
The two hour-long windows were chosen after seeing the traffic, so they can’t tell us how typical this was.</p>
</details></div>"""


def write_csv(stage, panels):
    with (stage/'data'/'worker-hours.csv').open('w', encoding='utf-8', newline='') as handle:
        output = csv.writer(handle, lineterminator='\n')
        output.writerow(['version', 'utc_day', 'hour_utc', 'worldwide_calls', 'singapore_calls',
                         'day_peak_minute_utc', 'peak_worldwide_calls', 'peak_singapore_calls'])
        for stamp, study in sorted(panels.items()):
            p = study['peak']
            for h, (calls, sin) in enumerate(zip(study['hours'], study['singapore'])):
                peak = [None]*3
                if p and p['minute']//60 == h:
                    peak = [f"{h:02}:{p['minute']%60:02}", p['calls'], p['singapore']]
                output.writerow([1, stamp, f'{h:02}', calls, sin, *peak])


def lead(study):
    p = study['peak']
    if p and p['singapore'] is not None:
        time = f"{p['minute']//60:02}:{p['minute']%60:02}"
        return (f"At {time} UTC, the busiest minute worldwide, Cloudflare ran "
                f"<b>{p['singapore']:,} of {p['calls']:,}</b> calls in Singapore "
                f"({100*p['singapore']/p['calls']:.1f}%).")
    h = max((i for i, n in enumerate(study['singapore']) if n is not None),
            key=lambda i: study['singapore'][i])
    return (f"The largest published Singapore count came in the hour starting at {h:02}:00 UTC. "
            f"That centre handled <b>{study['singapore'][h]:,} of {study['hours'][h]:,}</b> calls worldwide.")


def value(n):
    return f'{n:,}' if n is not None else '—'


def table(study):
    rows = ''.join(f'<tr><th scope="row">{h:02}:00</th><td>{value(t)}</td><td>{value(s)}</td></tr>'
                   for h, (t, s) in enumerate(zip(study['hours'], study['singapore'])))
    return ('<table><caption>1 January 2027 · Calls by hour · Dashes mean no published figure</caption>'
            '<thead><tr><th>UTC start</th><th>Worldwide</th><th>Singapore</th></tr></thead>'
            f'<tbody>{rows}</tbody></table>')


INTRO = ('CoolCode uses a small program called a Worker to answer API requests, handle backup reports '
         'and run scheduled jobs. Each time the program runs counts as one call. One page can make several calls.')
METHOD = """<p><b>What can we tell?</b> SIN is Cloudflare’s code for its Singapore data centre.
It tells us where Cloudflare processed a call. Routing and proxies can separate that location from
the caller. We can’t identify a person, a company or a bot from these counts.</p>
<p><b>Why look here?</b> Moving the database to a server changed where we save reports.
An old page, a retry or a browser checking permissions can still call the Worker.
These totals alone can’t distinguish those possibilities or prove a replay.</p>
<p>Figures are estimates for one visitor API Worker, including scheduled jobs. The hourly chart uses UTC clock hours.
Singapore calls are included in the worldwide total. We withhold small groups and counts that would expose them.
A gap can also mean missing measurements. It never establishes a quiet hour.</p>"""
SOURCES = """<p class="quiet"><a href="./data/worker-hours.csv" download>Hourly figures (CSV)</a> · <a href="./data/requests.json">Source data</a> · <a href="https://developers.cloudflare.com/workers/observability/metrics-and-analytics/">Cloudflare metrics</a> · <a href="#allowance">Daily limits</a></p>"""


def render(stage, page, requests, origin, links, slugs, today):
    latest = (today - timedelta(days=2)).isoformat()
    panels = {}
    window = None
    for packet in requests['days']:
        if 'workerWindow' in packet:
            require(packet['day'] <= latest)
            check_window(packet['workerWindow'], packet['day'])
            window = packet['workerWindow']
        if 'workerStudy' in packet:
            require(date.fromisoformat(packet['day']).isoformat() == packet['day'] <= latest)
            check_study(packet['workerStudy'])
            panels[packet['day']] = packet['workerStudy']
    write_csv(stage, panels)
    study = panels.get(DAY)
    ready = study and any(n is not None for n in study['singapore'])
    chart = '<div id="sg-chart"></div>' if panels else ''
    snapshot = next((r for r in window['rows'][1::-1] if r[3] is not None), None) if window else None
    if not ready and snapshot is None:
        wait = ('The 1 January 2027 case can appear after 3 January at 00:00 UTC, once the archive verifies the figures.'
                if latest < DAY else 'We’re waiting for a publishable Singapore breakdown for 1 January 2027.')
        earlier = f'<p>{INTRO}</p>{chart}{METHOD}{SOURCES}' if panels else ''
        pending = f"""<section class="chapter box sg" id="singapore" aria-labelledby="sg-title">
<p class="eyebrow">Cloudflare · Worker calls</p>
<h2 id="sg-title">How busy was the Singapore data centre?</h2>
<p>{wait} The location describes where a program ran. People making requests could be anywhere.</p>{earlier}</section>"""
        return page.replace('<!-- Singapore preview -->', pending).replace('<!-- Singapore study -->', '')
    title = 'How much of the rush passed through Singapore?'
    if snapshot:
        start, duration, calls, sin = snapshot[:4]
        span = 'minute' if duration == 1 else 'hour'
        summary = (f"In the {span} starting at {start//60:02}:{start%60:02} UTC, "
                   f"Cloudflare ran <b>{sin:,} of {calls:,}</b> calls in Singapore ({100*sin/calls:.1f}%).")
    else:
        summary = lead(study)
    hours = table(study) if study else ''
    reading = (f'<details><summary>Read the case figures as a table</summary>{hours}</details>' if study
               else '<p>We have selected intervals for this case. The full hourly breakdown is missing.</p>')
    notes = field_notes(window)
    if window:
        notes += mix_chart(window.get('mix'))
        notes += pulse_chart(window.get('pulse')) + legacy_chart(window.get('legacy'))
        notes += followup_chart(window.get('followup'), window.get('checks'))
        if window.get('followup'):
            review = Path(__file__).with_name('singapore-2027-01-01.json')
            notes += timing_notes(json.loads(review.read_text(encoding='utf-8')), window['followup'])
    section = f"""<section class="box paper study" id="singapore" data-name="Singapore · Cloudflare"
data-day="{DAY}" aria-labelledby="sg-title" data-keywords="Worker calls API automation location SIN retry cost replay cache">
<p class="eyebrow">1 January 2027 UTC · Visitor API</p>
<h3 id="sg-title" tabindex="-1">{title}</h3>
<div class="actions"><a href="./cases/{SLUG}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print study</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
<p class="sg-lead">{summary}</p><p>{INTRO}</p>{chart}
{reading}
{notes}{METHOD}{SOURCES}<p class="print-link">{origin}cases/{SLUG}/</p></section>"""
    url = f'{origin}cases/{SLUG}/'
    sources = SOURCES.replace('href="./data/', 'href="../../data/').replace('href="#', 'href="../../#')
    article = f"""<!doctype html><html lang="en-CA"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Robot Watch</title><link rel="canonical" href="{url}">
<meta name="description" content="A comparison of CoolCode’s Visitor API calls worldwide and in Singapore on 1 January 2027, with evidence and limits.">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css"><link rel="stylesheet" href="../../singapore.css">
</head><body><main class="study-page box paper sg">
<a href="../../#singapore">Explore the case in Robot Watch →</a>
<p class="eyebrow">1 January 2027 UTC · Visitor API</p><h1>{title}</h1>
<p class="sg-lead">{summary}</p><p>{INTRO}</p>{hours or reading}
{notes}{METHOD}{sources}<p>By Jeffrey Dyer · <a href="/">CoolCode.ca</a> · <a href="/report/?tool=robotwatch">Corrections</a></p>
</main></body></html>"""
    dest = stage/'cases'/SLUG
    dest.mkdir(parents=True)
    (dest/'index.html').write_text(article, encoding='utf-8')
    links.insert(0, f'<li><a href="./cases/{SLUG}/">Singapore · {DAY} · Visitor API study</a></li>')
    slugs.append(SLUG)
    preview = f'<aside class="box sg"><p class="eyebrow">Singapore · 1 Jan 2027 UTC</p><p>{summary} <a href="#singapore">Open the case →</a></p></aside>'
    return page.replace('<!-- Singapore preview -->', preview).replace('<!-- Singapore study -->', section)
