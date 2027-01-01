import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import probe from '../web/probe-watch.js';

const archive=JSON.parse(readFileSync(new URL('../web/data/requests.json',import.meta.url)));
const sample=archive.days.find(d=>d.day==='2026-12-30');

test('preserve zero, withheld and missing as three different states',()=>{
  const {cells,covered,firstPeak,peak}=probe.timeline({coverage:[[0,3],[5,8]],bins:[[0,0],[2,30],[6,30],[7,0]]});
  assert.equal(cells.length,288);
  assert.equal(covered,6);
  assert.deepEqual(cells.slice(0,8),[0,null,30,undefined,undefined,null,30,0]);
  assert.deepEqual([firstPeak,peak],[2,30]);
  assert.equal(probe.timeline({coverage:[[4,6]],bins:[]}).firstPeak,4);
});

test('independent 404 and pattern groups, with measured zeros before and after the Dec 30 peak',()=>{
  const errors=probe.measure(sample.responses);
  assert.deepEqual([errors.selected,errors.total,errors.fields.config],[826,20357,519]);
  const {cells,firstPeak,covered}=probe.timeline(sample.probes);
  assert.equal(covered,288);
  assert.equal(firstPeak,184);
  assert.deepEqual(cells.slice(firstPeak-3,firstPeak+4),[null,0,0,236,0,0,0]);
  assert.equal(sample.probes.matches,921);
  assert.equal(sample.probes.missing,741);
  assert.equal(sample.probes.sampled,true);
  assert.deepEqual([sample.portWindow.requests,sample.portWindow.distinct,sample.portWindow.peakDistinct],[16,9,1]);
});

test('only full dates with a published group count enter the weekly chart',()=>{
  const rows=new Map([['2026-12-30',{fields:{cms:71},sampled:true}],['2026-12-29',{fields:{cms:95},partial:true}],
    ['2026-12-28',{fields:{admin:40}}]]);
  const {total,eligible,estimated,days}=probe.series(rows,'2026-12-30','cms');
  assert.equal(total,71);
  assert.equal(eligible.length,1);
  assert.equal(estimated,true);
  assert.deepEqual(days.map(d=>d.value),[null,null,null,null,null,95,71]);
  assert.equal(probe.series(rows,'2026-12-30','config').total,null);
});
