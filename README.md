# Robot Watch · When Robots Attack?

By Jeffrey Dyer

[Explore the case archive](https://coolcode.ca/robotwatch/) · [Library contributions](https://coolcode.ca/robotwatch/libraries/) · [Download JSON](https://coolcode.ca/robotwatch/data/archive.json)

<!-- coolcode:guide -->
Compare the minute when Planet Papers drew 146 views with its earlier five-minute peak of 116. Try the bot quiz and look for software names on newer cases.
<!-- /coolcode:guide -->

## Reading the time capsule

Open [Data Drawer on December 24](https://coolcode.ca/robotwatch/cases/2026-12-24-datadrawer-1/) for a printable record. Replay the peak in the explorer, put two cases on a shared scale, or compare tools, days and crawler families. The JSON download, stable case links and Git history preserve what was measurable at the time. A case ID combines the UTC day, tool identifier and sequence within that day.

The five reviewed launch cases cover CanCon Atlas, Business Bench and Planet Papers on December 22 and Data Drawer and Planet Papers on December 24, 2026. Only the last 255 minutes of December 22 were still available for review. December 23 had a full day of coverage. Automated additions begin after the December 24 review cut-off at 19:43 UTC. The opening cases have no independent service measurements.

[Are bursts getting worse?](https://coolcode.ca/robotwatch/#ledger) compares the latest complete day, seven days or 30 days with the immediately preceding period. Every day in both periods must have 1,440 scanned minutes. A gap resets the count of consecutive days. A zero baseline is shown without a percentage change. The four indicators are burst frequency, views within bursts, distinct tools affected and the largest five-minute peak. Screening evidence is shown separately because coverage varies. Use the history controls to chart flagged views, scan coverage, slow responses and failures.

The detector looks for at least 100 reported loads of one eligible browser tool in five rolling minutes. It merges touching or overlapping qualifying windows, trims quiet edges and keeps the earliest tied peak. Days reset at midnight UTC. This can split or miss a burst. The chart shows surrounding five-minute blocks as context. It can include activity outside the case. Missing bars may represent small groups, gaps or no activity.

* Direct evidence counts automation signals on the screened subset. A crawler label can be self-declared. Unflagged loads may also be automated.
* Indirect evidence on Data Drawer comes from a separate tally covering the same minutes across tools. The crawler and preview totals matched overall traffic in each minute. This cannot identify the operator.
* Unresolved cases predate adequate screening or lack publishable counts. A popular link can also cause a spike.
* The synthetic sample measures the homepage through receipt of response headers from one network. It does not run the counter. A slow sample takes at least two seconds. Failure includes timeouts at ten seconds and non-2xx responses. Medians use successful requests rounded to 50 ms. A coincidence cannot establish a denial of service or its cause.

## Everyday crawlers

Open [Who keeps coming back?](https://coolcode.ca/robotwatch/#crawlers) to select a company, software name or UTC period. Compare reported page loads, published days, frequency of tool appearances and the share of checked reports that came from a listed network. The CSV preserves missing checks as blanks. This view includes quiet days and days with bursts. The counter sees only accepted page reports. Requests that never run the counter, including direct requests for files, can be invisible.

The panel below the filters shows the selected name and period. Pick a company to see which software names the filter looks for, even before any qualify for publication. A name in that list alone tells you nothing about whether it visited. After publication, the same filters update the daily charts, tool list and CSV. Burst replays have their own filters. The day menu skips archive dates from before daily collection began.

A daily name still needs at least ten reported loads across participating tools. Our automated daily collection started December 24, 2026 UTC. The first day has limited coverage. Tool-level network evidence began December 25. An empty day can mean incomplete coverage or counts below the threshold. The archive waits at least 24 hours after the UTC day closes, then the next successful GitHub import can add the results.

For a declared family, the collector reconciles counts by tool and minute with the daily total. The optional daily `network` object has `match` and `outside` counts. Their sum is the denominator for the percentage. Loads with no available comparison remain separate. We suppress small outcomes and small differences with the public case data. The independent optional `tools` list records the public catalogue name and slug once on a day when an approved automatic crawler had at least ten matching reports on eligible tools. A single tool can appear with one such report. The list omits per-tool counts, paths, times, order, user-triggered fetchers, unlisted tools and general site pages. A tool can appear when small counts prevent a numerical breakdown. Tool presence is evidence of an automated report and cannot show where a person browsed.

A crawler can imitate a normal browser. The counter updates the known address lists automatically. Maintainers review new user-agent names separately. To extend the labels, match the documented products in CoolCode’s visitor Worker and update the allowlists in the collector, importer and web modules together. Only automatic products with an appropriate published network list may qualify for the tool index. Keep older days immutable. Test no-burst days, repeated tools across dates, suppressed outcomes and mixed coverage with the tests below.

## Christmas Day 2026 · Why only 120 opens?

[Try the Christmas case](https://coolcode.ca/robotwatch/#christmas-crawl). The public homepage reading on December 25 at 14:46 UTC started counting filtered opens on December 24. Cloudflare began seeing requests on December 25. The two readings cover different hours and count different things. In the simulation, one reader loads a page plus four files. Change the number of direct HTML requests made by a crawler. Each successful page fetch without a referrer can add a [Cloudflare visit](https://developers.cloudflare.com/analytics/account-and-zone-analytics/zone-analytics/), even when the crawler runs no scripts. The simulation runs locally.

**Compare the same hours** uses the optional `coverage[].comparison` in the [browser archive](web/data/archive.json). On December 25 the window starts at 07:09:07 UTC and ends at midnight. Browser data starts with the whole 07:09 minute, seven seconds earlier. Later windows cover complete UTC days. A sealed comparison needs a complete scan, a closed HTTP summary for the expected interval and matching screened and reported view totals. The first eligible release is December 27 UTC. The usual 24-hour hold and import schedule apply. Missing or withheld figures stay separate from zero.

* Divide `named` by `requests` for the share of HTTP requests carrying published automation labels. `sampled` marks estimates. When the separately released HTTP archive still agrees on the daily total for names and sampling, inspect the leading name, its published 404s and its busiest published tool.
* Divide `opens` by `views` for the share of reported browser pageviews that qualify as filtered opens. The optional `flagged` total covers signs of automation. Reloads and unknown navigation types also miss the open count. The two series can overlap. Neither identifies people. The difference cannot measure bots.
* [CoolCode checks](https://coolcode.ca/robotwatch/#coolcode-checks) is a reported HTTP label for our own automated monitoring from December 25 onward. The render and replay tests opt out of the pageview counter. A browser running JavaScript can still be a test. Earlier checks can appear under other names.

## HTTP requests, including direct file checks

[What did the robots ask for?](https://coolcode.ca/robotwatch/#requests) uses its own name and UTC period filters. A page request, a style sheet and a data file can produce three HTTP requests while the page reports one view or none. Keep the two series separate. The HTTP chart includes named software that never runs JavaScript. It cannot establish whether a given request led to a browser report. The name is a claim from the user agent and has no range check in this series.

The [request archive](web/data/requests.json) begins on December 25, 2026 UTC. That first day starts partway through. A released day can include partial or sampled measurements. Each name and tool under a name needs at least ten requests per UTC day. The feed publishes up to 30 eligible tools per name each day. A 404 count or watched file count can appear if it is zero or at least ten. Counts may also be hidden to avoid revealing a small remainder. An absent day, a day without published names and a day with limited coverage remain distinct. A dash or a blank CSV cell indicates a withheld or unavailable figure.

The most 404s example selects the largest published missing-file count for one name on one day in the selected period. Its percentage divides that count by all published requests under the same name that day. No filename pattern is required for an HTTP 404. An error does not establish a deliberate attack. The [watched list](https://github.com/jsdyer/jsdyer.github.io/blob/main/services/cloudflare-edge/generate_inventory.py) includes large data files and selected compressed or split versions. A `HEAD` request, error or partial response can count. Tool, file and 404 counts overlap. The HTTP chart never changes browser counters, network comparisons or case selection.

Try **What is ShapBot?** in the HTTP section. [Parallel](https://parallel.ai/parallel-web-systems-bots) describes ShapBot as its search indexing crawler. After that name qualifies for publication, the shortcut selects its requests across all released dates. Compare them with the 404s. Every broken link can produce another request. The archive does not authenticate ShapBot signatures or identify individual visitors.

Three optional summaries share the UTC date filter. Coverage, sampling and publication thresholds apply to each independently.

* **Verified bot categories** uses [Cloudflare’s classification](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/). “All published names” shows sitewide categories, even when a user agent lacks a recognised name. Choosing a company or name switches to its published name and category pairs. Untagged traffic can include people and bots. The 404 example shows the largest published category for the same name and day when available. Sampling can differ, so we cannot tell how many of those requests returned 404, compute a reliable verification rate or confirm who sent them.
* **HTTP errors** covers the whole site. A 404 contributes to a broad path group, such as data files or login pages. The other 4xx responses and server errors have their own groups. An address that resembles a configuration file tells us nothing about whether such a file exists.
* **Security events** groups [Cloudflare’s security records](https://developers.cloudflare.com/waf/analytics/security-events/) by service for the whole site. The records may be sampled. Several events can refer to one request. A match alone cannot establish blocking, an attack or a link to a named crawler. Collection makes no firewall rule changes.

The second and third groups stay sitewide when the name changes. The name CSV covers the original HTTP summaries. Use the [public JSON](https://coolcode.ca/robotwatch/data/requests.json) for the additional daily breakdowns. Days lacking a summary have no recorded coverage for that measurement. A dash marks a missing or withheld count. A zero means the covered time had a recorded zero. A sum for several days includes only published counts.

## What did the software call itself?

Try the [bot quiz](https://coolcode.ca/robotwatch/#quiz) to explore why a program might open a link. In the replay, choose **With user agents** to see only cases with software counts. The five launch cases predate this measurement. A low count, a missing minute or incomplete screening can also leave a case without labels. The highlights on each replay and permanent case page use published figures, including historical cases. The blocks surrounding the peak can include traffic outside the burst.

The optional `agents` field adds a list of `family` and `views` pairs to an existing case. For each affected tool the collector compares the same minutes in the private grouped counters with the screened and flagged counts. Only a fully screened case with matching counts in every minute can publish labels. Each view contributes once. A recognised crawler, script or automated browser label takes priority over the broad browser family. The name is a clue about the software. It does not verify the operator or the reason for a request.

Each published family needs at least ten loads during that case. The collector can withhold additional families to protect small remainders within flagged and unflagged totals and the separate daily crawler totals. The import checks the fixed labels, uniqueness, minimum counts and arithmetic. Existing records without these fields remain valid. No backfill is possible from sitewide crawler or referrer lists.

## Did the network fit the name?

In the [replay](https://coolcode.ca/robotwatch/#archive), choose **Network checks** under Evidence. Select **Inspect crawler networks** on a case to see how often the source network was on the list published for the claimed crawler. The same figures appear on its permanent page. Each percentage uses only views carrying that name. For example, if 80 of 100 views carrying a name matched during a 250-view burst, the bar shows 80%.

A user agent can claim a name. A network match adds an independent clue about where a request came from. It cannot prove who sent it, why they did so or whether it affected service. A result outside the list doesn’t establish impersonation. Lists can change. A crawler can distribute work across many machines. The number of addresses alone cannot distinguish a crawl from an attempt to overwhelm a service.

For supported names, the CoolCode counter compares the source of a report with a published list at collection time. The collector reads only grouped outcomes from the optional `crawler_minutes` table. It matches them against the same tool, declared family and each minute in the case, including requests carrying a separate verified bot signal. Only software families already cleared for public display qualify. Missing records, duplicates, inconsistent counts or any `unsupported` or `unavailable` result withhold the entire check for that family.

The optional `agents[].network` object contains exactly two counts, `match` and `outside`. They must sum to that family’s views. If either count is between one and nine, both stay private so that subtraction cannot expose the smaller group. A published daily family total below the sum of its visible cases also blocks the network breakdown. Zero means a complete check found no views on that side. An absent object means there is no publishable result. The first five cases predate these checks. Robot Watch keeps no addresses or network ranges to reconstruct them later.

### Why the quiz asks about shared networks

On December 25, 2026 UTC we compared the unique IPv4 prefixes in the official [OAI-SearchBot list](https://openai.com/searchbot.json) and [GPTBot list](https://openai.com/gptbot.json). The January 2 search edition contained 39 prefixes. The September 22 GPTBot edition contained 18. Their intersection contained six identical prefixes. This dated example describes public lists independently of any CoolCode traffic. See [OpenAI’s crawler guide](https://developers.openai.com/api/docs/bots) for how the two crawlers differ.

To review a later pair, compare the sets of exact IPv4 networks in each file’s prefixes array after checking both creation times. Count unique entries and their intersection. Do not treat different prefix lengths as identical. Retain dates and file digests when adding a new example. Update the explanation, question and browser test together. The current example uses these SHA-256 digests in search and GPTBot order.

- `81806b1665e9bbbc5e0f307b847ad34f7027abc19e0d2d5d3eca1864bf361be6`
- `a24d1fa34f094d303400bdf13c45c5e9726e0b553780d16a52f9ba1b790acc72`

## Privacy and preservation

The scheduled collector reads existing minute counters and rotating aggregate sketches. It writes only summaries to a separate archive. It keeps no visitor records, addresses, fingerprints, raw browser strings, referrers, exact incident times or browsing sequences. Estimated distinct network addresses appear in bands of 25 only with sufficient coverage. Addresses can change or be shared. Do not interpret them as people. Small chart blocks and daily sitewide crawler families below ten loads are omitted. The sitewide family rankings cannot establish which software appeared in a specific case. Case labels use the separate tool-specific checks above. Robot Watch itself, site pages, Notice Guide and Password Exposure Check are excluded from the automatic burst detector.

The collector uses the last validated public catalogue for up to 24 hours if a fresh copy is unavailable. A private Cloudflare Worker samples the homepage every five minutes and checkpoints aggregates roughly hourly, leaving the newest five minutes open. It seals completed UTC days after a 30-minute grace period. During extended outages the last available partial checkpoint can be preserved with its coverage. The daily records and launch backup have no automatic expiry. Temporary probe details roll off after 48 hours. A separate reader with only the archive binding serves the latest 90 released days after at least 24 hours have elapsed since each day closed. It refuses stale collector checks.

GitHub checks the feed every six hours and on manual dispatch. Validated summaries accumulate in [web/data/archive.json](web/data/archive.json). A conflicting case, stale check or invalid field stops publication and preserves earlier files. The status timestamp is the collector check, independent of the latest incident date. An empty day with coverage differs from a missing day. After a publication gap longer than 90 days, recover earlier sealed summaries from the archive database and validate them against the existing file before committing. Preserve permanent links and document corrections in commit history.

## Expand or customize

* Add public references to [web/libraries.json](web/libraries.json) with the publication year, institution, region, source link, summary and limitations. Follow the [contribution guide](https://coolcode.ca/robotwatch/libraries/). Obtain approval before publishing contributed material. The local aggregate CSV exercise runs in the browser and never adds files to the archive.
* Eligible tool names come from the public CoolCode catalogue. Review exclusions and thresholds in [worker/collector.mjs](worker/collector.mjs), the matching display and local detector in web/app.js, and checks in scripts/refresh.py together. Version any method change and retain older observations. For additional crawler network checks, confirm that the CoolCode counter supports the exact label and update the lists in worker/collector.mjs, scripts/refresh.py and web/insights.js together. Run the synthetic collector and import tests before deploying the collector and refreshing the archive.
* The collector runs as coolcode-robotwatch-collector with a five-minute cron and no public endpoint. Its REPORTS binding reads the existing counter database. Its ARCHIVE binding points to coolcode-robotwatch, initialized with [worker/schema.sql](worker/schema.sql). The coolcode-robotwatch reader runs [worker/feed.mjs](worker/feed.mjs) with ARCHIVE alone. Deploy each module as worker.js with observability disabled. Worker edits require a separate deployment. Check probe counts, the checkpoint and the [delayed feed](https://coolcode-robotwatch.jeffdyer.workers.dev/archive.json) afterwards.
* Use `python3 scripts/refresh.py --check-only` to test the live feed without changing the archive. Pushes to main run this diagnostic independently of the static site build. For a refresh run `python3 scripts/refresh.py` online or dispatch the Pages workflow on main. Review changes and run the checks below. The offline build reads only validated local files. Main builds publish through GitHub Pages. The weekly schedule guard and the independent CoolCode watchdog assist with missed GitHub runs. Neither replaces the collector.

The collector reads the `traffic_screened_minutes` and `traffic_open_minutes` SQL views from the existing REPORTS binding. These combine the original minute series with the compact pageview rows from December 26 UTC. Apply the [reporting database migration](https://github.com/jsdyer/jsdyer.github.io/blob/main/services/cloudflare-visitor/counter-2026-12-26.sql) before deploying this collector. The raw minute and reach totals keep their original fields.

To extend the daily comparison, update `comparison` in worker/collector.mjs and scripts/refresh.py together with web/requests.js, web/app.js and their tests. Check every new count and remainder against the minimum of ten, retain older optional records and test missing, incomplete and delayed feeds. The collector reads existing summaries at the full-day seal. If the comparison is unavailable it retries during hourly checks until ten minutes before release, while all 48 hours of browser minutes are still available. Only a successful retry adds the missing field to a complete private day. Existing results and the release time stay unchanged. There is no extra write per pageview. Deploy only the updated collector for this change, then run the existing archive workflow and review the first eligible release.

For HTTP requests the same six-hour workflow also runs `python3 scripts/request_history.py`. It reads [released daily summaries](https://coolcode-edge-history.jeffdyer.workers.dev/public/crawlers) and looks up new tool titles in the public catalogue. No Cloudflare credential or visitor data goes into the browser. Run `python3 scripts/request_history.py --check-only` to validate without writing. Review the classifier and its public release rules before extending the allowed families in that script. Keep privacy checks and synthetic tests aligned. A tool breakdown excludes user-triggered fetch labels.

The HTTP feed releases each UTC day after at least another 24 hours. Its latest 60 days merge into `web/data/requests.json` with no automatic expiry. A corrected day replaces its earlier copy, including the partial launch day. A partial retry cannot overwrite a complete day. Missing dates or invalid responses preserve earlier records. Import failure leaves the last validated copy in place and allows the browser archive to publish. After an outage longer than the feed window, recover older validated daily summaries from the Cloudflare archive and review the diff before publication.

When the edge collector adds a category, status group or security service, review its publication rules and update `BOT_CATEGORIES`, `RESPONSE_KINDS` or `SECURITY_SOURCES` in [scripts/request_history.py](scripts/request_history.py). Update the response labels in [web/app.js](web/app.js) and the importer, request model and browser tests together. The importer validates `verification.categories` and `verification.byAgent` separately from declared-name totals. It checks each visible category total against its pairs, and each `responses.events` or `firewall.events` total against its kinds. Nonzero groups and nonzero remainders need at least ten. A later feed without an optional summary keeps the saved summary. Run the checks below, then publish through the existing main branch workflow. No change to the browser visitor Worker is needed for these summaries.

The Pages build separately runs `python3 scripts/public_reference.py` to make a short-lived copy of the public [CCBot network reference](https://index.commoncrawl.org/ccbot.json) available to the counter when the original index is unreachable from Cloudflare. This file contains publisher ranges and a retrieval time. It has no access to the visitor database and is separate from the permanent traffic archive. The copy expires 24 hours after retrieval. A failed download does not reset that clock. The default offline build requires no reference file.

Use Python 3.12 and Node 24. Install the Python browser requirements from tests/browser-requirements.txt and Playwright Chromium for the final check.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 tests/browser_smoke.py
python3 -m http.server --directory dist 8000
```

Keep the navigation pass after generation of the case and library pages. Commit source, reviewed summaries and tests to main. Leave dist out of Git. Check the published status, case links and phone layout after deployment.
