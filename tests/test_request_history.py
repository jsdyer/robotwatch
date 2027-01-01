from copy import deepcopy
from datetime import date
from pathlib import Path
from unittest.mock import call, patch
import sys, unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from request_history import CATALOGUE, catalogue_names, merge, START

class TestRequestHistory(unittest.TestCase):
    def setUp(self):
        self.latest=date(2027,1,2)
        self.empty=dict(start=START,through=None,days=[],names={})
        self.names={'new-tool':'New Tool'}
        self.row=dict(family='GPTBot',requests=100,large=10,missing=None,tools=[dict(tool='new-tool',requests=40)])
        self.day=dict(day=START,sampled=False,partial=True,bots=[self.row])
        self.data=dict(start=START,through=START,days=[self.day])

    def ingest(self,old=None):
        return merge(old or self.empty,self.data,self.latest,self.names)

    def test_rolling_source_and_full_day_corrections(self):
        previous=self.ingest()
        self.assertEqual(previous,self.ingest(previous))
        self.row['requests']=130
        self.assertEqual(130,self.ingest(previous)['days'][0]['bots'][0]['requests'])
        self.day['partial']=False
        self.row['requests']=200
        updated=self.ingest(previous)
        self.assertEqual(200,updated['days'][0]['bots'][0]['requests'])
        self.day['partial']=True
        self.row['requests']=12
        self.row['tools']=[]
        self.assertEqual(updated,self.ingest(updated))
        self.day['day']=self.data['through']='2027-01-02'
        self.day['bots']=[]
        self.assertEqual(self.ingest(updated)['days'],updated['days']+[self.day])

    def test_keep_original_labels_and_counts_when_catalogue_changes(self):
        saved=self.ingest()
        self.day['day']=self.data['through']='2027-01-02'
        self.names.update({'new-tool':'Different title', 'host':'New home'})
        self.row['tools']=[dict(tool='host', requests=50), dict(tool='new-tool', requests=30)]
        result=self.ingest(saved)
        self.assertEqual(result['names'], {'new-tool':'New Tool', 'host':'New home'})
        self.assertEqual(result['days'][0], saved['days'][0])
        self.assertEqual(result['days'][1]['bots'][0]['tools'], self.row['tools'])

    def test_incomplete_name_retry_can_supply_a_missing_security_day(self):
        self.day['partial']=False
        saved=self.ingest()
        self.day.update(partial=True,bots=[],firewall=dict(partial=False,sampled=True,events=0,kinds=[]))
        result=self.ingest(saved)['days'][0]
        self.assertEqual(result['bots'],saved['days'][0]['bots'])
        self.assertFalse(result['partial'])
        self.assertEqual(result['firewall'],self.day['firewall'])

    def add_usage(self):
        self.day['day'] = self.data['through'] = '2026-12-30'
        self.row['bytes'] = 1000
        self.day.update(partial=False, allowance=dict(version=1, reads=1125, writes=501, calls=None),
                        timeGrid=dict(version=1, sampled=False, total=200, bytes=5000,
                                      namedTotal=100, namedBytes=1000, checkTotal=None, checkBytes=None,
                                      requests=[20]*10+[0]*14, named=[10]*10+[0]*14, checks=None))

    def test_usage_retry_preserves_complete_day_and_fills_independent_metric(self):
        self.add_usage()
        saved = deepcopy(self.ingest())
        del self.day['timeGrid'], self.day['allowance']
        self.assertEqual(self.ingest(saved), saved)
        self.day.update(partial=True, sampled=True, bots=[],
                        allowance=dict(version=1, reads=None, writes=None, calls=0))
        result = self.ingest(saved)
        row = result['days'][0]
        self.assertEqual(row['timeGrid'], saved['days'][0]['timeGrid'])
        self.assertEqual(row['allowance'], dict(version=1, reads=1125, writes=501, calls=0))
        self.assertIsNone(saved['days'][0]['allowance']['calls'])
        self.assertEqual(self.ingest(result), result)

    def test_usage_retry_rejects_invalid_panel_and_drops_incompatible_grid(self):
        self.add_usage()
        saved = deepcopy(self.ingest())
        self.day['timeGrid']['requests'][0] = 9
        with self.assertRaises(ValueError):
            self.ingest(saved)
        self.assertEqual(saved['days'][0]['timeGrid']['requests'][0], 20)
        del self.day['timeGrid']
        # A five-request mismatch fails residual checks. The larger
        # correction is a plausible suppressed margin on its own, but
        # the previous clock belongs to a different set of family totals.
        for count, size in [(105, 1000), (80, 800)]:
            with self.subTest(count=count):
                self.row.update(requests=count, bytes=size)
                result = self.ingest(saved)['days'][0]
                self.assertNotIn('timeGrid', result)
                self.assertEqual(result['allowance'], saved['days'][0]['allowance'])
        self.day['allowance']['raw'] = 50000
        with self.assertRaises(ValueError):
            self.ingest(saved)

    def test_no_raw_fields_small_groups_unreleased_duplicates_or_unknown_tools(self):
        for invalid in [dict(ip='x'),dict(family='Arbitrary Name'),dict(requests=True),dict(large=5),dict(missing=8),
                        dict(tools=[dict(tool='missing',requests=30)]),
                        dict(tools=[dict(tool='new-tool',requests=1)]),
                        dict(tools=[dict(tool='new-tool',requests=100)]*2)]:
            copy=deepcopy(self.data)
            copy['days'][0]['bots'][0].update(invalid)
            with self.assertRaises(ValueError):merge(self.empty,copy,self.latest,self.names)
        self.day['day']=self.data['through']='2027-01-03'
        with self.assertRaises(ValueError):self.ingest()
        self.day['day']=self.data['through']=START
        self.data['days'].append(self.day)
        with self.assertRaises(ValueError):self.ingest()

    def test_empty_release_cannot_erase_a_later_day_or_republish_early(self):
        empty={k:v for k,v in self.empty.items() if k!='names'}
        self.assertEqual(merge(self.empty,empty,date(2026,12,23),{}),self.empty)
        with self.assertRaises(ValueError):merge(self.empty,self.data,date(2026,12,24),self.names)
        for family in ('MirendilBot','RiverBot','ShapBot','CoolCode checks'):
            self.row.update(family=family)
            old=self.ingest()
            self.assertEqual(merge(old,empty,self.latest,{}),old)
            self.assertEqual(old['names'],self.names)

    def test_404_totals_are_independent_of_watched_file_totals(self):
        self.row.update(family='ShapBot',missing=95,large=0)
        self.assertEqual(self.ingest()['days'][0]['bots'][0]['large'],0)
        self.assertIsNone(self.ingest()['days'][0]['bots'][0]['missing'])
        self.row['missing']=100
        self.assertEqual(self.ingest()['days'][0]['bots'][0]['missing'],100)

    def test_complements_and_user_triggered_tool_names(self):
        self.row['large']=92
        self.row['tools'][0]['requests']=98
        bot=self.ingest()['days'][0]['bots'][0]
        self.assertIsNone(bot['large'])
        self.assertEqual(bot['tools'],[])
        self.row.update(family='ChatGPT-User',tools=[dict(tool='new-tool',requests=40)])
        self.assertEqual(self.ingest()['names'],{})

    def add_signals(self):
        self.day['verification']=dict(partial=False,sampled=True,
            categories=[dict(category='AI Crawler',requests=150),dict(category='Unclassified',requests=45)],
            byAgent=[dict(category='AI Crawler',family='GPTBot',requests=120),
                     dict(category='AI Crawler',family='No recognised name',requests=20)])
        self.day['responses']=dict(partial=False,sampled=False,events=100,kinds=[dict(kind='config',events=90)])
        self.day['firewall']=dict(partial=True,sampled=True,events=10,
                                  kinds=[dict(kind='Browser Integrity Check',events=10)])

    def test_independent_group_corrections_and_older_imports(self):
        older=self.ingest()
        self.add_signals()
        saved=self.ingest(older)
        self.assertEqual(saved['days'][0],self.day)
        self.assertEqual(self.ingest(saved),saved)
        self.day.pop('verification')
        self.day['responses']=dict(partial=True,sampled=True,events=None,kinds=[])
        self.day['firewall']=dict(partial=False,sampled=True,events=0,kinds=[])
        updated=self.ingest(saved)
        for key in ['verification','responses']:
            self.assertEqual(updated['days'][0][key],saved['days'][0][key])
        self.assertEqual(updated['days'][0]['firewall']['events'],0)
        self.day['day']=self.data['through']='2027-01-02'
        self.day['bots']=[]
        self.assertEqual(self.ingest(updated)['days'],updated['days']+[self.day])

    def test_reject_new_small_counts_tiny_remainders_unknown_fields_and_free_text(self):
        self.add_signals()
        for field,invalid in [
                ('verification',dict(categories=[dict(category='Unknown from request',requests=500)])),
                ('verification',dict(categories=[dict(category='AI Crawler',requests=148)])),
                ('verification',dict(categories=[dict(category='AI Crawler',requests=90)])),
                ('verification',dict(byAgent=[dict(family='Arbitrary',category='AI Crawler',requests=20)])),
                ('verification',dict(byAgent=[dict(family='GPTBot',category='AI Crawler',requests=9)])),
                ('verification',dict(byAgent=[dict(family='GPTBot',category='AI Crawler',requests=20)]*2)),
                ('verification',dict(byAgent=[dict(family='No recognised name',category='Unclassified',requests=30)])),
                ('responses',dict(kinds=[dict(kind='config',events=96)])),
                ('responses',dict(kinds=[dict(kind='config',events=40,path='private')])),
                ('responses',dict(events=8,kinds=[])),('responses',dict(events=True,kinds=[])),
                ('responses',dict(kinds=[dict(kind='request name',events=20)])),
                ('firewall',dict(kinds=[dict(kind='config',events=10)])),
                ('firewall',dict(sampled=False)),('firewall',dict(ip='private')),
                ('firewall',dict(events=None)),('firewall',dict(kinds=[dict(kind='Rate limiting',events=3)]))]:
            with self.subTest(field=field,invalid=invalid):
                copy=deepcopy(self.data)
                copy['days'][0][field].update(invalid)
                with self.assertRaises(ValueError):merge(self.empty,copy,self.latest,self.names)

    def test_job_sums_and_new_response_bytes(self):
        self.row.update(family='CoolCode checks',bytes=2000,tools=[])
        self.day.update(checks=[dict(job='Link audit',requests=80,bytes=1200)],checksPartial=True)
        saved=self.ingest()
        self.assertEqual(saved['days'][0],self.day)
        self.assertEqual(self.ingest(saved),saved)
        for invalid in [dict(requests=91),dict(requests=0),dict(requests=100),dict(requests=101),dict(requests=True),
                        dict(bytes=2001),dict(bytes=0.1),dict(job='Unpublished name'),dict(ip='ignored')]:
            copy=deepcopy(self.data)
            copy['days'][0]['checks'][0].update(invalid)
            with self.assertRaises(ValueError):merge(self.empty,copy,self.latest,self.names)
        for patch in [dict(bytes=-1),dict(bytes=True),dict(bytes=2**53),dict(family='Googlebot')]:
            copy=deepcopy(self.data)
            copy['days'][0]['bots'][0].update(patch)
            with self.assertRaises(ValueError):merge(self.empty,copy,self.latest,self.names)
        self.day['checks'].append(dict(job='Link audit',requests=20,bytes=800))
        with self.assertRaises(ValueError):self.ingest()
        self.day['checks'][1]['job']='Render checks'
        self.day.update(partial=False,checksPartial=False)
        full=self.ingest()
        self.day.update(partial=True,checks=[],checksPartial=True)
        self.row.update(bytes=1100)
        self.assertEqual(self.ingest(full),full)

    def add_probes(self):
        self.day['day'] = self.data['through'] = '2027-01-01'
        self.day['partial'] = False
        self.day['probes'] = dict(version=1, sampled=True, coverage=[[1, 5], [23, 288]],
                                  matches=100, missing=50, bins=[[1, 35], [3, 0], [287, 40]],
                                  groups=[dict(kind='admin_panels', matches=40, missing=20),
                                          dict(kind='wordpress', matches=30, missing=20)])
        return self.day['probes']

    def test_probe_release_and_revisions_preserve_coverage(self):
        before = self.ingest()
        panel = self.add_probes()
        first = self.ingest(before)
        self.assertEqual(first['days'], before['days'] + [self.day])
        self.assertEqual(self.ingest(first), first)
        self.day.pop('probes')
        self.assertEqual(self.ingest(first), first)
        for coverage in ([[1, 4], [23, 288]], [[0, 4], [5, 288]]):
            self.day['probes'] = dict(panel, coverage=coverage)
            self.assertEqual(self.ingest(first), first)
        # A retry of an incomplete crawler series can improve independent probe coverage.
        self.day.update(partial=True, bots=[], probes=dict(panel, coverage=[[0, 288]], sampled=False))
        improved = deepcopy(self.ingest(first))
        self.assertEqual(improved['days'][-1]['probes'], self.day['probes'])
        self.assertEqual(improved['days'][-1]['bots'], [self.row])
        self.day['probes']['sampled'] = True
        self.assertEqual(self.ingest(improved), improved)

    def test_accept_probe_suppression_and_confirmed_zero(self):
        panel = self.add_probes()
        for fields in [dict(matches=None, missing=None, groups=[], bins=[]),
                       dict(matches=0, missing=0, groups=[], bins=[[3, 0]]),
                       dict(missing=None, groups=[dict(kind='wordpress', matches=70, missing=None)]),
                       dict(groups=[dict(kind='java_pages', matches=100, missing=50)],
                            bins=[[1, 100]])]:
            self.day['probes'] = dict(panel, **fields)
            self.assertEqual(self.ingest()['days'][0]['probes'], self.day['probes'])

    def test_recovered_probe_dates_still_obey_release_cutoff(self):
        self.add_probes()
        for number in range(26, 32):
            stamp = f'2026-12-{number}'
            self.day['day'] = self.data['through'] = stamp
            self.latest = date(2026, 12, number - 1)
            with self.assertRaises(ValueError):
                self.ingest()
            self.latest = date(2026, 12, number)
            self.assertEqual(self.ingest()['days'], [self.day])

    def test_reject_probe_early_date_raw_fields_invalid_coverage_and_small_differences(self):
        panel = self.add_probes()
        group = panel['groups'][0]
        for change in [dict(raw='x'), dict(version=True), dict(version=2), dict(sampled=1),
                       dict(matches=7), dict(matches=False), dict(matches=None), dict(missing=9),
                       dict(missing=102), dict(missing=99), dict(missing=None),
                       dict(coverage=[]), dict(coverage=[[1, 3], [3, 288]]),
                       dict(coverage=[[0, 289]]), dict(coverage=[[0, 0]]), dict(coverage=[[0, True]]),
                       dict(coverage=[[0, 5], [4, 288]]), dict(coverage=[[1, 5, 6]]),
                       dict(bins=[[5, 15]]), dict(bins=[[2, 30], [2, 0]]), dict(bins=[[2, 40], [1, 20]]),
                       dict(bins=[[True, 20]]), dict(bins=[[3, 3]]), dict(bins=[[3, 92]]),
                       dict(bins=[[3, 120]]), dict(bins=[[3, 10, 0]]), dict(bins=[None]),
                       dict(coverage=[[1, 2]], bins=[[1, 80]]),
                       dict(matches=None, missing=None, groups=[], bins=[[1, 0]]),
                       dict(matches=None, missing=None, groups=[], bins=[[1, 20]]),
                       dict(groups=[group, group]), dict(groups=list(reversed(panel['groups']))),
                       dict(groups=[dict(group, raw='x')]), dict(groups=[dict(group, kind='unknown')]),
                       dict(groups=[dict(group, kind=[])]), dict(groups=[dict(group, matches=6)]),
                       dict(groups=[dict(group, matches=94, missing=None)]),
                       dict(groups=[dict(group, missing=35)]), dict(groups=[dict(group, missing=3)]),
                       dict(groups=[dict(group, matches=70, missing=45)]),
                       dict(groups=[dict(group, matches=70, missing=25)])]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.day['probes'] = dict(panel, **change)
                self.ingest()
        self.day['probes'] = panel
        for stamp in ('2026-12-25', '2027-01-03'):
            self.day['day'] = self.data['through'] = stamp
            with self.subTest(stamp=stamp), self.assertRaises(ValueError):
                self.ingest()

    def test_port_windows_align_across_years_and_survive_omissions(self):
        self.day['day'] = self.data['through'] = '2026-12-30'
        self.day['partial'] = False
        panel = dict(version=1, start='2026-12-26', sampled=False,
                     requests=28, distinct=5, peakDistinct=2)
        self.day['portWindow'] = panel
        saved = deepcopy(self.ingest())
        self.day.pop('portWindow')
        self.assertEqual(self.ingest(saved), saved)
        self.day['portWindow'] = dict(panel, sampled=True, requests=30)
        self.assertEqual(self.ingest(saved), saved)
        self.day['day'] = self.data['through'] = '2027-01-04'
        self.latest = date(2027, 1, 4)
        self.day['portWindow'] = dict(panel, start='2026-12-31')
        next_release = self.ingest(saved)
        self.assertEqual(next_release['days'], saved['days'] + [self.day])

    def test_reject_port_window_inference_noncanonical_blocks_and_extra_fields(self):
        self.day['day'] = self.data['through'] = '2026-12-30'
        self.day['partial'] = False
        panel = dict(version=1, start='2026-12-26', sampled=True, requests=25, distinct=15, peakDistinct=6)
        for change in [dict(version=False), dict(sampled=0), dict(start='2026-12-25'),
                       dict(ports=[1]), dict(at=5), dict(ip='x'),
                       dict(requests=7, distinct=5, peakDistinct=3), dict(requests=None),
                       dict(requests=0, distinct=1, peakDistinct=1), dict(requests=True),
                       dict(distinct=0), dict(distinct=26), dict(distinct=65534, requests=80000),
                       dict(peakDistinct=0), dict(peakDistinct=16), dict(peakDistinct=True)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.day['portWindow'] = dict(panel, **change)
                self.ingest()
        for stamp, start in [('2026-12-29', '2026-12-25'), ('2026-12-31', '2026-12-27'),
                             ('2027-01-04', '2026-12-31')]:
            self.day['day'] = self.data['through'] = stamp
            self.day['portWindow'] = dict(panel, start=start)
            with self.subTest(stamp=stamp), self.assertRaises(ValueError):
                self.ingest()

    def test_aggregate_limits_eligibility_and_retention(self):
        self.row.update(requests=500,tools=[dict(tool='new-tool',requests=435)])
        run=dict(family='GPTBot',tool='new-tool',minutes=5,requests=383,distinct=243,ordered=False)
        self.day['trails']=dict(partial=True,sampled=True,runs=[run])
        saved=deepcopy(self.ingest())
        for change in (dict(ordered=True),dict(requests=430),dict(distinct=381),dict(distinct=122),
                       dict(minutes=2),dict(minutes=True),dict(family='ShapBot'),dict(client='unsafe')):
            self.day['trails']['runs']=[dict(run,**change)]
            with self.assertRaises(ValueError):
                self.ingest()
        self.day['trails']['runs']=[run,run]
        with self.assertRaises(ValueError):
            self.ingest()
        del self.day['trails']
        self.assertEqual(saved,self.ingest(saved))
        self.row['tools']=[]
        self.assertNotIn('trails',self.ingest(saved)['days'][0])


class TestMergedToolNames(unittest.TestCase):
    def setUp(self):
        self.active = dict(id='host', title='Host tool', access='browser',
                           source='https://github.com/jsdyer/host', url='https://coolcode.ca/host/')
        self.public = dict(schema='coolcode.catalogue.v1', count=1, tools=[self.active])
        self.alias = dict(id='old-tool', title='Historical title', access='browser',
                          source='https://github.com/jsdyer/host/tree/main/merged/old-tool',
                          url='https://coolcode.ca/host/old-tool/')

    def test_resolve_only_missing_labels_preserve_history_and_distinct_ids(self):
        with patch('request_history.read', side_effect=[self.public, self.alias]) as fetch:
            labels = catalogue_names({'host', 'old-tool', 'saved', 'robotwatch'}, {'saved': 'Old title'})
            self.assertEqual(labels, {'host': 'Host tool', 'old-tool': 'Historical title'})
            self.assertEqual(fetch.call_args_list, [call(CATALOGUE),
                             call('https://coolcode.ca/api/v1/tools/old-tool.json')])
            self.assertEqual(catalogue_names({'old-tool', 'robotwatch'}, labels), {})
            self.assertEqual(fetch.call_count, 2)

    def test_directory_section_requires_exact_tool_and_site_source(self):
        record = dict(id='doctorcompass', title='Doctor Compass', access='browser',
                      url='https://coolcode.ca/directory/doctorcompass/',
                      source='https://github.com/jsdyer/jsdyer.github.io/tree/main/merged/doctorcompass')
        with patch('request_history.read', side_effect=[self.public, record]):
            self.assertEqual(catalogue_names({'doctorcompass'}, {}), {'doctorcompass': 'Doctor Compass'})
        other = {k: v.replace('doctorcompass', 'another') for k, v in record.items()}
        for bad in (other, dict(record, source=record['source'].replace('jsdyer.github.io', 'directory'))):
            with patch('request_history.read', side_effect=[self.public, bad]), self.assertRaises(ValueError):
                catalogue_names({bad['id']}, {})

    def test_reject_unverified_aliases(self):
        for change in [dict(id='another'), dict(access='install'), dict(title=''),
                       dict(title='Hidden\ncharacters'), dict(url='https://other.example/host/old-tool/'),
                       dict(url='https://coolcode.ca/missing/old-tool/'), dict(source='https://other.example'),
                       dict(url='https://coolcode.ca/host/elsewhere/')]:
            with self.subTest(change=change), patch('request_history.read',
                    side_effect=[self.public, dict(self.alias, **change)]), self.assertRaises(ValueError):
                catalogue_names({'old-tool'}, {})
        with patch('request_history.read', side_effect=[self.public]) as fetch, self.assertRaises(ValueError):
            catalogue_names({'../bad'}, {})
        self.assertEqual(fetch.call_count, 1)
