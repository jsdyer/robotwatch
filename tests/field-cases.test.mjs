import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import model from '../web/field-cases.js';

test('charts require a unique approved entry whose last UTC date has cleared the hold', () => {
  const row = {id:'2001-05-06-example', day:'2001-05-06'};
  const data = {version:1, cases:[row]};
  const at = Date.parse('2001-05-08T00:00:00Z');
  assert.equal(model.released(data, row.id, at - 1), undefined);
  assert.equal(model.released(data, row.id, at), row);
  assert.equal(model.released(data, 'absent', at), undefined);
  assert.equal(model.released({...data, version:2}, row.id, at), undefined);
  assert.equal(model.released({...data, cases:[row, row]}, row.id, at), undefined);
  assert.equal(model.released({...data, cases:[{...row, day:'2001-04-01'}]}, row.id, at), undefined);
});

test('replay keeps observations grouped and rejects duplicates and undersize groups', () => {
  const a = Array.from({length:10}, (_, i) => [25, i * 2]);
  const b = Array.from({length:10}, (_, i) => [20, i * 2 + 1]);
  const {times, minutes} = model.sequence([...a, ...b], 22);
  assert.deepEqual(minutes, [20, 25]);
  assert.deepEqual(times.slice(18), [25, 20, null, null]);
  assert.throws(() => model.sequence([...a, ...b, b[0]], 22));
  assert.throws(() => model.sequence([...a, ...b.slice(1)], 22));
  assert.throws(() => model.sequence([...a, ...b], 19));
});

test('hypothetical routes can traverse a wrapped edge and a tie, never a missing or earlier group', () => {
  const edges = [[5, 1], [2], [4], [], [0], [3, 4]];
  const paths = model.routes(edges, [5, 9, 8, 5, null, 5]);
  assert.deepEqual(paths.get(3), [0, 5, 3]);
  assert.equal(paths.has(2), false);
  assert.equal(paths.has(4), false);
  assert.equal(model.routes(edges, [null]).size, 0);
});

test('minute intervals count both endpoints and preserve different units', () => {
  const waves = model.waves([[12, 12, 12], [27, 31, 35]]);
  assert.deepEqual(waves.map(w => w.duration), [1, 5]);
  assert.deepEqual(waves.map(w => w.rate), [12, 7]);
  assert.deepEqual(model.cumulative([12, 35, 20]), [12, 47, 67]);
  assert.equal(model.band(0), '0 to <10%');
  assert.equal(model.band(50), '50 to <60%');
  assert.equal(model.band(90), '90–100%');
});

test('frozen Manitoba reference contains only public names and record slugs', () => {
  const entries = JSON.parse(readFileSync(new URL('../scripts/manitoba-records.json', import.meta.url)));
  assert.equal(entries.length, 594);
  assert.equal(new Set(entries.map(e => e[1])).size, entries.length);
  for (const entry of entries) {
    assert.equal(entry.length, 2);
    assert.match(entry[0], /, MB(?:$| · )/);
    assert.match(entry[1], /^[0-9a-f]{16}$/);
  }
});
