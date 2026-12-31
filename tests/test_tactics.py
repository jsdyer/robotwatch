"""Show only published evidence. Distinguish missing counts from observed zeroes."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import tactics


def observation(label, allowed, excluded=None):
    groups = {'allowed': dict(distinct=allowed, requests=2*allowed)}
    if excluded is not None:
        groups['excluded'] = dict(distinct=excluded, requests=excluded)
    return dict(family=label, groups=groups)


class Evidence(unittest.TestCase):
    def test_coverage_and_paired_counts(self):
        day = dict(day='2026-12-26', sampled=True, partial=True,
                   bots=[observation('One', 10, 0), observation('Two', 10, 11),
                         observation('Hidden', 12), observation('Three', 10, 10)])
        newer = dict(day, day='2026-12-28', bots=[observation('Incomplete', 18)])
        html = tactics.comparison(dict(cards=24, days=[newer, day]))
        self.assertIn('Sampled · Partial day', html)
        self.assertIn('Launch day', html)
        self.assertIn('0 of 24', html)
        self.assertIn('10 of 24', html)
        self.assertNotIn('20 of 24', html)
        self.assertNotIn('Incomplete', html)
        self.assertNotIn('Hidden', html)
        self.assertIn('Two label', html)
        self.assertIn('Compare 1 more', html)
        self.assertNotIn('0 of', tactics.comparison(dict(cards=24, days=[newer])))
        later = dict(newer, bots=[observation('Later', 10, 0)])
        html = tactics.comparison(dict(cards=24, days=[later, day]))
        self.assertNotIn('Launch day', html)
        self.assertNotIn('Two label', html)
        self.assertIn('Later label', html)

    def test_examples_link_only_to_existing_cases(self):
        row = dict(day='2098-08-01', sampled=True, partial=False, family='Name', missing=1100,
                   requests=2200, reasons=['missing'], id='2098-08-01-http-name')
        other = dict(row, day='2098-08-02', reasons=['burst'], missing=None)
        html = tactics.missing_case(dict(cases=[other, row]))
        self.assertIn('./cases/2098-08-01-http-name/', html)
        self.assertIn('1,100 returned a 404', html)
        self.assertNotIn('returned a 404', tactics.missing_case(dict(cases=[other])))
        self.assertNotIn('./cases/', tactics.distributed_case(dict(cases=[])))
        wave = dict(day='2098-02-01', opens=112, networks=39)
        html = tactics.distributed_case(dict(cases=[wave, dict(wave, day='2098-01-01')]))
        self.assertIn('./cases/2098-02-01-distributed-opens/', html)
        self.assertIn('112 opens across 39 networks', html)
