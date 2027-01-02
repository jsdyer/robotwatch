"""Synthetic cases for both independent publication gates and the static reader."""
import json
from datetime import date, datetime
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from build import ROOT, build
import http_cases
import request_history


def example(stamp='2098-06-03', family='Common Crawl'):
    return dict(id=stamp+'-http-'+family.lower().replace(' ', '-'), day=stamp, family=family,
                requests=50000, missing=1000, redirects=5000, sampled=True, partial=True, peak=2000,
                bins=[None, 2000, 2000, 2000] + [0]*92,
                gap=dict(unique=998, paired=410), top=dict(tool='example-tool', requests=5000),
                reasons=['gap', 'burst', 'volume', 'missing', 'redirects', 'tool'])


def packet(*cases):
    return dict(version=1, cases=list(cases))


class Time(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2098, 6, 5, tzinfo=tz)


class Cases(unittest.TestCase):
    today = date(2098, 6, 5)

    def test_day_must_have_closed_a_full_day_ago(self):
        self.assertEqual(http_cases.check(packet(example()), self.today), packet(example()))
        with self.assertRaises(ValueError):
            http_cases.check(packet(example('2098-06-04')), self.today)
        with self.assertRaises(ValueError):
            http_cases.check(packet(example('2026-12-26')), self.today)
        older = dict(example('2026-12-26'), requests=50000, missing=None, redirects=None,
                     peak=None, bins=None, top=None, gap=None, reasons=['volume'])
        self.assertEqual(http_cases.check(packet(older), self.today), packet(older))

    def test_exact_disclosure_rules_and_triggers(self):
        changes = [
            dict(rawUrl='private'), dict(family='unknown', id='2098-06-03-http-unknown'),
            dict(partial=1), dict(sampled=None), dict(id='../unexpected'),
            dict(requests=2**53), dict(missing=5), dict(peak=49999), dict(redirects=49001),
            dict(missing=44999), dict(bins=[0]*95), dict(bins=[9]*96),
            dict(bins=[None]*95+[49999]), dict(bins=[50001]+[0]*95), dict(bins=[False]*96),
            dict(gap=dict(unique=1001, paired=None)), dict(gap=dict(unique=100, paired=99)),
            dict(gap=dict(unique=99, paired=20)), dict(gap=dict(unique=500, paired=7)),
            dict(gap=dict(unique=100, paired=50, path='private')), dict(top=dict(tool='site', requests=5000)),
            dict(top=dict(tool='../other', requests=8000)), dict(top=dict(tool='a'*81, requests=5001)),
            dict(top=dict(tool='a', requests=49999)), dict(top=dict(tool='other', requests=4999)),
            dict(peak=1999), dict(requests=49999), dict(missing=999), dict(redirects=4999),
            dict(reasons=[]), dict(reasons=['gap']), dict(reasons=list(reversed(example()['reasons']))),
        ]
        for change in changes:
            with self.subTest(change=change), self.assertRaises(ValueError):
                http_cases.check(packet(dict(example(), **change)), self.today)
        for bad in [dict(packet(), private=True), packet(example(), example()), dict(packet(), version=True)]:
            with self.assertRaises(ValueError):
                http_cases.check(bad, self.today)

    def test_rolling_feed_is_immutable_and_conflicts_are_atomic(self):
        first, second = example('2098-01-01'), example()
        self.assertEqual(http_cases.merge(packet(first), packet(second), self.today), packet(first, second))
        self.assertEqual(http_cases.merge(packet(first, second), packet(second), self.today), packet(first, second))
        with tempfile.TemporaryDirectory() as tmp, patch.object(http_cases, 'ROOT', Path(tmp)), \
                patch.object(http_cases, 'datetime', Time), patch.object(http_cases, 'read') as read, \
                patch('request_history.import_http') as companion, patch('behaviour.main'), \
                patch('studies.main'), patch('patterns.main'), patch('distributed_cases.main'), \
                patch('open_reviews.main'), patch('bot_claims.main'), patch('certificate_watch.main'):
            path = Path(tmp)/'web/data/http-cases.json'
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps(packet(first)))
            read.return_value = packet(second)
            http_cases.main(True)
            read.assert_called_once_with(http_cases.FEED)
            self.assertEqual(json.loads(path.read_text()), packet(first))
            http_cases.main(False)
            self.assertEqual(json.loads(path.read_text()), packet(first, second))
            saved = path.read_bytes()
            read.return_value = packet(example('2098-02-02'), dict(second, partial=False))
            with self.assertRaisesRegex(RuntimeError, 'automatic HTTP cases'):
                request_history.main(False)
            companion.assert_called_once_with(False)
            self.assertEqual(path.read_bytes(), saved)
            read.side_effect = OSError
            with self.assertRaisesRegex(RuntimeError, 'automatic HTTP cases'):
                request_history.main(False)
            self.assertEqual(path.read_bytes(), saved)

    def test_build_holds_pages_and_sitemap_until_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(ROOT/'web', root/'web')
            for name in ('README.md', 'tool.json'):
                shutil.copy(ROOT/name, root/name)
            source = root/'web/data/http-cases.json'
            source.write_text(json.dumps(packet()))
            build(root)
            output = root/'dist'
            item = example()
            slug = item['id']
            record = output/'cases'/slug
            first = (output/'index.html').read_text()
            self.assertNotIn('http-replay.mjs', first)
            self.assertNotIn(slug, first)
            source.write_text(json.dumps(packet(example('2098-06-04'))))
            with patch('datetime.datetime', Time), self.assertRaises(ValueError):
                build(root)
            self.assertEqual(first, (output/'index.html').read_text())
            self.assertNotIn('-http-common-crawl', (output/'sitemap.xml').read_text())
            self.assertEqual(json.loads((output/'data/http-cases.json').read_text()), packet())
            source.write_text(json.dumps(packet(item)))
            with patch('datetime.datetime', Time):
                build(root)
            self.assertIn('data-auto="http"', (output/'index.html').read_text())
            self.assertIn('data-http-case="'+slug+'"', (output/'index.html').read_text())
            self.assertIn('cases/'+slug+'/', (output/'sitemap.xml').read_text())
            page = (record/'index.html').read_text()
            for text in ['../../#auto-'+slug, '../../http-replay.mjs', '998 Salmon Lines',
                         '410 of the 998', '/assets/tool-finder.js', 'rel="canonical"', 'Only part']:
                self.assertIn(text, page)
            self.assertEqual(json.loads((record/'record.json').read_text()), item)
            self.assertEqual(json.loads((output/'data/http-cases.json').read_text()), packet(item))
