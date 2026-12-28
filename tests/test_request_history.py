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
