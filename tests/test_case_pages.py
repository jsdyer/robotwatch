import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from build import software


class CasePages(unittest.TestCase):
    def test_agent_summary_uses_the_entire_burst_for_percentages(self):
        self.assertIn('No software breakdown', software({}))
        html = software(dict(views=250, agents=[
            dict(family='Script', views=140), dict(family='Chrome', views=90)]))
        self.assertIn('140 views (56.0%) · Automation signal', html)
        self.assertIn('90 views (36.0%) · Browser family', html)
        self.assertIn('20 views have labels withheld', html)
