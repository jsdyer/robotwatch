import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from build import software, network_checks


class CasePages(unittest.TestCase):
    def test_agent_summary_uses_the_entire_burst_for_percentages(self):
        self.assertIn('No software breakdown', software({}))
        html = software(dict(views=250, agents=[
            dict(family='Script', views=140), dict(family='Chrome', views=90)]))
        self.assertIn('140 views (56.0%) · Automation signal', html)
        self.assertIn('90 views (36.0%) · Browser family', html)
        self.assertIn('20 views have labels withheld', html)

    def test_network_summary_uses_the_claimed_family_as_denominator(self):
        self.assertIn('first five cases predate', network_checks({}))
        html = network_checks(dict(views=250, agents=[
            dict(family='Googlebot', views=100, network=dict(match=80, outside=20)),
            dict(family='Chrome', views=150)]))
        self.assertIn('80 of 100 views', html)
        self.assertIn('80.0%', html)
        self.assertIn('20 came from outside', html)
        self.assertNotIn('Chrome', html)
