"""Permanent and searchable cases for distributed tool opens, separate from HTTP counts."""
from html import escape
import json

from refresh import require


def assets(prefix):
    return (f'<link rel="stylesheet" href="{prefix}distributed-case.css">'
            f'<script type="module" src="{prefix}distributed-replay.mjs"></script>')


def render(stage, page, packet, origin, links, study_slugs):
    sections, recent = [], ''
    for row in sorted(packet['cases'], key=lambda c: c['day'], reverse=True):
        date, opens = row['day'], row['opens']
        slug = date + '-distributed-opens'
        url = origin + 'cases/' + slug + '/'
        anchor = 'auto-' + slug
        title = f'{opens:,} opens across {row["networks"]:,} networks'
        label = 'Distributed tool opens · ' + date + ' UTC'
        keywords = 'browser automation growth distributed opens ' + ' '.join(t['tool'] for t in row['tools'])
        lead = ('These browser reports passed the initial checks for automation and quick bursts. '
                'Several tools then saw a similar pattern over a longer period. CoolCode set these opens '
                'aside when measuring growth. The original counts remain intact.')
        limits = ('A network can serve many readers. A shared link or missing interaction reports can also '
                  'create a pattern like this. We can’t identify a crawler or count people from these figures.')
        payload = json.dumps(row, separators=(',', ':'))
        chart = f'<div data-distributed-case="{escape(payload)}"></div>'
        observations = ''.join(f'<li>{item["tool"]} · {item["opens"]:,} opens</li>' for item in row['tools'])
        fallback = f'<details><summary>Published tool counts</summary><ul>{observations}</ul></details>' if observations else ''
        sections.append(f"""<section class="box paper study" data-auto="distributed" id="{anchor}" data-day="{date}" data-name="Distributed opens" data-keywords="{escape(keywords)}" aria-labelledby="title-{slug}">
<div class="flex"><p class="eyebrow">{date} UTC</p><span class="badge">Distributed opens</span></div>
<h3 id="title-{slug}">{title}</h3>
<div class="actions"><a href="./cases/{slug}/">Permanent page</a><button data-study-copy>Copy link</button><button data-study-print>Print case</button></div>
<p class="quiet small" data-study-feedback role="status"></p>
<p>{lead}</p>{chart}<noscript>{fallback}</noscript><p>{limits}</p>
<p class="quiet"><a href="#distributed-method">How did this qualify?</a> · <a href="./cases/{slug}/record.json">Case data</a></p>
<p class="print-link">{url}</p></section>""")
        article = f"""<!doctype html><html lang="en-CA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{label} · {title} · Robot Watch</title><meta name="description" content="{escape(lead)}">
<link rel="canonical" href="{url}"><link rel="icon" href="../../favicon.svg">
<link rel="stylesheet" href="../../style.css">{assets('../../')}</head>
<body><main class="study-page box paper">
<a href="../../#{anchor}">Open this case in Robot Watch →</a>
<p class="eyebrow">{label}</p><h1>{title}</h1>
{chart}<p>{lead}</p>{fallback}<p>{limits}</p>
<p>Source · CoolCode’s delayed browser reports · <a href="./record.json">Case data</a> · <a href="../../#distributed-method">Detection rules and limits</a></p>
<p><a href="../../#archive">All case files</a> · By Jeffrey Dyer · <a href="/">CoolCode.ca</a></p>
</main></body></html>"""
        folder = stage / 'cases' / slug
        folder.mkdir(parents=True)
        (folder / 'index.html').write_text(article)
        (folder / 'record.json').write_text(payload + '\n')
        links.append(f'<li><a href="./cases/{slug}/">{label} · {title}</a></li>')
        study_slugs.append(slug)
        if not recent:
            recent = f'<p id="recent-distributed"><a href="#{anchor}">Latest distributed opens →</a> {date} UTC · {title}</p>'
    if sections:
        page = page.replace('</head>', assets('./') + '</head>')
    for marker, html in [('<!-- distributed cases -->', '\n'.join(sections)),
                         ('<!-- latest distributed case -->', recent)]:
        require(page.count(marker) == 1)
        page = page.replace(marker, html)
    return page
