import copy, json, sys, tempfile, unittest, shutil
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build import ROOT,build
from refresh import validate,merge

class RobotTests(unittest.TestCase):
    def setUp(self):
        self.seed=json.loads((ROOT/'web/data/archive.json').read_text())
        self.now=datetime(2099,1,3,12,0,tzinfo=timezone.utc)
        self.new={**next(c for c in self.seed['cases'] if c['tool']=='planetpapers' and c['kind']=='direct'),
                  'day':'2099-01-01','id':'2099-01-01-new-tool-1','tool':'new-tool','name':'New tool','all':None,'matched':None}
        self.packet={'day':self.new['day'],'minutes':1440,'cases':[self.new],
                  'bots':[{'day':'2099-01-01','family':'Googlebot','views':300}],
                  'health':dict(samples=55,failures=1,slow=3,medianMs=200)}
        self.feed={'version':1,'checked_at':self.now.isoformat(),'days':[self.packet]}

    def test_freeze_and_add(self):
        validate(self.seed)
        a,s=merge(self.seed,self.feed,self.now)
        self.assertEqual(a['cases'][:-1],self.seed['cases'])
        self.assertEqual(a['cases'][-1],self.new)
        self.assertEqual(merge(a,self.feed,self.now)[0],a)
        self.new['name']='Conflicting edit'
        with self.assertRaises(ValueError):merge(a,self.feed,self.now)

    def test_agent_counts_are_optional_and_match_automation_and_browser_totals(self):
        n=self.new['views']
        self.new.update(checked=n,flags=n-30,agents=[dict(family='Googlebot',views=n-50),
            dict(family='Chrome',views=30),dict(family='WebDriver',views=20)])
        self.packet['bots']=[dict(day=self.new['day'],family='WebDriver',views=20)]
        archive,_=merge(self.seed,self.feed,self.now)
        self.assertEqual(archive['cases'][-1]['agents'],self.new['agents'])
        self.assertEqual(archive['cases'][:-1],self.seed['cases'])
        self.packet['bots'][0]['views']=25
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)

    def test_case_agents_reject_raw_fields_partial_counts_and_small_differences(self):
        n=self.new['views']
        self.new.update(checked=n,flags=n-30)
        valid=dict(family='Script',views=10)
        for agents in [None,[],[valid,valid],[dict(valid,views=True)],[dict(valid,views=9)],
                       [dict(valid,family='Chrome/124')],[dict(valid,family=[])],[dict(valid,asn=1234)],
                       [dict(valid,views=n)],[dict(valid,views=n-31)],[dict(family='Chrome',views=28)]]:
            self.new['agents']=agents
            with self.subTest(agents=agents),self.assertRaises(ValueError):
                merge(self.seed,self.feed,self.now)
        self.new.update(checked=n-10,agents=[valid])
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        self.new.update(kind='unknown',checked=None,flags=None)
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)

    def test_network_results_are_optional_complete_and_protect_both_outcomes(self):
        n=self.new['views']
        self.new.update(checked=n,flags=n)
        self.packet['bots'][0]['views']=n
        for check in [dict(match=n,outside=0),dict(match=0,outside=n),dict(match=n-10,outside=10)]:
            self.new['agents']=[dict(family='Googlebot',views=n,network=check)]
            archive,_=merge(self.seed,self.feed,self.now)
            self.assertEqual(archive['cases'][-1]['agents'][0]['network'],check)
            self.assertEqual(archive['cases'][:-1],self.seed['cases'])
        self.packet['bots'][0]['views']=n-1
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        self.packet['bots'][0]['views']=n
        for check in [None,[],dict(match=n),dict(match=n,outside=0,range='hidden'),dict(match=n,outside=False),
                      dict(match=n-1,outside=1),dict(match=9,outside=n-9),dict(match=n-10,outside=0),
                      dict(match=n,outside=10),dict(match=0,outside=n,unavailable=0)]:
            self.new['agents']=[dict(family='Googlebot',views=n,network=check)]
            with self.subTest(check=check), self.assertRaises(ValueError):
                merge(self.seed,self.feed,self.now)
        self.new['agents']=[dict(family='WebDriver',views=n,network=dict(match=n,outside=0))]
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)

    def test_daily_activity_and_tools_without_a_case(self):
        self.packet['cases']=[]
        bot=self.packet['bots'][0]
        bot.update(network=dict(match=230,outside=50),tools=[dict(tool='other',name='Other')])
        a,_=merge(self.seed,self.feed,self.now)
        self.assertEqual(a['cases'],self.seed['cases'])
        self.assertEqual(a['bots'][-1],bot)
        self.assertEqual(a,merge(a,self.feed,self.now)[0])
        # Old approved rows may have neither field. Presence is independent
        # of whether network numbers cleared the publication threshold.
        del bot['network']
        bot['views']=12
        b,_=merge(self.seed,self.feed,self.now)
        self.assertNotIn('network',b['bots'][-1])
        self.assertEqual(b['bots'][-1]['tools'],bot['tools'])
        with self.assertRaises(ValueError):merge(a,self.feed,self.now)
        self.packet['bots'].append(bot.copy())
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        self.packet['bots']=[]
        with self.assertRaises(ValueError):merge(a,self.feed,self.now)

    def test_daily_status_privacy_and_tool_allowlist(self):
        self.packet['cases']=[]
        bot=self.packet['bots'][0]
        target=dict(tool='public-tool',name='Public Tool')
        bot.update(views=30,network=dict(match=10,outside=20),tools=[target])
        for family in ['Amzn-SearchBot','Amzn-User','OAI-AdsBot','ChatGPT-User','Claude-User','Other Google','Perplexity-User']:
            row={**bot,'family':family}
            self.packet['bots']=[row]
            if family=='Amzn-SearchBot':
                merge(self.seed,self.feed,self.now)
            else:
                with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
            del row['tools']
            merge(self.seed,self.feed,self.now)
        for net in [dict(match=9,outside=10),dict(match=10,outside=9),dict(match=10,outside=11),
                    dict(match=20,outside=20),dict(match=0,outside=0),dict(match=10,outside=True),
                    dict(match=10,outside=10,raw='hidden'),None,{}]:
            self.packet['bots']=[dict(bot,network=net)]
            with self.subTest(net=net),self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        for tools in [[],[target,target],None,[{**target,'views':10}],[dict(target,name='bad\nname')],
                      [dict(target,tool='site')],[dict(target,tool='robotwatch')],[dict(target,tool='noticeguide')],
                      [dict(target,tool='pwncheck-kanon')],[dict(target,tool='../private')],
                      [dict(tool=f't{i}',name='Title') for i in range(11)]]:
            self.packet['bots']=[dict(bot,tools=tools)]
            with self.subTest(tools=tools),self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        self.packet['bots']=[dict(bot,network=dict(match=0,outside=30))]
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        self.packet['bots']=[dict(bot,family='Script')]
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)

    def test_daily_checks_protect_residuals_against_case_results(self):
        n=self.new['views']
        self.new.update(checked=n,flags=n,agents=[dict(family='Googlebot',views=n,network=dict(match=n-20,outside=20))])
        bot=self.packet['bots'][0]
        bot.update(views=n+20,network=dict(match=n-10,outside=30))
        merge(self.seed,self.feed,self.now)
        for net in [dict(match=n-15,outside=35),dict(match=n-5,outside=25),dict(match=n+10,outside=10)]:
            bot['network']=net
            with self.subTest(net=net),self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)

    def test_unexpected_fields_undersized_samples_stale_or_early_payload_do_not_pass(self):
        for changes in [{'id':'bad/route'},{'untrusted':'secret'},{'reach':'8–9'},{'peak':80},
                        {'bins':{'1':3,'0':self.new['peak']}},{'flags':3},{'tool':'robotwatch'}]:
            f=copy.deepcopy(self.feed)
            f['days'][0]['cases'][0].update(changes)
            with self.assertRaises(ValueError):merge(self.seed,f,self.now)
        with self.assertRaises(ValueError):merge(self.seed,{**self.feed,'days':[]},self.now)
        self.feed['checked_at']='2099-01-02T00:00:00Z'
        with self.assertRaises(ValueError):merge(self.seed,self.feed,self.now)
        with self.assertRaises(ValueError):merge(self.seed,self.feed,datetime(2099,1,2,tzinfo=timezone.utc))

    def test_comparisons_are_delayed_optional_protected_and_immutable(self):
        c = dict(requests=8000,named=7400,sampled=True,views=800,opens=50,flagged=680)
        self.packet['comparison'] = c
        a, _ = merge(self.seed,self.feed,self.now)
        self.assertEqual(a['coverage'][-1]['comparison'], c)
        self.assertEqual(merge(a,self.feed,self.now)[0],a)
        self.packet['comparison'] = dict(c, requests=8100)
        with self.assertRaises(ValueError):
            merge(a,self.feed,self.now)
        for patch in [dict(raw='hidden'),dict(requests=True),dict(sampled=1),dict(named=2),
                      dict(named=7999),dict(named=8001),dict(views=5),dict(opens=7),dict(opens=799),
                      dict(flagged=744),dict(flagged=760),dict(flagged=304),dict(views=445)]:
            self.packet['comparison']=dict(c,**patch)
            with self.subTest(patch=patch),self.assertRaises(ValueError):
                merge(self.seed,self.feed,self.now)
        self.packet['comparison'] = {k:v for k,v in c.items() if k != 'flagged'}
        merge(self.seed,self.feed,self.now)
        self.packet['minutes'] = 1400
        with self.assertRaises(ValueError):
            merge(self.seed,self.feed,self.now)
        self.packet['minutes'] = 1440
        self.feed['checked_at']='2099-01-03T00:01:00Z'
        with self.assertRaises(ValueError):
            merge(self.seed,self.feed,datetime(2099,1,2,23,59,tzinfo=timezone.utc))

    def test_permanent_case_pages_and_metadata(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            shutil.copytree(ROOT/'web',folder/'web')
            for f in ('README.md','tool.json'):shutil.copy(ROOT/f,folder/f)
            build(folder)
            output=folder/'dist'
            studies=(output/'index.html').read_text().count('class="box paper study"')
            self.assertEqual(len(list((output/'cases').glob('*/index.html'))),len(self.seed['cases'])+studies)
            study='cases/2026-12-25-christmas-crawl/'
            html=(output/study/'index.html').read_text()
            self.assertIn('000120',html)
            self.assertIn('../../#christmas-crawl',html)
            self.assertIn(study,(output/'sitemap.xml').read_text())
            self.assertIn(study,(output/'index.html').read_text())
            self.assertIn('Data Drawer',(output/'cases/2026-12-24-datadrawer-1/index.html').read_text())
            self.assertIn('application/ld+json',(output/'index.html').read_text())
            self.assertTrue((output/'libraries/index.html').is_file())
            landing=(output/'index.html').read_text()
            self.assertNotIn('data-no-coolcode-layout',landing)
            self.assertEqual(landing.count('/assets/tool-metrics.js'),1)
            self.assertIn('<title>Compare web crawler traffic · Robot Watch · CoolCode</title>',landing)
            for path in output.glob('cases/*/index.html'):
                article=path.read_text()
                self.assertEqual(article.count('<meta name="description"'),1)
                self.assertEqual(article.count('rel="canonical"'),1)
                self.assertIn('/assets/tool-finder.js',article)
            self.assertFalse((output/'worker').exists())
