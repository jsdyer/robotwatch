"""One reviewed replay of public record positions, gated at import and build."""
from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json

from refresh import day, integer, keys, require

DAY = '2026-12-25'
DIGEST = '961ae95ea4a7c48cd6578a1c5424c1b7fe24f8c957e10c1b144250842a239f68'
NAMES = ('MirendilBot', 'KeenableBot')
# Frozen directory definitions for this case. Do not derive past order from
# future live pages or link a historical ordinal to today's record at that rank.
DIRECTORIES = {
    'gamblingregulatorwatch': ('Gambling Regulator Watch', 'gamblingregulatorwatch/records/',
        'The sitemap favours operators with regulatory actions, examples, notes or more than one regulator.'),
    'flightweather': ('Flight Weather', 'flightweather/airports/',
        'The directory includes closed airports. The sitemap selects open airports with an IATA or ICAO code.'),
    'stocking': ('Lake Profiles', 'lakeprofiles/stocking/',
        'These are fish stocking records. The sitemap includes named waterbodies with more than one stocking event.'),
    'salmonlines': ('Salmon Lines', 'salmonlines/series/',
        'The order follows the species indexes. All numeric profiles appear in the sitemap.'),
    'snowcourses': ('Snow Courses', 'snowcourses/courses/',
        'Each square is a snow station. All these stations appear in the sitemap.'),
    'telecompulse': ('Telecom Pulse', 'telecompulse/areas/',
        'Each province or territory has a run of subdivision profiles. All appear in the sitemap.'),
    'lightkeeper': ('Lightkeeper', 'lightkeeper/records/',
        'Each square represents a navigation light. These are individual records, excluding section indexes.'),
    'primary': ('Import Trail', 'importtrail/records/',
        'These are the main HTML product profiles. Older editions and data files are separate.'),
    'priceatlas': ('Price Atlas', 'priceatlas/records/',
        'The directory includes product and geographic profiles. All appear in the sitemap.'),
}


def check(packet, now=None):
    now = now or datetime.now(timezone.utc)
    if isinstance(now, datetime):
        now = now.astimezone(timezone.utc).date()
    keys(packet, 'day tools')
    require(packet['day'] == DAY and day(DAY) <= now - timedelta(days=2))
    require(hashlib.sha256(json.dumps(packet, separators=(',', ':')).encode()).hexdigest() == DIGEST)
    tools = packet['tools']
    require(isinstance(tools, list) and len(tools) == len(DIRECTORIES))
    for slug, tool in zip(DIRECTORIES, tools):
        keys(tool, 'slug n map c')
        require(tool['slug'] == slug)
        integer(tool['n'], 1)
        listed = tool['map']
        if listed is not None:
            require(isinstance(listed, list) and 0 < len(listed) < tool['n'])
            for index in listed:
                integer(index, 0, tool['n'] - 1)
            require(listed == sorted(set(listed)))
        require(isinstance(tool['c'], list) and len(tool['c']) == len(NAMES))
        for cell in tool['c']:
            keys(cell, 'n first')
            rows = cell['first']
            require(isinstance(rows, list) and (not rows or len(rows) >= 10))
            if cell['n'] is not None:
                integer(cell['n'], len(rows))
                require(cell['n'] == len(rows) or cell['n'] - len(rows) >= 10)
            if not rows:
                require(cell['n'] == 0)
            seen = set()
            previous = 429
            for pair in rows:
                require(isinstance(pair, list) and len(pair) == 2)
                minute, index = pair
                integer(minute, previous, 1439)
                integer(index, 0, tool['n'] - 1)
                require(index not in seen)
                seen.add(index)
                previous = minute
            require(all(n >= 10 for n in Counter(m for m, _ in rows).values()))
    return packet


def summary(tools):
    """Keep the findings readable without scripts or a separate download."""
    rows = []
    for tool in tools:
        title = DIRECTORIES[tool['slug']][0]
        listed = set(tool['map']) if tool['map'] is not None else set(range(tool['n']))
        rest = tool['n'] - len(listed)
        for name, record in zip(NAMES, tool['c']):
            pages = {index for _, index in record['first']}
            if not pages:
                continue
            inside = len(pages & listed)
            outside = len(pages) - inside
            cells = ''.join(f'<td>{n:,} / {size:,}<small>{n/size:.1%}</small></td>'
                            if size else '<td>All listed</td>'
                            for n, size in [(inside, len(listed)), (outside, rest)])
            rows.append(f'<tr><th scope="row">{title}<small>{name}</small></th>{cells}</tr>')
    return ''.join(rows)


def findings(tools):
    """Calculate the comparison from the reviewed cells, never a sample story."""
    notes = []
    for tool in tools:
        if tool['map'] is None:
            continue
        title = DIRECTORIES[tool['slug']][0]
        listed = set(tool['map'])
        pages = [{index for _, index in cell['first']} for cell in tool['c']]
        if pages[0] and not pages[0] & listed and pages[1] & listed:
            notes.append(f'On {title}, MirendilBot reached {len(pages[0]):,} records, all outside the sitemap. '
                         f'KeenableBot reached {len(pages[1] & listed):,} listed records and '
                         f'{len(pages[1] - listed):,} others.')
            neighbours = sum(i - 1 in pages[0] and i + 1 in pages[0] for i in listed)
            if neighbours >= 10:
                notes[-1] += (f' In {neighbours:,} places, MirendilBot reached both neighbours of a '
                               'listed record without appearing on that record. Use Find a gap to inspect one.')
        elif pages[0] & listed and pages[0] - listed:
            inside = len(pages[0] & listed) / len(listed)
            outside = len(pages[0] - listed) / (tool['n'] - len(listed))
            notes.append(f'On {title}, MirendilBot reached {inside:.1%} of listed records and '
                         f'{outside:.1%} of unlisted records.')
    if not notes:
        return ''
    return '<ul>' + ''.join(f'<li>{note}</li>' for note in notes) + '</ul>'


def render(packet, prefix, level):
    options = ''.join(f'<option value="{slug}" data-path="/{path}" data-note="{note}">{title}</option>'
                      for slug, (title, path, note) in DIRECTORIES.items())
    return f'''<h{level} id="directory-comparison">Do two crawlers find the same pages?</h{level}>
<p>Start with Gambling Regulator Watch. Each square stands for one operator in its public directory. The sitemap is a shorter list of pages offered to search engines. Look for the squares that stay pale, then switch crawler names. Try the same comparison with Flight Weather and Lake Profiles.</p>
<p><a href="https://app.keenable.ai/bot" rel="noreferrer">Keenable</a> says KeenableBot builds a search index for AI applications. Its on-demand reader uses another name, Keenable-User. The names in this comparison come from request headers. They can be imitated.</p>
{findings(packet['tools'])}
<div class="directory-study" data-comparison="{prefix}data/comparison.json">
<p class="trail-note">25 December 2026 · 07:09–23:59 UTC · Partial day · Sampled</p>
<p data-load-status role="status" hidden></p>
<figure hidden>
<figcaption><label>Directory<select>{options}</select></label>
<span class="directory-choices" role="group" aria-label="Crawler name">
<button type="button" aria-pressed="true">MirendilBot</button><button type="button" aria-pressed="false">KeenableBot</button>
</span></figcaption>
<p data-definition></p>
<p>Each group combines first observations of at least ten pages. We show the group at its closing minute. Groups can span different lengths of time.</p>
<div class="directory-counts"><span>In sitemap<b data-listed></b></span><span>Outside sitemap<b data-other></b></span></div>
<div class="directory-key"><span>Reached · listed</span><span>Reached · outside</span><span>Unseen · listed</span><span>Unseen · outside</span></div>
<canvas data-grid role="img" aria-label="Records reached in directory order"></canvas>
<div class="directory-inspect"><label>Inspect position <input type="number" min="1" value="1"></label>
<button type="button" data-gap hidden>Find a gap ↓</button></div>
<p data-inspect></p>
<div class="directory-axis"><b data-clock></b><span>New pages per group</span></div>
<canvas data-timeline aria-hidden="true"></canvas>
<label><input type="range" min="429" max="1439" value="1439" aria-label="Through UTC minute"></label>
<div class="directory-axis"><span>07:09 UTC</span><span>23:59 UTC</span></div>
<div class="directory-steps">
<button type="button" data-play>Play</button><button type="button" data-peak>Largest group</button>
<button type="button" data-end>End of day</button><button type="button" data-prev aria-label="Previous group">←</button><button type="button" data-next aria-label="Next group">→</button>
</div>
<p data-progress role="status" aria-atomic="true"></p>
<p>Read the squares from left to right, then down the list. Tap one or enter its position. Play advances one group at a time. Each square lights up once, even if a page came up again.</p>
<a data-source>Open today’s directory →</a>
</figure>
<details open><summary>How much of each directory did they reach?</summary>
<table><caption>Distinct pages reached / available · Full observation window</caption>
<thead><tr><th scope="col">Directory</th><th scope="col">In sitemap</th><th scope="col">Outside sitemap</th></tr></thead>
<tbody>{summary(packet['tools'])}</tbody></table>
<p>A missing name means there were too few observations to show or none at all. “All listed” means there were no unlisted records available for comparison.</p>
</details>
<p>The comparison uses successful GET requests for the main record pages. We matched them to directories and sitemaps checked near midnight. Each name gets a separate count. The replay records the first observation of a page during this window. A crawler could already have known the highlighted pages, or it could have chosen different kinds of records. We cannot see earlier visits, how a page was discovered or whether it was indexed. Sampling can leave gaps.</p>
<p>Check the selection rules for <a href="https://github.com/jsdyer/gamblingregulatorwatch/blob/3bd7a58b/scripts/build.py#L411-L424">operators</a>, <a href="https://github.com/jsdyer/flightweather/blob/0e18b7329b/scripts/airport_pages.py#L74-L107">airports</a> and <a href="https://github.com/jsdyer/lakeprofiles/blob/d8774826/scripts/stocking_pages.py#L142-L144">waterbodies</a>. <a href="{prefix}data/comparison.json">Download the replay data</a> or <a href="{prefix}#behaviour">compare later dates</a>.</p>
</div>'''
