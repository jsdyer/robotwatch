from pathlib import Path
import unittest,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from public_reference import prepare,SOURCE


class PublishedLists(unittest.TestCase):
    def test_public_fields_only_and_no_partial_or_invalid_networks(self):
        a={'ipv4Prefix':'8.8.8.0/24'}
        b={'ipv6Prefix':'2606:4700::/32'}
        edition='2026-11-10T02:30:00Z'
        result=prepare(dict(creationTime=edition,prefixes=[a,b],note='discard'),123)
        self.assertEqual(result,dict(source=SOURCE,creationTime=edition,prefixes=[a,b],fetched=123))
        for invalid in [[],[a],[b],[a,b,{'ipv4Prefix':'127.0.0.0/8'}],[a,b,{'ipv6Prefix':'8.8.8.0/24'}]]:
            with self.assertRaises(ValueError):
                prepare(dict(creationTime=edition,prefixes=invalid),123)
