from copy import deepcopy
from datetime import date
from pathlib import Path
import sys, unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from request_history import merge,START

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
        for family in ('MirendilBot','RiverBot','ShapBot'):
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
