"""Explain only records already cleared by the offline release validators."""
from html import escape

from refresh import require


def coverage(row):
    return ' · '.join([row['day'] + ' UTC'] +
                      [note for key, note in [('sampled', 'Sampled'), ('partial', 'Partial day')] if row[key]])


def comparison(studies):
    """Use the latest same-day pairs. A missing group cannot stand in for a zero."""
    size = studies['cards']
    for row in sorted(studies['days'], key=lambda day: day['day'], reverse=True):
        pairs = [(b['family'], b['groups']) for b in row['bots']
                 if {'allowed', 'excluded'} <= b['groups'].keys()
                 and (b['groups']['allowed']['distinct'] or b['groups']['excluded']['distinct'])]
        if not pairs:
            continue
        pairs.sort(key=lambda p: (-p[1]['excluded']['distinct'], -p[1]['allowed']['distinct'], p[0]))
        launch = ''
        if row['day'] == '2026-12-26':
            launch = ('<p class="rule-caution"><b>Launch day.</b> The exclusion and the test pages '
                      'went live together. A crawler could still have had the earlier rules in its cache.</p>')
        groups = []
        for name, counts in pairs:
            lines = []
            for key, label in [('allowed', 'Allowed'), ('excluded', 'Excluded')]:
                n = counts[key]['distinct']
                marks = '<i></i>' * n + '<i class="unseen"></i>' * (size - n)
                lines.append(f'<div class="rule-row {key}"><span>{label}</span>'
                             f'<span class="rule-strip" aria-hidden="true">{marks}</span>'
                             f'<b>{n} of {size}</b></div>')
            groups.append(f'<div class="rule-pair"><h4>{escape(name)} label</h4>{"".join(lines)}</div>')
        extra = (f'<details><summary>Compare {len(groups)-2} more labels</summary>'
                 f'{"".join(groups[2:])}</details>') if len(groups) > 2 else ''
        return (f'<figure class="rule-plot"><figcaption><b>Distinct test pages reached</b>'
                f'<span>{coverage(row)}</span></figcaption>{"".join(groups[:2])}{extra}</figure>'
                f'{launch}<p class="quiet">Latest day with both counts available for a label. '
                'Each filled block represents one distinct page observed. Zero means none seen in '
                'these records. The name comes from the request. '
                '<a href="./data/studies.json">Study data</a></p>')
    return '<p>No paired counts have been released yet. Missing figures are unknown.</p>'


def missing_case(packet):
    cases = [r for r in packet['cases'] if 'missing' in r['reasons']]
    if not cases:
        return '<p><a href="#http-method">When do 404s trigger a case?</a></p>'
    row = max(cases, key=lambda r: (r['day'], r['missing'], r['id']))
    return (f'<p class="tactic-example"><b>{coverage(row)}</b> · Of {row["requests"]:,} requests '
            f'carrying the {escape(row["family"])} name, {row["missing"]:,} returned a 404. '
            f'<a href="./cases/{escape(row["id"])}/">Open the HTTP case</a></p>')


def distributed_case(packet):
    if not packet['cases']:
        return '<p class="quiet">No distributed case has cleared the publication delay yet.</p>'
    row = max(packet['cases'], key=lambda r: r['day'])
    return (f'<p class="tactic-example"><b>{row["day"]} UTC</b> · Growth set aside {row["opens"]:,} '
            f'opens across {row["networks"]:,} networks in this check. '
            f'<a href="./cases/{row["day"]}-distributed-opens/">Replay the day</a></p>')


def render(page, studies, automatic, distributed):
    for label, html in [('crawl comparison', comparison(studies)), ('missing example', missing_case(automatic)),
                        ('distributed example', distributed_case(distributed))]:
        token = '<!-- ' + label + ' -->'
        require(page.count(token) == 1)
        page = page.replace(token, html)
    return page
