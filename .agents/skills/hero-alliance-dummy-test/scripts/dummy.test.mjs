import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {run,summarize} from './test-dummy.mjs'

function fixture(t,flags={}) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'dummy-test-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const calls=[]
  let clock=100,reads=0
  const sample=()=>({eid:'123',time:'00:00:'+String(clock).padStart(2,'0'),at:clock*1000,
    movementAllowed:!flags.blocked,auto:!flags.off,phase:'ready',canStart:true,total:'500M',dps:'16.6M/秒'})
  const api=async op=>{
    calls.push(op)
    switch(op){
      case 'exploreState':return {location:{kind:'wild'},combat:{auto:!flags.off},keyboard:{enabled:true},
        enemies:[{name:'木桩',eid:'123',distance:3}]}
      case 'readMagicStones':return {revision:'a:magic:1',bag:{sync:'synced'},plans:{activePlan:2},
        equipped:{activeSchemeId:4,schemes:[{schemeId:4,suitId:1,slots:Array.from({length:5},(_,slotId)=>
          ({slotId,item:{itemId:flags.changed && clock===30?99:slotId}}))}]}}
      case 'readMagicStoneEffects':return {source:'server',schemeId:4,suitId:1,attributes:[]}
      case 'exploreRender':return {}
      case 'exploreUI':return {views:[],revision:1,nodes:[
        {id:'1',name:flags.wrong?'Other':'TrainingDummySubView'},
        {id:'2',parent:'1',name:'ResetBtn',hasClick:true},{id:'3',parent:'1',text:'重置统计'}]}
      case 'exploreClick':clock=0;return {}
      case 'dummyAmbush':return {...sample(),phase:'full'}
      case 'dummySample':
        if(clock===100)clock=40
        else if(flags.rollback && ++reads===5)clock=1
        else clock++
        return sample()
      default:throw Error(op)
    }
  }
  const sleep=async()=>{if(flags.cancel)fs.writeFileSync(path.join(base,fs.readdirSync(base)[0],'cancel'),'')}
  return {calls,start:mode=>run(api,mode,30,{base,sleep})}
}

for(const mode of ['active','still']) test(mode,async t=>{
  const f=fixture(t,{blocked:mode==='still'})
  const report=await f.start(mode)
  assert.equal(report.time,'00:00:30')
  assert.equal(report.moves,mode==='active'?1:0)
  assert.equal(f.calls.filter(c=>c==='exploreClick').length,1)
})
for(const flag of ['blocked','off','wrong','rollback','changed','cancel'])test(flag,async t=>{
  const f=fixture(t,{[flag]:true})
  await assert.rejects(f.start('active'))
  if(['off','blocked','wrong'].includes(flag))assert(!f.calls.includes('exploreClick'))
  if(flag==='cancel')assert(!f.calls.includes('dummyAmbush'))
})
test('check is read only',async t=>{
  const f=fixture(t,{off:true})
  await f.start('check')
  assert(!f.calls.includes('exploreClick') && !f.calls.includes('dummyAmbush'))
})
test('exclude gaps from coverage',()=>{
  const x=[0,1000,5000,6000].map(at=>({auto:true,eid:'1',at,phase:at<5000?'full':'ready'}))
  assert.equal(summarize(x).fullPercent,50)
  assert.equal(summarize(x).gapSeconds,4)
})
