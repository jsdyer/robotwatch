"""Offline tests for the fixed-window certificate comparison."""
from datetime import date, timedelta
import json
from pathlib import Path
import ssl
import sys
import tempfile
import unittest
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import certificate_watch as watch


def packet(*rows):
    return dict(version=1, days=list(rows))


class CertificateWatch(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.path = root / 'web/data/requests.json'
        self.path.parent.mkdir(parents=True)
        self.original = {'days': [{'day': '2026-12-29'}], 'names': {'example': 'Référence'}}
        self.path.write_text(json.dumps(self.original), encoding='utf-8')
        self.today = self.mock(watch, 'utc_today', return_value=watch.FIRST)
        self.mock(watch, 'ROOT', root)
        # Every test uses a local fake connection, including failure and retry cases.
        self.connect = self.mock(watch.socket, 'create_connection')
        self.context = self.mock(watch.ssl, 'create_default_context')
        self.wrap = self.context.return_value.wrap_socket
        self.tls = self.wrap.return_value.__enter__.return_value

    def mock(self, obj, name, *args, **kwargs):
        replacement = patch.object(obj, name, *args, **kwargs)
        self.addCleanup(replacement.stop)
        return replacement.start()

    def archive(self):
        return json.loads(self.path.read_text(encoding='utf-8'))

    def test_only_verified_sni_and_matching_dns_entries_count(self):
        host = 'api.coolcode.ca'
        for names, expected in [
            (['API.COOLCODE.CA'], 'exact'),
            (['*.coolcode.ca', 'www.coolcode.ca'], 'wildcard'),
            (['api.coolcode.ca', '*.COOLCODE.CA'], 'both'),
            (['coolcode.ca', '*.api.coolcode.ca', '*.*.ca', 'www.coolcode.ca'], None),
            ([], None)
        ]:
            with self.subTest(expected=expected):
                self.tls.getpeercert.return_value = {
                    'subjectAltName': [('URI', host), *[('DNS', n) for n in names]],
                    'subject': ((('commonName', host),),)
                }
                self.assertEqual(watch.sample(host), expected)
        self.context.assert_called_with()
        self.connect.assert_called_with((host, 443), timeout=8)
        self.wrap.assert_called_with(self.connect.return_value.__enter__.return_value, server_hostname=host)
        self.assertEqual(self.tls.method_calls, [call.getpeercert()] * 5)
        self.connect.reset_mock()
        for invalid in ['coolcode.ca', 'another.invalid', 'api.coolcode.ca:443']:
            with self.assertRaises(ValueError):
                watch.sample(invalid)
        self.connect.assert_not_called()

    def test_failures_are_null_and_only_unresolved_host_is_retried(self):
        self.connect.side_effect = TimeoutError('private failure details')
        watch.main(False)
        first = dict(day='2027-01-02', www=None, api=None)
        self.assertEqual(self.archive(), dict(self.original, certificateWatch=packet(first)))
        self.assertEqual([c.args[0] for c in self.connect.call_args_list],
                         [('www.coolcode.ca', 443), ('api.coolcode.ca', 443)])
        self.connect.side_effect = None
        self.wrap.side_effect = [ssl.SSLCertVerificationError('private error'), self.wrap.return_value]
        self.tls.getpeercert.return_value = {
            'subjectAltName': [('DNS', 'api.coolcode.ca'), ('DNS', 'private.invalid')],
            'serialNumber': 'private serial'
        }
        watch.main(False)
        self.assertEqual(self.archive()['certificateWatch'], packet(dict(first, api='exact')))
        self.wrap.side_effect = None
        self.connect.reset_mock()
        self.tls.getpeercert.return_value = {'subjectAltName': [('DNS', '*.coolcode.ca')]}
        watch.main(False)
        watch.main(False)
        self.connect.assert_called_once_with(('www.coolcode.ca', 443), timeout=8)
        self.assertEqual(self.archive(), dict(self.original, certificateWatch=packet(
            dict(first, www='wildcard', api='exact'))))
        self.assertEqual(watch.EMPTY, packet())

    def test_check_only_and_dates_outside_window_are_offline(self):
        before = self.path.read_bytes()
        watch.main(True)
        for stamp in [date(2027, 1, 1), date(2027, 4, 2)]:
            self.today.return_value = stamp
            watch.main(False)
        self.assertEqual(self.path.read_bytes(), before)
        self.connect.assert_not_called()
        self.context.assert_not_called()

    def test_no_backfill_or_cross_midnight_assignment_and_final_day_included(self):
        self.assertEqual((watch.LAST - watch.FIRST).days + 1, 90)
        self.tls.getpeercert.return_value = {'subjectAltName': [('DNS', '*.coolcode.ca')]}
        self.today.side_effect = [watch.FIRST, watch.FIRST, watch.FIRST + timedelta(days=1)]
        watch.main(False)
        self.today.side_effect = None
        self.today.return_value = date(2027, 4, 1)
        watch.main(False)
        first = dict(day='2027-01-02', www='wildcard', api=None)
        last = dict(day='2027-04-01', www='wildcard', api='wildcard')
        source = self.archive()['certificateWatch']
        self.assertEqual(source, packet(first, last))
        self.assertEqual(watch.publication(source, date(2027, 4, 2)), packet(first))
        self.assertEqual(watch.publication(source, date(2027, 4, 3)), source)

    def test_publication_delay_and_source_validation_include_unreleased_rows(self):
        row = dict(day='2027-01-02', www='both', api=None)
        source = packet(row)
        self.assertEqual(watch.publication(source, date(2027, 1, 3)), packet())
        self.assertEqual(watch.publication(source, date(2027, 1, 4)), source)
        self.assertEqual(source, packet(row))
        for bad in [packet(row, row), dict(source, version=True), dict(source, extra='metadata'),
                    dict(source, days=None), packet(dict(row, serial='hidden')),
                    packet(dict(row, day='2027-01-01')), packet(dict(row, day='2027-01-04')),
                    packet(dict(row, day='2027-01-32')), packet(dict(row, api='www.coolcode.ca')),
                    packet(dict(row, api=False)), packet(dict(row, www=['both'])),
                    packet(dict(day=row['day'], api='exact'))]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                watch.publication(bad, date(2027, 1, 3))
        with self.assertRaises(ValueError):
            watch.publication(packet(dict(row, day='2027-04-02')), date(2027, 4, 4))

    def test_invalid_history_or_failed_replacement_preserves_archive(self):
        before = self.path.read_bytes()
        self.tls.getpeercert.return_value = None
        with patch.object(Path, 'replace', side_effect=OSError('disk full')), self.assertRaises(OSError):
            watch.main(False)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])
        self.connect.reset_mock()
        self.path.write_text('{"certificateWatch":{"version":3}}', encoding='utf-8')
        invalid = self.path.read_bytes()
        for check_only in (True, False):
            with self.assertRaises(ValueError):
                watch.main(check_only)
        self.connect.assert_not_called()
        self.assertEqual(self.path.read_bytes(), invalid)
