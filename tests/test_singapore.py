import csv
import json
import sys
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from request_history import START, merge
from singapore import DAY, SLUG, check_study, check_window, render, timing_notes


def sample():
    return dict(version=1, hours=[100]*23+[None], singapore=[40]*22+[None]*2,
                peak=dict(minute=110, calls=30, singapore=20))


class WorkerStudyTests(unittest.TestCase):
    def setUp(self):
        self.empty = dict(start=START, through=None, days=[], names={})
        self.row = dict(day=DAY, sampled=False, partial=False, bots=[], workerStudy=sample())
        self.feed = dict(start=START, through=DAY, days=[self.row])
        self.day = date.fromisoformat(DAY)

    def test_release_gate_and_retry(self):
        with self.assertRaises(ValueError):
            merge(self.empty, self.feed, date(2026, 12, 31), {})
        good = merge(self.empty, self.feed, self.day, {})
        self.row.pop('workerStudy')
        self.assertEqual(good, merge(good, self.feed, self.day, {}))
        self.row.update(partial=True, workerStudy=dict(sample(), peak=None))
        updated = merge(good, self.feed, self.day, {})['days'][0]
        self.assertIsNone(updated['workerStudy']['peak'])
        self.assertFalse(updated['partial'])

    def test_reject_small_groups_complements_and_undeclared_fields(self):
        check_study(sample())
        for invalid in [dict(hours=[12]*23),dict(singapore=[3]*24),dict(hours=[45]*24),
                        dict(singapore=[40]*24),dict(ip='example'),dict(hours=[True]*24),
                        dict(peak=dict(minute=10,calls=77,singapore=20)),
                        dict(peak=dict(minute=10,calls=50,singapore=39)),
                        dict(peak=dict(minute=10,calls=50,singapore=49)),
                        dict(peak=dict(minute=1440,calls=30,singapore=None))]:
            with self.subTest(invalid=invalid),self.assertRaises(ValueError):
                check_study(dict(sample(),**invalid))

    def test_separate_zone_counts_stay_in_the_one_approved_case(self):
        panel = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]])
        self.row['workerWindow'] = panel
        merged = merge(self.empty, self.feed, self.day, {})
        self.row.pop('workerWindow')
        self.assertEqual(merge(merged, self.feed, self.day, {}), merged)
        with self.assertRaises(ValueError):
            check_window(panel, '2026-12-31')
        for key, value in [(0,799),(1,2),(2,81),(3,4),(4,246),(7,'source')]:
            old = panel['rows'][1][key]
            panel['rows'][1][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                check_window(panel, DAY)
            panel['rows'][1][key] = old
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            html = render(stage, '<!-- Singapore study -->', merged, 'https://coolcode.ca/robotwatch/', [], [], date(2027,1,3))
            self.assertIn('13:44', html)
            self.assertIn('Worker calls', html)
            self.assertIn('Price Atlas data', (stage/'cases'/SLUG/'index.html').read_text())
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            merged['days'][0].pop('workerStudy')
            html = render(stage, '<!-- Singapore study -->', merged, 'https://coolcode.ca/robotwatch/', [], [], date(2027,1,3))
            self.assertIn('80 of 100', html)
            self.assertIn('full hourly breakdown is missing', html)
            self.assertNotIn('sg-chart', html)

    def test_legacy_comparison_is_independent_and_cannot_leak_small_groups(self):
        sample = dict(start=1246,end=1262,post=200,options=100,postSin=110,optionsSin=90,
                      postSG=120,optionsSG=80,views=160)
        panel = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]],legacy=sample)
        self.row['workerWindow'] = panel
        for bad in [dict(start=1245), dict(end=1261), dict(options=105,optionsSin=99),
                    dict(postSG=201), dict(views=199), dict(optionsSG=8), dict(post=True),
                    dict(postSin=198), dict(raw='example'), dict(views=None)]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                check_window(dict(panel,legacy=dict(sample,**bad)), DAY)
        with self.assertRaises(ValueError):
            merge(self.empty, self.feed, date(2026,12,31), {})
        merged = merge(self.empty, self.feed, self.day, {})
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            html = render(stage, '<!-- Singapore study -->', merged, 'https://coolcode.ca/robotwatch/', [], [], date(2027,1,3))
            for copy in (html, (stage/'cases'/SLUG/'index.html').read_text()):
                self.assertIn('20:46 up to 21:02 UTC',copy)
                self.assertIn('160 pageview reports',copy)
                self.assertIn('300</strong> calls',copy)
                self.assertIn('33.3%',copy)
                self.assertIn('/event-backup',copy)
                self.assertNotIn('sg-followup-title',copy)
        self.row['workerWindow'] = dict(version=1,rows=panel['rows'])
        self.assertEqual(merge(merged,self.feed,self.day,{}),merged)

    def test_later_request_sample_is_independent_checked_and_delayed(self):
        evidence = dict(start=1329, end=1389, samples=800, post=460, options=260,
                        postSG=250, optionsSG=200, views=270, suggestions=190,
                        html=5600, scripts=42, chrome=3100)
        panel = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]], followup=evidence)
        self.row['workerWindow'] = panel
        for changes in (dict(start=1328), dict(end=1390), dict(samples=719), dict(samples=729),
                        dict(postSG=461), dict(postSG=457), dict(optionsSG=258), dict(optionsSG=261),
                        dict(views=269), dict(suggestions=191), dict(suggestions=8, views=452),
                        dict(html=3109), dict(chrome=5601), dict(chrome=True), dict(raw='bad'),
                        dict(scripts=0), dict(scripts=2**53), dict(options='260'), dict(postSG=None)):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                check_window(dict(panel, followup=dict(evidence, **changes)), DAY)
        for missing in (None, {}, {k:v for k,v in evidence.items() if k!='scripts'}):
            with self.assertRaises(ValueError):
                check_window(dict(panel, followup=missing), DAY)
        check_window(dict(panel, followup=dict(evidence, samples=720, postSG=460,
                                              optionsSG=260, chrome=5600)), DAY)
        with self.assertRaises(ValueError):
            check_window(panel, '2027-01-02')
        first = merge(self.empty, self.feed, self.day, {})
        checks = dict(start=1367, end=1427, plain=380, otherHeader=240,
                      viewsSG=120, suggestionsSG=140, otherHeaderSG=150)
        self.row['workerWindow'] = dict(version=1, rows=panel['rows'], checks=checks)
        merged = merge(first, self.feed, self.day, {})
        self.assertEqual(merged['days'][0]['workerWindow'], dict(panel, checks=checks))
        self.row['workerWindow'] = dict(version=1, rows=panel['rows'])
        self.assertEqual(merge(merged, self.feed, self.day, {}), merged)
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            def page(feed, day):
                return render(stage, '<!-- Singapore study -->', feed,
                              'https://coolcode.ca/robotwatch/', [], [], date(2027,1,day))
            with self.assertRaises(ValueError):
                page(merged, 2)
            self.assertFalse((stage/'cases'/SLUG/'index.html').exists())
            html = page(merged, 3)
            for copy in (html, (stage/'cases'/SLUG/'index.html').read_text()):
                self.assertIn('22:09–23:09 UTC', copy)
                self.assertIn('720 of 800', copy)
                self.assertIn('90.0%', copy)
                self.assertIn('Suggestion reports <b>190', copy)
                self.assertIn('Other calls <b>80', copy)
                self.assertIn('250 reports', copy)
                self.assertIn('200 checks', copy)
                self.assertIn('5,600 HTML requests', copy)
                self.assertIn('42 JavaScript file requests', copy)
                self.assertIn('3,100 carried Chrome', copy)
                self.assertIn('without a click', copy)
                self.assertIn('unknown traffic', copy)
                self.assertIn('can’t tell a replay', copy)
                self.assertIn('How old could a saved copy be?', copy)
                self.assertIn('27 December 2026 update', copy)
                self.assertIn('09:51 UTC', copy)
                self.assertIn('older-reporting-address-test', copy)
                self.assertIn('22:47–23:47 UTC', copy)
                self.assertIn('380 successful reports', copy)
                self.assertIn('120 pageview reports', copy)
                self.assertIn('140 suggestion reports', copy)
                self.assertIn('240 sampled permission checks', copy)
                self.assertIn('150 came from addresses', copy)
                self.assertIn('Both boundary minutes were partial', copy)

    def test_extended_minutes_require_the_delayed_followup_and_safe_groups(self):
        path = Path(__file__).resolve().parents[1]/'scripts'/'singapore-2027-01-01.json'
        study = json.loads(path.read_text())
        # Fictional first-hour release to exercise the comparison gate.
        earlier = dict(start=1329, end=1389, samples=640, post=340, options=280,
                       postSG=150, optionsSG=160, views=180, suggestions=160,
                       html=200, scripts=60, chrome=100)
        for bad in (dict(day='2027-01-02'), dict(start=1328), dict(end=1435),
                    dict(viewsSG=9), dict(viewsSG=True), dict(suggestionsSG=12),
                    dict(checksSG=0), dict(equalMinutes=0), dict(equalMinutes=99),
                    dict(equalMinutes=108), dict(equalMinutes='69'), dict(raw='private')):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                timing_notes(dict(study, **bad), earlier)
        self.assertEqual(timing_notes(study, None), '')
        for correction in (dict(postSG=238), dict(optionsSG=260), dict(postSG=299)):
            self.assertEqual(timing_notes(study, dict(earlier, **correction)), '')
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            def page(day):
                return render(stage, '<!-- Singapore study -->', self.feed,
                              'https://coolcode.ca/robotwatch/', [], [], date(2027, 1, day))
            self.assertNotIn('sg-minutes-title', page(3))
            stage = Path(tmp)/'with-followup'
            (stage/'data').mkdir(parents=True)
            self.row['workerWindow'] = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]], followup=earlier)
            with self.assertRaises(ValueError):
                page(2)
            for copy in (page(3), (stage/'cases'/SLUG/'index.html').read_text()):
                self.assertIn('22:09–23:56 UTC', copy)
                self.assertIn('107 minutes', copy)
                self.assertIn('69 minutes', copy)
                self.assertIn('Pageview reports <b>120', copy)
                self.assertIn('Suggestion reports <b>119', copy)
                self.assertIn('266 permission checks', copy)
                self.assertIn('Minutes without samples remain unknown', copy)
                self.assertIn('api.coolcode.ca', copy)
                self.assertIn('workers.dev', copy)
                self.assertIn('/event-backup', copy)

    def test_header_snapshot_uses_only_reviewed_counts(self):
        checks = dict(start=1367, end=1427, plain=380, otherHeader=240,
                      viewsSG=120, suggestionsSG=140, otherHeaderSG=150)
        panel = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]])
        check_window(dict(panel, checks=checks), DAY)
        check_window(dict(panel, checks=dict(checks, plain=260, otherHeader=150)), DAY)
        for changes in (dict(start=1368), dict(end=1426), dict(plain=259), dict(plain=263),
                        dict(viewsSG=4), dict(suggestionsSG=9), dict(otherHeaderSG=241),
                        dict(otherHeader=152), dict(otherHeaderSG=False), dict(plain=2**53),
                        dict(raw='header'), dict(viewsSG='123')):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                check_window(dict(panel, checks=dict(checks, **changes)), DAY)
        for invalid in (None, {}, {k:v for k,v in checks.items() if k!='plain'}):
            with self.assertRaises(ValueError):
                check_window(dict(panel, checks=invalid), DAY)

    def test_sitewide_pulse_keeps_counts_nested_and_independent(self):
        pulse = dict(first=[600,824,80,60], later=[300,1183,70,70])
        panel = dict(version=1, rows=[[788,60,1000,400,250,150,110,70],
                                    [824,1,100,80,50,40,20,None],
                                    [1180,60,440,90,None,None,None,None]],pulse=pulse)
        self.row['workerWindow'] = panel
        for invalid in [None, {}, dict(pulse,actions=1), dict(pulse,later=[300,1184,70,70]),
                        *[dict(pulse,first=v) for v in ([600,824,80,75], [600,824,80,81],
                          [600,823,80,60], [600,824,599,100], [600,824,700,100],
                          [600,824,80,9], [600,824,80,50,5], [600,824,80,True])]]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                check_window(dict(panel,pulse=invalid), DAY)
        with self.assertRaises(ValueError):
            merge(self.empty, self.feed, date(2026,12,31), {})
        merged = merge(self.empty, self.feed, self.day, {})
        self.row['workerWindow'] = dict(version=1, rows=panel['rows'])
        self.assertEqual(merge(merged,self.feed,self.day,{}), merged)
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            html = render(stage, '<!-- Singapore study -->', merged, 'https://coolcode.ca/robotwatch/', [], [], date(2027,1,3))
            for copy in (html, (stage/'cases'/SLUG/'index.html').read_text()):
                self.assertIn('60 of 80 in 10 seconds (75.0%)',copy)
                self.assertIn('All 70 reports',copy)
                self.assertIn('19:43 UTC',copy)
                self.assertIn('Scale 0–600',copy)
                self.assertIn('Scale 0–80',copy)
                self.assertIn('including automation',copy)
                self.assertNotIn('sg-legacy',copy)

    def test_browser_mix_only_for_matching_later_care_compass_count(self):
        mix = [[20 + i, 29 - i] for i in range(10)]
        rows = [[788,60,1000,400,250,150,110,70],
                [824,1,100,80,50,40,20,None],
                [1180,60,440,90,None,None,None,490]]
        panel = dict(version=1, rows=rows, mix=mix)
        self.row['workerWindow'] = panel
        for invalid in [None, mix[:-1], mix + [[20,29]], [['20',29]] + mix[1:],
                        [[10,10,29]] + mix[1:], [[9,40]] + mix[1:],
                        [[True,48]] + mix[1:], [[20,30]] + mix[1:]]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                check_window(dict(panel,mix=invalid), DAY)
        with self.assertRaises(ValueError):
            merge(self.empty, self.feed, date(2026,12,31), {})
        merged = merge(self.empty, self.feed, self.day, {})
        self.row['workerWindow'] = dict(version=1, rows=rows)
        self.assertEqual(merge(merged,self.feed,self.day,{}),merged)
        for corrected in (None,580):
            self.row['workerWindow']['rows'] = [*rows[:2], [*rows[2][:-1],corrected]]
            corrected_feed = merge(merged,self.feed,self.day,{})
            self.assertNotIn('mix',corrected_feed['days'][0]['workerWindow'])
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            html = render(stage, '<!-- Singapore study -->', merged, 'https://coolcode.ca/robotwatch/', [], [], date(2027,1,3))
            for copy in (html, (stage/'cases'/SLUG/'index.html').read_text()):
                self.assertIn('490 successful requests',copy)
                self.assertIn('24.5 each',copy)
                self.assertIn('20 to 29',copy)
                self.assertIn('scope="row">150<',copy)
                self.assertIn('scope="row">159<',copy)
                self.assertIn('can’t prove automation',copy)

    def test_only_released_evidence_creates_permanent_page_and_csv(self):
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage/'data').mkdir()
            links, slugs = [], []
            def build(feed, day):
                return render(stage, '<!-- Singapore preview --><!-- Singapore study -->',
                              feed,'https://coolcode.ca/robotwatch/', links, slugs, date(2027,1,day))
            self.assertIn('3 January', build(self.empty,2))
            with self.assertRaises(ValueError):
                build(self.feed,2)
            dest = stage/'cases'/SLUG/'index.html'
            self.assertFalse(dest.exists())
            self.assertEqual(slugs, [])
            landing = build(self.feed,3)
            self.assertIn('20 of 30',landing)
            self.assertEqual(landing.count('id="singapore"'),1)
            self.assertEqual(slugs,[SLUG])
            self.assertIn('01:50 UTC',dest.read_text())
            self.assertIn('../../data/worker-hours.csv',dest.read_text())
            with (stage/'data'/'worker-hours.csv').open() as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(len(rows),24)
            self.assertEqual(rows[1]['day_peak_minute_utc'],'01:50')
            self.assertEqual(rows[22]['singapore_calls'],'')
            self.assertEqual(rows[23]['worldwide_calls'],'')
