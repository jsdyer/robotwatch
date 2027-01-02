"""Compare observed seconds across two hosts. This module makes no requests."""
from collections import defaultdict


def comparison(groups):
    """One input per observed settings check group, after filtering to one label.

    Use 'api' and 'root', integer UTC seconds and local path aliases (integers).
    A time or path seen multiple times still counts once. This returns only totals.
    """
    observed = {host: defaultdict(set) for host in ('api', 'root')}
    for host, second, alias in groups:
        if host not in observed or type(second) is not int or type(alias) is not int:
            raise ValueError('Use host groups, epoch seconds and numeric path aliases only')
        observed[host][second].add(alias)
    api, root = observed.values()
    if not api or not root:
        raise ValueError('Both hosts need observations')
    return {
        'active': len(api),
        'samePath': sum(bool(api[s] & root.get(s, set())) for s in api),
        'earlier': sum(s-1 in root for s in api),
        'aligned': sum(s in root for s in api),
        'later': sum(s+1 in root for s in api),
    }


def check_study(study):
    # Reviewed edition only. A correction also needs review of the fixed narrative.
    reviewed = dict(active=24, samePath=24, earlier=11, aligned=24, later=12,
                    rootChecks=114, priorGets=338, priorHours=168, allHeads=397, allGets=349, allCalls=746,
                    decemberWww=40, decemberRoot=88, decemberOverlap=12,
                    januaryIntake=17)
    if type(study) is not dict or study != reviewed or any(type(v) is not int for v in study.values()):
        raise ValueError('Unreviewed Claude-User comparison')


def render_study(data):
    study = data['comparison']
    n = data['labels']['Claude-User'][0]
    views = []
    for key, text in [('earlier', '1 s before'), ('aligned', 'Same second'), ('later', '1 s after')]:
        value = study[key]
        active = study['active']
        squares = ''.join('<i></i>' if i < value else '<i class="al-empty"></i>' for i in range(active))
        views.append(f'<div class="al-out al-{key}"><strong>{value} of {active}</strong>'
                     f'<span>API seconds matched · {text.lower()}</span>'
                     f'<div class="al-grid" aria-hidden="true">{squares}</div></div>')
    return f"""<section class="al-trial" aria-labelledby="al-label">
<p class="eyebrow">Robot Watch experiment · Two website addresses</p>
<h4 id="al-label">Was that really Claude?</h4>
<p><b>We suspect an automated scanner using the name.</b> Anyone can send the same browser label.
Across CoolCode, we found two very different patterns behind the <b>exact same Claude-User string</b>.</p>
<p><strong>{study['allCalls']} requests</strong> · 26 December 00:00 to 2 January 09:46 UTC · Estimates for all CoolCode hosts in Cloudflare’s sample</p>
<div class="al-split"><div><b>{study['allHeads']} file checks</b><span>Switzerland · HEAD</span>
<p>All checked for settings files. Cloudflare supplied no verified bot category. This group includes the <bdi>{n} API checks</bdi> that returned 404.</p></div>
<div><b>{study['allGets']} GET requests</b><span>United States · GET</span>
<p>Cloudflare labelled these “AI Assistant”. They included requests for crawler rules and redirects. None requested the settings files.</p></div></div>
<p class="al-small">Countries describe the networks. Request counts include repeats. The breakdown covers one exact browser label, so variations of the name are outside this comparison.</p>
<p>Anthropic describes Claude-User as a way to retrieve a page when someone asks Claude a question.
A program looking for accidentally exposed settings could check whether a file exists before trying to read it.
A HEAD response carries no file contents.</p>
<h4>Did the two sites light up together?</h4>
<p>From 08:58:55 to 09:02:14 UTC the same label made an estimated <b>{study['rootChecks']} more checks</b>
on coolcode.ca. Both hosts saw the same small set of settings filenames. In <b>every one of the
{study['active']} seconds</b> with an API check, at least one matching filename appeared on the main site too.</p>
<fieldset class="al-test"><legend>Compare each API second with the main site</legend>
<p>Move the comparison by one second. Each square represents one second with an API check.
Filled squares count seconds with a settings check on both sides, in any order.</p>
<input type="radio" name="al-offset" id="al-before"><label for="al-before">1 s before</label>
<input type="radio" name="al-offset" id="al-same" checked><label for="al-same">Same second</label>
<input type="radio" name="al-offset" id="al-after"><label for="al-after">1 s after</label>
<div class="al-results" aria-live="polite">{''.join(views)}</div></fieldset>
<p class="al-small">The comparison counts active seconds regardless of filename. The totals are
{study['earlier']} one second before, {study['aligned']} at the same time and {study['later']} one second after.
Squares show totals in groups, without a time axis. The sharp peak supports a common automated routine.
It cannot identify a machine or a person.</p>
<details><summary>Had we seen this before?</summary>
<p>We counted {study['priorGets']} GET requests with that exact string and Cloudflare’s AI Assistant category on the main site in the seven full UTC days before 2 January. Those requests are already in the US total above.</p>
<p><b>29 December.</b> We found the same label, method and set of filenames on www.coolcode.ca
({study['decemberWww']} checks) and coolcode.ca ({study['decemberRoot']}). All {study['decemberOverlap']} active seconds on www overlapped.
Redirects from www to the main site could account for some overlap.</p>
<p><b>1 January.</b> We found an estimated {study['januaryIntake']} checks on intake.coolcode.ca.
Those observations predate the new API address. Each group used network addresses geolocated to Switzerland.
Network location cannot establish where an operator lives.</p></details>
<details><summary>Would a wildcard certificate have helped?</summary>
<p>A certificate listing only coolcode.ca and *.coolcode.ca would leave the exact subdomain out of
that certificate. Cloudflare issued another certificate that named both the API and the main site.
The first settings checks came about 17 seconds after the log entry. The timing fits discovery through
certificate logs but cannot establish it. DNS lookups, common names and published links can also reveal an address.</p></details>
<details><summary>What would confirm the network?</summary>
<p>For these historical requests, the aggregate data give us no address comparison with
<a href="https://claude.com/crawling/bots.json">Anthropic’s published crawler networks</a>.
An empty Cloudflare category cannot prove impersonation. We have no evidence that Anthropic directed these checks.</p>
<p>For future requests carrying the label on the API and the original Worker address, we compare the
connection in memory with the provider’s list. We keep grouped results for a match, an address outside
the list or an unavailable check. The comparison stores no visitor address and cannot identify a user.</p></details>
</section>"""
