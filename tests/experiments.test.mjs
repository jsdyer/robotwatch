import test from 'node:test'
import assert from 'node:assert/strict'
import {baseline,experiments,missChance,published,readings} from '../web/study-model.mjs'

const full={requests:48,distinct:24}
const empty={requests:0,distinct:0}
const day={day:'2026-01-01',edition:'2025-12-29',partial:true,sampled:true,bots:[
  {family:'First',groups:{listed:empty,unlisted:full,forward:{...full,order:0},reverse:{...full,order:null}}},
  {family:'Second',groups:{unlisted:full,html:full}},
  {family:'Future crawler',groups:{links:full}}
]}
const feed={version:1,airport:{date:day.day,listed:60,unlisted:120},cards:24,days:[day]}

test('distinct coverage uses each group size, preserves zero and omits withheld cells',()=>{
  const rows=readings(published(feed),day,experiments[0])
  assert.equal(rows.length,2)
  assert.equal(rows[0].values[0].share,0)
  assert.equal(rows[0].values[1].share,20)
  assert.equal(rows[1].values[0],null)
  assert.equal(rows[1].requests,48)
})
test('all six comparisons use separate groups, historical airport days have no card readings',()=>{
  assert.equal(experiments.length,6)
  const reading=i=>readings(feed,day,experiments[i])
  assert.equal(reading(1)[0].family,'Future crawler')
  assert.deepEqual(reading(2)[0].values.map(v=>v.order),[0,null])
  assert.equal(reading(4)[0].values[0].share,100)
  for(const e of experiments.slice(1))assert.deepEqual(readings(feed,{...day,edition:null},e),[])
})
test('missing, empty and malformed archives do not invent traffic',()=>{
  assert.deepEqual(published({...baseline,version:1}).days,[])
  assert.deepEqual(readings(feed,undefined,experiments[0]),[])
  assert.throws(()=>published({...feed,cards:20}))
  assert.throws(()=>published({...feed,version:2}))
})
test('random draw is without replacement and never a crawler measurement',()=>{
  const tiny={listed:2,unlisted:3}
  assert.equal(missChance(tiny,1),.6)
  assert.equal(missChance(tiny,2),.3)
  assert.equal(missChance(tiny,4),0)
  assert.throws(()=>missChance(tiny,6))
})
