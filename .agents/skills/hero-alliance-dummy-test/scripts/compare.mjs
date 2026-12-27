// Offline comparison of current and legacy training logs. Never connects to the game.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {summarize} from './test-dummy.mjs'

const inputs=process.argv.slice(2)
assert(inputs.length,'传入一轮或多轮测试目录，旧记录可传入 .jsonl 文件')
const rows=inputs.map(input=>{
  const legacy=input.endsWith('.jsonl')
  const source=legacy?input:path.join(input,'samples.jsonl')
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
  const end=read(legacy?input.slice(0,-6)+'-end.json':path.join(input,'result.json'))
  const before=read(legacy?input.slice(0,-6)+'-before.json':path.join(input,'before.json'))
  const data=fs.readFileSync(source,'utf8').trim().split('\n').map(line=>JSON.parse(line))
  const summary=summarize(data)
  for(const k of ['time','total','dps'])assert.equal(summary[k],end[k],input+' 结算与日志不符')
  assert(data.every((x,i)=>x.auto && x.eid===before.initial.eid && (!i || x.time>=data[i-1].time)),input+' 中途重置或切换木桩')
  if(legacy)assert.deepEqual(end.equipment,before.equipment)
  else assert.deepEqual(end.after,before.before)
  const mode=before.mode.replace(/\d+$/,'')
  assert(['active','still'].includes(mode) && (mode==='active')===(summary.moves>0),input+' 走位与模式不符')
  const e=before.baseline??before.before
  return {source,mode,plan:legacy?before.userPlan:e.plan,suit:e.suitId??e.suit,
    y:e.attributes.find(a=>a.attrId===1141)?.display??null,...summary}
})
if(new Set(rows.map(r=>r.mode+r.time)).size>1)console.error('打法或时长不同，请分开解读，不能直接排名。')
console.log(JSON.stringify(rows,null,2))
