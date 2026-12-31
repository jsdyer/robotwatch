"""Fictional tool counts for the feed, publication gates and static case pages."""
from datetime import date, datetime
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from build import ROOT, build
import distributed_cases as source
import request_history


def example(stamp='2098-06-03'):
    return dict(day=stamp, opens=125, networks=70,
                tools=[dict(tool='demo-one', opens=65), dict(tool='demo-two', opens=40),
                       dict(tool='demo-three', opens=20)], bins=[0]*8+[70, 40, None]+[0]*13)


def packet(*rows):
    return dict(version=1, cases=list(rows))


class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2098, 6, 5, tzinfo=tz)


class DistributedCases(unittest.TestCase):
    today = date(2098, 6, 5)

    def test_eligibility_privacy_and_remainders(self):
        verify = lambda case: source.check(packet(case), self.today)
        self.assertEqual(verify(example()), packet(example()))
        for change in [
            dict(day='2098-06-04'), dict(day='2098-02-30'), dict(day='2026-12-24'),
            dict(opens=59), dict(networks=29), dict(networks=126), dict(networks=True),
            dict(first=5), dict(timeline=[]), dict(browser='Firefox'), dict(ip='private'),
            dict(tools=[dict(tool='site', opens=65)]), dict(tools=[dict(tool='../jump', opens=65)]),
            dict(tools=[dict(tool='demo', opens=120)]), dict(tools=[dict(tool='demo', opens=8)]),
            dict(tools=[dict(tool='demo', opens=60)]*2), dict(tools=[dict(tool='demo', opens=60, ip='x')]),
            dict(bins=[0]*23), dict(bins=[0]*24), dict(bins=[True]*24), dict(bins=[None]*23+[120]),
            dict(bins=[None]*23+[9]), dict(bins=[None]*23+[126])
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify(dict(example(), **change))
        for bad in [packet(example(), example()), dict(packet(), url='private'), dict(packet(), version=True)]:
            with self.assertRaises(ValueError):
                source.check(bad, self.today)

    def test_immutable_feed_and_independent_refresh(self):
        older, newer = example('2098-01-01'), example()
        self.assertEqual(source.merge(packet(older), packet(newer), self.today), packet(older, newer))
        self.assertEqual(source.merge(packet(older), packet(), self.today), packet(older))
        with tempfile.TemporaryDirectory() as tmp, patch.object(source, 'ROOT', Path(tmp)), \
                patch.object(source, 'datetime', Clock), patch.object(source, 'read') as read:
            path = Path(tmp)/'web/data/requests.json'
            path.parent.mkdir(parents=True)
            original = dict(names={}, days=[], patterns=dict(version=1, days=[], cases=[]))
            path.write_text(json.dumps(original))
            read.return_value = packet(newer)
            source.main(True)
            read.assert_called_once_with(source.FEED)
            self.assertEqual(json.loads(path.read_text()), original)
            source.main(False)
            saved = path.read_bytes()
            self.assertEqual(json.loads(saved), dict(original, distributed=packet(newer)))
            read.return_value = packet(older, dict(newer, networks=90))
            with self.assertRaises(ValueError):
                source.main(False)
            self.assertEqual(path.read_bytes(), saved)
            # An ordinary HTTP refresh never drops the independently released cases.
            with patch.object(request_history, 'ROOT', Path(tmp)), patch.object(request_history, 'read', return_value={}), \
                    patch.object(request_history, 'check', return_value=set()), \
                    patch.object(request_history, 'merge', return_value=dict(names={}, days=[], through='2098-06-03')):
                request_history.import_http(False)
            self.assertEqual(json.loads(path.read_text()), dict(original, distributed=packet(newer), through='2098-06-03'))

    def test_static_build_and_independent_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(ROOT/'web', root/'web')
            for name in ('README.md', 'tool.json'):
                shutil.copy(ROOT/name, root/name)
            path = root/'web/data/requests.json'
            source_data = json.loads(path.read_text())
            item = example()
            slug = item['day']+'-distributed-opens'
            path.write_text(json.dumps(dict(source_data, distributed=packet(item))))
            with patch('datetime.datetime', Clock):
                build(root)
            output = root/'dist'
            archive = output/'data/distributed-cases.json'
            self.assertEqual(json.loads(archive.read_text()), packet(item))
            self.assertNotIn('distributed', json.loads((output/'data/requests.json').read_text()))
            self.assertIn('cases/'+slug+'/', (output/'sitemap.xml').read_text())
            self.assertIn('data-auto="distributed"', (output/'index.html').read_text())
            folder = output/'cases'/slug
            self.assertEqual(json.loads((folder/'record.json').read_text()), item)
            for html in [output/'index.html', folder/'index.html']:
                page = html.read_text()
                self.assertIn('Tool Growth and the homepage counter set these opens aside', page)
                self.assertIn('This case covers distributed tool opens only', page)
                self.assertIn('private Admin reports', page)
                self.assertNotIn('They count on the homepage', page)
            christmas = (output/'cases/2026-12-25-christmas-crawl/index.html').read_text()
            self.assertIn('000120', christmas)
            self.assertIn('This reading predates', christmas)
            for text in ['125 opens across 70 networks', 'demo-one', 'distributed-replay.mjs', '/assets/tool-finder.js',
                         'demo-one and demo-two together accounted for 105', 'at least 2 UTC hours',
                         '70, starting at 08:00 UTC', 'What raised suspicion?', '../../#tactics']:
                self.assertIn(text, (folder/'index.html').read_text())
            path.write_text(json.dumps(dict(source_data, distributed=packet(example('2098-06-04')))))
            with patch('datetime.datetime', Clock), self.assertRaises(ValueError):
                build(root)
            self.assertEqual(json.loads(archive.read_text()), packet(item))
