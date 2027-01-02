#!/usr/bin/env python3
"""Build a browser tool using Python's standard library; no network required."""
from html import escape
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
from urllib.parse import urlsplit

from navigation import finish_navigation
from search_metadata import add_search_metadata

ROOT = Path(__file__).resolve().parents[1]
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def metadata(root=ROOT):
    tool = json.loads((root / "tool.json").read_text(encoding="utf-8"))
    required = {"id", "title", "description", "category", "tags", "icon", "url", "source", "hosting", "access", "data_info"}
    if not isinstance(tool, dict) or set(tool) != required:
        raise ValueError("tool.json has missing or unknown fields")
    for key in required - {"tags", "data_info"}:
        if not isinstance(tool[key], str) or not tool[key].strip():
            raise ValueError(f"tool.json: {key} must be a nonempty string")
    if not SLUG.fullmatch(tool["id"]) or tool["url"] != f'/{tool["id"]}/' or tool["hosting"] != "project":
        raise ValueError("Use a lowercase tool ID, matching /id/ URL and project hosting")
    if not isinstance(tool["tags"], list) or not all(isinstance(t, str) and t.strip() for t in tool["tags"]):
        raise ValueError("tags must be an array of nonempty strings")
    if tool["access"] != "browser":
        raise ValueError("This starter produces an immediately usable browser tool; use access: browser")
    info = tool["data_info"]
    if (not isinstance(info, dict) or info.get("mode") not in ("snapshot", "live", "local", "reference", "mixed")
            or not isinstance(info.get("detail"), str) or not info["detail"].strip()):
        raise ValueError("Describe the tool's inputs for its homepage card in data_info")
    guide = (root / "README.md").read_text(encoding="utf-8")
    begin, end = "<!-- coolcode:guide -->", "<!-- /coolcode:guide -->"
    if guide.count(begin) != 1 or guide.count(end) != 1 or not guide.partition(begin)[2].partition(end)[0].strip() or guide.index(begin) > guide.index(end):
        raise ValueError("Include a practical README note between the coolcode:guide markers")
    source = urlsplit(tool["source"])
    if source.scheme != "https" or not source.hostname or source.username is not None or any(c.isspace() for c in tool["source"]) or "\\" in tool["source"]:
        raise ValueError("source must be an HTTPS URL without credentials or whitespace")
    return tool


def software(case):
    """Permanent case pages work without JavaScript or another archive fetch."""
    from refresh import FAMILIES
    rows = case.get('agents')
    if not rows:
        return ('<p>No software breakdown was published for this case. Older bursts and those '
                'with incomplete or small groups can lack labels. Daily crawler counts cover all '
                'participating tools and cannot identify the software in this burst.</p>')
    items = []
    for row in rows:
        family, views = row['family'], row['views']
        label = 'Automation signal' if family in FAMILIES else 'Browser family'
        if family in ('Unknown', 'Other'):
            label = 'No recognised browser'
        items.append(f'<li><b>{escape(family)}</b> · {views:,} views ({100*views/case["views"]:.1f}%) · {label}</li>')
    hidden = case['views'] - sum(r['views'] for r in rows)
    note = f' {hidden:,} views have labels withheld to protect small groups.' if hidden else ''
    return ('<p>A user agent describes the software requesting a page. Each view has one label. '
            'A recognised automation signal takes priority over a browser name. Shares use all views in this burst.</p>'
            '<ul>' + ''.join(items) + '</ul><p>Labels need at least ten views.' + note +
            ' Software can imitate a browser name, so these labels cannot establish who visited.</p>')


def network_checks(case):
    """Use only complete counts attached to the published software names."""
    rows = [row for row in case.get('agents', []) if 'network' in row]
    if not rows:
        return ('<p>No network check was published for this case. The first five cases predate the check '
                'and the archive has no addresses to check later. A missing list, incomplete checks or '
                'small groups can also leave a case without results.</p>')
    items = []
    for row in rows:
        check = row['network']
        items.append(f'<li><b>{escape(row["family"])}</b> · {check["match"]:,} of {row["views"]:,} views '
                     f'came from networks on the list ({100*check["match"]/row["views"]:.1f}%). '
                     f'{check["outside"]:,} came from outside it.</li>')
    return ('<p>For these names, CoolCode compared the source of each report with the networks '
            'published for the named crawler.</p><ul>' + ''.join(items) + '</ul>'
            '<p>A match supports the claim but cannot prove who sent a request or why. A network '
            'outside the list doesn’t prove a fake name. Lists can change.</p>')


def block_table(case):
    """The rolling peak starts at zero. Blank chart slots have no implied value."""
    status = case.get('blockStatus', {})
    largest = max(case['bins'].values())
    slots = sorted(int(key) for key in set(case['bins']) | set(status))
    def gap(message):
        return ('<tr><td colspan="3" style="text-align:center;font-size:.84em;'
                'background:repeating-linear-gradient(-45deg,#eeeaf5 0 2px,transparent 2px 7px)">'
                + message + '</td></tr>')
    rows = []
    if slots[0] > -8:
        rows.append(gap('Earlier counts not published'))
    previous = slots[0] - 1
    for block in slots:
        if block > previous + 1:
            rows.append(gap(f'{(block - previous - 1)*5} min gap in published counts'))
        previous = block
        key = str(block)
        start = f'{block*5:+} min' if block else 'Peak'
        state = status.get(key)
        count = case['bins'].get(key)
        if count is not None:
            value = f'{count:,}'
            bar = f'<span aria-hidden="true" style="width:{count/largest*100:.2f}%"></span>'
        else:
            value = {'zero': '0', 'low': 'Fewer than 10'}[state]
            bar = ''
        checked = 'Checked' if state else 'Unconfirmed'
        rows.append(f'<tr><th scope="row">{start}</th><td>{bar}</td><td>{value}<small>{checked}</small></td></tr>')
    if slots[-1] < 8:
        rows.append(gap('Later counts not published'))
    if 'blockStatus' not in case:
        note = 'This older case predates the five-minute receiver checks.'
    elif not status:
        note = 'No five-minute block in this case has confirmed receiver coverage.'
    else:
        note = ('Checked means the receiver reported healthy every ten seconds for all five minutes. '
                'Zero means it recorded no views during that block. Small counts are shown as 1–9 when safe.')
    if status.get('0') == 'count' and status.get('-1') in ('count','zero','low'):
        before = {'zero':'0','low':'Fewer than 10'}.get(status['-1'], f"{case['bins'].get('-1',0):,}")
        headline = f'<p><strong>{before} views → {case["peak"]:,} views</strong> in consecutive five-minute blocks.</p>'
        for offset in range(1, 9):
            state = status.get(str(-offset))
            if state != 'count':
                if offset > 1 and state in ('low','zero'):
                    quiet = 'Fewer than 10' if state == 'low' else '0'
                    headline += f'<p>{quiet} views in the block starting {offset*5} minutes before the peak.</p>'
                break
    else:
        headline = '<p>No independently checked comparison with the previous five minutes.</p>'
    if 'blockStatus' not in case and slots[0] < 0:
        first = case['bins'][str(slots[0])]
        headline += (f'<p>The first published block already had {first:,} views. '
                     'We don’t know whether traffic was quiet before that.</p>')
    return (headline + '<table><caption>Five-minute blocks relative to the peak</caption>'
            '<thead><tr><th scope="col">Start</th><th scope="col">Volume</th><th scope="col">Views</th></tr></thead>'
            '<tbody>' + ''.join(rows) + '</tbody></table>'
            '<p>The peak starts at minute 0 and ends just before +5. Nearby blocks can extend outside the burst. '
            'The longest bar marks the largest count shown.</p>'
            '<p>' + note + ' Unconfirmed counts may be incomplete. Stripes mark missing context. Do not fill gaps with zeroes.</p>')


def export_daily(directory, archive, reviews, http=None):
    """Reproduce only validated published cells. No inference or joins on people."""
    import csv
    by_day = {r['day']:r for r in reviews['days']}
    packets = {r['day']:r for r in http['days']} if http else {}
    coverage = {r['day']:r for r in archive['coverage']}
    columns = ['version','utc_day','burst_scan_minutes','http_start_utc','http_sampled',
               'http_requests','http_named_automation','browser_start_utc','browser_pageviews',
               'browser_flagged','browser_eligible','counter_eligible','counter_short_bursts',
               'counter_distributed','counter_kept','same_eligible_total','http_coolcode_checks']
    with (directory/'daily.csv').open('w', encoding='utf-8', newline='') as output:
        writer = csv.writer(output, lineterminator='\n')
        writer.writerow(columns)
        for stamp in sorted(by_day.keys() | coverage.keys()):
            scan = coverage.get(stamp, {})
            pair = scan.get('comparison', {})
            counter = by_day.get(stamp, {})
            launch = stamp == '2026-12-25'
            same = None
            checks = None
            packet = packets.get(stamp)
            if (pair and packet and not packet['partial'] and not packet.get('checksPartial')
                    and packet['sampled'] == pair['sampled']):
                names = {r['family']:r['requests'] for r in packet['bots']}
                own = names.get('CoolCode checks')
                if (own and sum(names.values()) == pair['named'] and pair['requests']>own
                        and all(n==0 or n>=10 for n in (pair['named']-own,pair['requests']-own))):
                    checks = own
            if pair and counter and not launch:
                same = int(pair['opens'] == counter['eligible'])
            writer.writerow([1, stamp, scan.get('minutes'),
                             ('07:09:07' if launch else '00:00:00') if pair else None,
                             int(pair['sampled']) if pair else None, pair.get('requests'), pair.get('named'),
                             ('07:09:00' if launch else '00:00:00') if pair else None,
                             pair.get('views'), pair.get('flagged'), pair.get('opens'),
                             counter.get('eligible'), counter.get('short'), counter.get('distributed'),
                             counter.get('kept'), same, checks])
    hashes = {key:hashlib.sha256((directory/key).read_bytes()).hexdigest()
              for key in ('archive.json','open-reviews.json','daily.csv')}
    if http is not None:
        hashes['requests.json']=hashlib.sha256((directory/'requests.json').read_bytes()).hexdigest()
    (directory/'daily-release.json').write_text(json.dumps({
        'version':1, 'sha256':hashes, 'timeZone':'UTC', 'dailyEnd':'next midnight, exclusive',
        'methods':'https://coolcode.ca/robotwatch/#daily-method',
        'emptyCell':'no published value', 'httpSampled':'1 indicates estimates',
        'sameEligibleTotal':'1 = matching counts, 0 = mismatch, blank = no full-date pair'
    },indent=2)+'\n',encoding='utf-8')


def build(root=ROOT):
    from refresh import validate, keys, integer
    from datetime import datetime, timezone, timedelta
    from request_history import check
    from probe_export import export_probes
    import singapore, api_launch, identity_pages, bot_claims, certificate_watch
    from usage_export import export_usage
    import distributed_cases, distributed_pages, open_reviews, tactics
    import mirendil, studies, behaviour, comparison, patterns, pattern_pages, http_cases, http_case_pages
    tool=metadata(root)
    output=root/'dist'
    web=root/'web'
    if web.is_symlink() or output.is_symlink() or any(p.is_symlink() for p in web.rglob('*')):
        raise ValueError('Do not build through symlinks')
    archive=json.loads((web/'data/archive.json').read_text())
    validate(archive)
    requests=json.loads((web/'data/requests.json').read_text())
    today = datetime.now(timezone.utc).date()
    experiments = studies.check(requests.pop('studies', studies.EMPTY), today)
    observations = behaviour.check(requests.pop('behaviour', behaviour.EMPTY), today)
    field = patterns.check(requests.pop('patterns', patterns.EMPTY), today)
    distributed = distributed_cases.check(requests.pop('distributed', distributed_cases.EMPTY), today)
    packet = bot_claims.publication(requests.pop('botClaims', bot_claims.EMPTY), archive['bots'], today)
    certificates = certificate_watch.publication(requests.pop('certificateWatch', certificate_watch.EMPTY), today)
    reviews = open_reviews.check(requests.pop('openReviews', open_reviews.EMPTY), today)
    automatic = http_cases.check(json.loads((web/'data/http-cases.json').read_text()), today)
    reviewed = requests.pop('comparison', None)
    if reviewed is not None:
        comparison.check(reviewed, today)
    check(requests,today-timedelta(days=2),stored=True)
    review_case = mirendil.published_case(requests)
    if not review_case:
        reviewed = None
    observations = dict(observations, caseReady=reviewed is not None)
    status=json.loads((web/'data/status.json').read_text())
    keys(status,'version checked_at cases last_released_day')
    if status['cases']!=len(archive['cases']) or not datetime.fromisoformat(status['checked_at'].replace('Z','+00:00')).tzinfo:
        raise ValueError('Inconsistent check record')
    origin='https://coolcode.ca/robotwatch/'
    dates=sorted({r['day'] for r in archive['cases']+archive['coverage']})
    dataset={"@type":"Dataset","@id":origin+'#dataset',"name":"Robot Watch · CoolCode traffic bursts",
        "description":"Dated aggregate tool bursts with at least 100 reported pageviews in five minutes. Includes delayed automation evidence when available. Coverage can be partial.",
        "url":origin,"isAccessibleForFree":True,"creator":{"@type":"Person","name":"Jeffrey Dyer"},
        "temporalCoverage":dates[0]+'/'+dates[-1],"dateModified":archive['updated'],
        "distribution":{"@type":"DataDownload","encodingFormat":"application/json","contentUrl":origin+'data/archive.json'}}
    with tempfile.TemporaryDirectory(prefix='robotwatch-') as tmp:
        stage=Path(tmp)/'site'
        shutil.copytree(web,stage)
        outputs = [('certificate-watch', certificates), ('bot-claims', packet), ('requests', requests), ('distributed-cases', distributed), ('open-reviews', reviews),
                   ('studies', experiments), ('behaviour', observations), ('patterns', field)]
        # Only a validated case may publish the optional comparison file.
        (stage/'data/comparison.json').unlink(missing_ok=True)
        if reviewed is not None:
            outputs.append(('comparison', reviewed))
        for name, data in outputs:
            (stage/'data'/f'{name}.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
        export_daily(stage/'data', archive, reviews, requests)
        export_probes(stage/'data', requests)
        export_usage(stage/'data', requests)
        path=stage/'index.html'
        page=path.read_text()
        for token in ('data-coolcode-commitments','/assets/tool-metrics.js','/report/?tool=robotwatch','data/archive.json','id="method"'):
            if token not in page:
                raise ValueError('Missing '+token)
        page=add_search_metadata(page,tool,category='EducationalApplication',datasets=[dataset])
        # Permanently addressable plain HTML versions work without JavaScript.
        links=[]
        for case in archive['cases']:
            ident=case['id']
            dest=stage/'cases'/ident
            dest.mkdir(parents=True)
            title=escape(case['name'])+' traffic spike · '+case['day']+' · Case '+ident.rsplit('-',1)[-1]
            links.append(f'<li><a href="./cases/{ident}/">{title} · {case["views"]:,} views</a></li>')
            evidence='No reliable tool-level screening result is available for this burst.'
            if case['kind']=='context':
                evidence=f'All {case["all"]:,} tool views across CoolCode carried a crawler or link-preview signature during this interval. This is indirect evidence.'
            elif case['kind']=='direct':
                evidence=f'{case["flags"]:,} of {case["checked"]:,} screened pageviews had automation signals.'
                if case['checked']==case['views']:
                    evidence+=f' A chart excluding those flagged views would show {case["views"]-case["flags"]:,} views for this burst. Automation can still slip through.'
            reach=(f"We estimate {case['reach']} distinct IP addresses across the burst."
                   if case['reach'] else "No address estimate is available for the whole burst.")
            if case['peakReach']:
                reach+=f" The peak five minutes had an estimated {case['peakReach']} distinct IP addresses."
            if case['reach'] or case['peakReach']:
                slots="65,536" if case['day']>='2027-01-02' else "4,096"
                reach+=(f" Two addresses can share one of {slots} counting slots, so the count is an estimate. "
                        "We group estimates in bands of 25 for privacy. These bands are not confidence intervals. "
                        "A person may use multiple addresses and one address may serve many people.")
            samples=case['health']
            impact=(f"{samples['samples']} homepage checks overlapped this burst. {samples['failures']} failed and {samples['slow']} took at least two seconds to respond."
                    if samples else "No independent homepage checks are available for this interval.")
            share=100*case['peak']/case['views']
            url=origin+'cases/'+ident+'/'
            article=f"""<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Robot Watch</title>
<meta name="description" content="{title}. See how {case['views']:,} pageviews compare with a five-minute peak of {case['peak']:,}. Review the evidence for automation.">
<link rel="canonical" href="{url}"><link rel="icon" href="../../favicon.svg">
<style>body{{background:#faf7f0;color:#211f38;font:1.1rem/1.6 system-ui,sans-serif;max-width:43rem;margin:3em auto;padding:0 1em}}h1{{font-size:clamp(2rem,6vw,3rem);line-height:1.1;letter-spacing:-.04em}}a{{color:#4c338f}}th,td{{padding:.5rem 1rem;text-align:left;border-bottom:1px solid #b7b4c1}}table{{border-collapse:collapse;background:white;width:100%}}td:nth-child(2){{width:40%;padding-inline:0}}td small{{display:block;font-size:.75em;color:#524c61}}@media(max-width:32rem){{th,td{{padding:.35rem}}td:nth-child(2){{width:25%}}}}td span{{display:block;background:#47326e;min-width:2px;height:1rem;print-color-adjust:exact}}td:last-child{{text-align:right}}caption{{text-align:left;font-weight:700;margin-bottom:1em}}</style></head><body>
<main><a href="../../#case={ident}">Open interactive replay →</a><h1>{title}</h1>
<p>{case['views']:,} pageviews over {case['duration']} {'minute' if case['duration']==1 else 'minutes'}. The busiest five-minute window held {case['peak']:,} views, peaking at {case['peak1']:,} in one minute. Dates are UTC.</p>
<p><strong>{share:.1f}%</strong> of the burst fell in the peak window. If the views in the busiest minute had arrived evenly, they would have been about <strong>{60/case['peak1']:.2g} seconds apart</strong>. Actual spacing is unknown.</p>
{block_table(case)}
<h2>Evidence</h2><p>{evidence}</p><p>{reach}</p>
<h2>User agents in this burst</h2>{software(case)}
<h2>Did the network fit the crawler’s name?</h2>{network_checks(case)}
<p><a href="../../#agent-method">How we check names and networks</a> · <a href="../../#quiz">Try the bot quiz</a></p>
<h2>Service impact</h2><p>{impact} A burst alone cannot establish intent or an outage.</p>
<p>Source · <a href="../../data/archive.json">CoolCode archive</a> · <a href="../../#method">Methods</a> · <a href="/report/?tool=robotwatch">Corrections</a></p>
<p>By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p></main></body></html>"""
            (dest/'index.html').write_text(article)
        # An editorial case has a permanent URL too, but no tool or peak.
        # Use the same reviewed prose as the interactive reader.
        slug='2026-12-25-christmas-crawl'
        dest=stage/'cases'/slug
        dest.mkdir(parents=True)
        study=page.split('<div class="study-text">',1)[1].split('</div>',1)[0]
        study=study.replace('href="#coolcode-checks"','href="../../#coolcode-checks"').replace('href="#downloads"','href="../../#downloads"')
        title='Christmas Day 2026 · Why only 120 opens?'
        (dest/'index.html').write_text(f"""<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Robot Watch</title>
<meta name="description" content="Why did a busy site show only 120 opens on Christmas Day? Compare browser pageviews with HTTP requests and see how a crawler can affect each count.">
<link rel="canonical" href="{origin}cases/{slug}/">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../style.css"></head>
<body><main class="study-page box paper">
<a href="../../#christmas-crawl">Open the interactive study →</a>
<p class="eyebrow">Robot Watch · Sitewide study · 25 December 2026 UTC</p>
<h1>How can a busy site show only 120 opens?</h1>{study}
<h2>Try it with one reader</h2>
<p>One page and four supporting files make five requests. Add 1,000 page fetches by a crawler that runs no scripts. That makes 1,005 HTTP requests. Only the reader’s browser reports an open in this example.</p>
<p><a href="../../#christmas-crawl">Change the example and compare published days</a> · <a href="../../#requests">Inspect HTTP activity</a></p>
<h2>Sources</h2><p>CoolCode homepage counter and Cloudflare dashboard, December 25, 2026. The example is simulated. The <a href="../../data/archive.json">browser archive</a> and <a href="../../data/requests.json">HTTP archive</a> release comparable figures after the day closes and the publication delay passes.</p>
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>""")
        links.insert(0,f'<li><a href="./cases/{slug}/">{title} · Sitewide study</a></li>')
        study_slugs=[slug]
        # Only published HTTP evidence may add a study. Leave burst data untouched.
        section=''
        if review_case:
            replay=review_case[0].get('trails',{}).get('replay')
            section,article=mirendil.render(review_case,requests['names'],origin,replay,experiments,reviewed)
            if reviewed:
                page=page.replace('</head>', mirendil.comparison_assets('./') + '</head>')
                page=page.replace('<!-- approved replay link -->',
                    '<p><a href="#mirendilbot">Compare MirendilBot and KeenableBot →</a> · Replay the directories</p>')
            if replay:
                page=page.replace('<!-- approved replay link -->',
                    '<p><a href="#mirendilbot">Play the airport crawl →</a> · A closer look at one reviewed case</p>')
                page=page.replace('</head>', '<link rel="stylesheet" href="./replay.css">'
                                  '<script defer src="./replay.js"></script></head>')
            dest=stage/'cases'/mirendil.SLUG
            dest.mkdir(parents=True)
            (dest/'index.html').write_text(article)
            study_slugs.append(mirendil.SLUG)
            names = 'MirendilBot and KeenableBot' if reviewed else mirendil.FAMILY
            links.insert(1,f'<li><a href="./cases/{mirendil.SLUG}/">{names} · {mirendil.DAY} · Sitewide study</a></li>')
        page=page.replace('<!-- released HTTP study -->',section)
        page=pattern_pages.render(stage, page, field, origin, links, study_slugs)
        page=http_case_pages.render(stage, page, automatic, origin, links, study_slugs)
        page=distributed_pages.render(stage, page, distributed, origin, links, study_slugs)
        page=singapore.render(stage, page, requests, origin, links, study_slugs, today)
        page=api_launch.render(stage, page, origin, links, study_slugs, today)
        page=identity_pages.render(stage, page, origin, links, study_slugs, today, packet, archive['bots'], certificates=certificates)
        page=tactics.render(page, experiments, automatic, distributed)
        index='<details><summary>Permanent case pages</summary><ul>'+''.join(links)+'</ul></details>'
        page=page.replace('<!-- common-use-links -->',index)
        checked=escape(status['checked_at'][:16].replace('T',' '))
        released='Last automatic release covers '+escape(status['last_released_day'])+' UTC.' if status['last_released_day'] else 'Waiting for the first delayed daily release.'
        page=page.replace('<p id="collector-status"></p>',f'<p id="collector-status">Last archive check · {checked} UTC. {released}</p>')
        # One cached copy of the old replay would make a new page quietly
        # ignore the receiver checks. Version code and styles by content.
        for asset in ('app.js','requests.js','probe-watch.js','probe-watch.css','traffic-lens.js','traffic-lens.css','burst-window.js','burst-window.css','named-traffic.js','named-traffic.css','activity-clock.js','activity-clock.css','campaigns.js','campaigns.css','allowance.js','allowance.css','singapore.js','singapore.css'):
            stamp=hashlib.sha256((stage/asset).read_bytes()).hexdigest()[:16]
            page=page.replace(f'"./{asset}"', f'"./{asset}?v={stamp}"')
        path.write_text(page)
        (stage/'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+origin+part+'</loc></url>' for part in ['', 'libraries/']+['cases/'+s+'/' for s in study_slugs]+['cases/'+c['id']+'/' for c in archive['cases']])+'</urlset>')
        finish_navigation(stage)
        (stage/'.nojekyll').touch()
        if output.exists():
            shutil.rmtree(output)
        shutil.copytree(stage,output)
    print('Built Robot Watch with',len(links),'permanent case pages')


if __name__=='__main__':
    build()
