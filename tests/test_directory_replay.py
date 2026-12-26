"""Test only invented records and a temporary build clock."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from test_mirendil import ROOT, SLUG, build_fixture, sample
import comparison


def example():
    rows = [[480, i] for i in range(10, 22)] + [[549, i] for i in range(22, 32)]
    first = dict(n=None, first=rows)
    second = dict(n=20, first=[[601, i] for i in range(20)])
    empty = dict(n=0, first=[])
    return dict(day=comparison.DAY, tools=[
        dict(slug=slug, n=42, map=None if i else list(range(10)), c=[first, empty if i else second])
        for i, slug in enumerate(comparison.DIRECTORIES)])


def approve(data):
    digest = hashlib.sha256(json.dumps(data, separators=(',', ':')).encode()).hexdigest()
    return patch('comparison.DIGEST', digest)


class DirectoryReplay(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        shutil.copytree(ROOT / 'web', self.root / 'web')
        for name in ('tool.json', 'README.md'):
            shutil.copy(ROOT / name, self.root / name)
        self.index = self.root / 'dist/index.html'
        self.file = self.root / 'dist/data/comparison.json'
        self.ready = self.root / 'dist/data/behaviour.json'
        self.case = self.root / 'dist/cases' / SLUG / 'index.html'

    def test_digest_and_hold_both_required(self):
        value = example()
        with self.assertRaises(ValueError):
            comparison.check(value, datetime.fromisoformat('2026-12-27T00:00:00Z'))
        with approve(value):
            with self.assertRaises(ValueError):
                comparison.check(value, datetime.fromisoformat('2026-12-27T03:59:59+04:00'))
            comparison.check(value, datetime.fromisoformat('2026-12-27T00:00:00Z'))
            value['tools'][0]['n'] += 1
            with self.assertRaises(ValueError):
                comparison.check(value, datetime.fromisoformat('2026-12-27T00:00:00Z'))

    def test_invalid_positions_groups_and_residuals_fail_closed(self):
        for bad in (dict(n=21, first=[[500, i] for i in range(18)]),
                    dict(n=None, first=[[500, i] for i in range(12)] + [[501, 12]]),
                    dict(n=None, first=[[500, i] for i in range(40, 50)]),
                    dict(n=None, first=[[500, 0]] * 10),
                    dict(n=0, first=[], extra='raw')):
            value = example()
            value['tools'][0]['c'][0] = bad
            with approve(value), self.assertRaises(ValueError):
                comparison.check(value, datetime.fromisoformat('2026-12-27T00:00:00Z'))

    def test_release_needs_published_case_and_adds_permanent_static_table(self):
        data = sample()
        data['comparison'] = example()
        with approve(data['comparison']):
            data['days'][0]['bots'][0]['family'] = 'ShapBot'
            build_fixture(self.root, data)
            self.assertFalse(self.file.exists())
            self.assertFalse(json.loads(self.ready.read_text())['caseReady'])
            self.assertNotIn('id="directory-comparison"', self.index.read_text())
            data['days'][0]['bots'][0]['family'] = 'MirendilBot'
            build_fixture(self.root, data)
            self.assertTrue(json.loads(self.ready.read_text())['caseReady'])
            self.assertEqual(data['comparison'], json.loads(self.file.read_text()))
            self.assertNotIn('comparison', json.loads((self.file.parent/'requests.json').read_text()))
            self.assertIn('data-name="MirendilBot and KeenableBot"', self.index.read_text())
            for path, prefix in [(self.index, './'), (self.case, '../../')]:
                page = path.read_text()
                self.assertIn('id="directory-comparison"', page)
                self.assertIn(prefix+'directory-replay.js', page)
                self.assertIn(prefix+'data/comparison.json', page)
                self.assertIn('22 / 32', page)
                self.assertIn('68.8%', page)
                self.assertIn('KeenableBot reached 10 listed records', page)
                self.assertIn('All listed', page)
                self.assertNotIn('"first":[[', page)
