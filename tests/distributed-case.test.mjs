import test from 'node:test'
import assert from 'node:assert/strict'
import {releasedCases} from '../web/distributed-case.mjs'

const when = Date.parse('2032-01-15T00:00:00Z')
const item = {day:'2032-01-13',opens:125,networks:70,tools:[
  {tool:'demo-one',opens:60},{tool:'demo-two',opens:45},{tool:'demo-three',opens:20}
],bins:[70,40,null,...Array(21).fill(0)]}
const read = (row, now=when) => releasedCases({version:1,cases:[row]},now)

test('distributed cases wait a full day after UTC close', () => {
  assert.throws(()=>read(item,when-1))
  assert.deepEqual(read(item),[item])
  assert.deepEqual(releasedCases({version:1,cases:[]},when),[])
  assert.throws(()=>releasedCases({version:1,cases:[item,item]},when))
})

test('reject private data, small groups, revealing remainders and malformed totals', () => {
  for (const patch of [
    {timeline:[]},{first:3},{ip:'example'},{browser:'Chrome'},{day:'2031-02-29'},
    {networks:29},{opens:59},{networks:126},{tools:[{tool:'site',opens:30}]},
    {tools:[{tool:'../private',opens:30}]},{tools:[{tool:'demo',opens:120}]},
    {tools:[{tool:'demo',opens:9}]},{tools:[{tool:'demo',opens:60,asn:0}]},
    {tools:[item.tools[1], item.tools[1]]},{bins:[125]},{bins:Array(24).fill(0)},
    ...[9,120,126,true].map(n=>({bins:[n,...Array(23).fill(null)]}))
  ]) assert.throws(()=>read({...item,...patch}))
})
