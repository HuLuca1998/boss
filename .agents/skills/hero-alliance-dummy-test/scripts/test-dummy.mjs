import {savePanel} from './panel.mjs'
import { GameClient } from '../../../../mcp/game-client.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const seconds = t => {
  assert(/^\d+:\d\d:\d\d$/.test(t), '木桩时间格式异常')
  return t.split(':').reduce((a,b) => a*60 + Number(b),0)
}

export function validate(m,mode,initial,prev) {
  assert(m.auto === true, '自动战斗未开启或已关闭')
  assert(['ready','cooldown','full'].includes(m.phase), '无法识别伏击')
  assert(m.eid && m.eid === initial.eid, '木桩已切换')
  if (mode === 'active') assert(m.movementAllowed, '走位不可用，检查键盘和界面遮挡')
  const t = seconds(m.time)
  assert(t >= prev && (prev >= 0 || t < 7), '统计未清零或中途重置')
  return t
}

export function summarize(samples) {
  const last = samples.at(-1)
  let full=0, observed=0, missing=0
  for (let i=1;i<samples.length;i++) {
    const a=samples[i-1], dt=samples[i].at-a.at
    assert(dt>=0 && samples[i].eid===a.eid && a.auto && samples[i].auto,'采样不连续或自动关闭')
    if (dt>2500) { missing+=dt; continue }
    observed+=dt
    if (a.phase==='full') full+=dt
  }
  assert(observed>0,'有效样本不足')
  return {time:last.time,total:last.total,dps:last.dps,samples:samples.length,
    moves:samples.filter(s=>s.move).length,fullPercent:+(100*full/observed).toFixed(1),
    gapSeconds:missing/1000}
}

async function snapshot(api) {
  const i=await api('readMagicStones'), e=await api('readMagicStoneEffects')
  const scheme=i.equipped.schemes.find(s=>s.schemeId===i.equipped.activeSchemeId)
  assert(i.revision && i.bag.sync==='synced' && scheme?.slots.length===5 &&
    scheme.slots.every(s=>s.item) && e.source==='server' && e.schemeId===scheme.schemeId &&
    e.suitId===scheme.suitId,'魔石或效果不完整')
  return {session:i.revision.split(':magic:')[0],plan:i.plans.activePlan,scheme:e.schemeId,
    suit:e.suitId,attributes:e.attributes,stones:scheme.slots.map(({slotId,item})=>
      [slotId,item.itemId,item.name,item.potentials])}
}

export async function run(api,mode,limit=300,{base=path.join(root,'analysis'),sleep=wait}={}) {
  assert(['check','active','still'].includes(mode) && Number.isInteger(limit) &&
    limit>=30 && limit<=3600,'用法：check | active [秒] | still [秒]，30–3600 秒')
  const state=await api('exploreState')
  const before=await snapshot(api)
  const initial=await api('dummySample')
  const ui=await api('exploreUI')
  console.log(JSON.stringify({mode,location:state.location.name,auto:state.combat.auto,
    keyboard:state.keyboard.enabled,views:ui.views.map(v=>v.name),initial,before}))
  if(mode==='check') return
  assert(!state.locked && state.location.kind==='wild' && state.combat.auto &&
    state.enemies.some(e=>e.name==='木桩' && String(e.eid)===initial.eid && e.distance<=6),
    '请确认野外木桩六米内且自动战斗开启')
  validate(initial,mode,initial,0)
  const nodes=ui.nodes
  const subtree = node => {
    for(let n=node,depth=0;n && depth<50;depth++,n=nodes.find(v=>v.id===n.parent))
      if(n.name==='TrainingDummySubView') return true
    return false
  }
  const buttons=nodes.filter(b=>b.name==='ResetBtn' && b.hasClick && !b.disabled && subtree(b) &&
    nodes.some(n=>n.parent===b.parent && n.text==='重置统计'))
  assert(!ui.truncated && buttons.length===1 && nodes.some(n=>n.name==='TrainingDummySubView'),
    '不能唯一确定木桩重置按钮')
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'木桩-'+mode+'-'))
  console.log(dir)
  const save=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,2))
  save('before.json',{before,initial,mode,limit})
  const data=[]
  let prev=-1,next=60,lastMove=0
  const guard=()=>assert(!fs.existsSync(path.join(dir,'cancel')),'用户取消')
  const record=m=>{
    guard()
    prev=validate(m,mode,initial,prev)
    fs.appendFileSync(path.join(dir,'samples.jsonl'),JSON.stringify(m)+'\n')
    data.push(m)
  }
  guard()
  await api('exploreClick',{revision:ui.revision,nodeId:buttons[0].id})
  await sleep(1200)
  const deadline=Date.now()+(limit+30)*1000
  while(Date.now()<deadline) {
    guard()
    let m
    for(let attempt=0;attempt<4;attempt++) {
      guard()
      try { m=await api('dummySample'); break }
      catch(error) {
        if(attempt===3 || !error.message.includes('木桩或刺客专精状态不可用')) throw error
        await sleep(150)
      }
    }
    record(m)
    if(prev>=limit) {
      assert(prev<=limit+1,'超过目标时长')
      guard()
      let render
      try { render=await api('exploreRender') } catch(e) {console.warn('截图不可用',e.message)}
      const panel=await api('exploreUI')
      const fields=name=>panel.nodes.filter(n=>n.name===name).map(n=>n.text)
      const skills={time:fields('timeValueTxt')[0],names:fields('skillNameTxt'),
        damage:fields('dmgValueTxt'),share:fields('percentTxt')}
      const after=await snapshot(api)
      guard()
      assert.deepEqual(after,before,'角色、魔石或面板已变化')
      if(mode==='active') assert(data.some(s=>s.move),'未执行主动走位，不能计作主动伏击')
      let screenshot=false
      try { screenshot=savePanel(dir,panel,render) } catch(e) {console.warn('截图裁剪失败',e.message)}
      const report={mode,limit,screenshot,...summarize(data),skills,after}
      save('result.json',report)
      console.log(JSON.stringify(report))
      return report
    }
    if(prev>=next) {
      console.log(m.time,m.total,m.dps)
      assert.deepEqual(await snapshot(api),before,'角色、魔石或面板已变化')
      next+=60
      continue
    }
    if(mode==='active' && m.canStart && prev<limit-3 && Date.now()-lastMove>6000) {
      guard()
      lastMove=Date.now()
      let end
      try { end=await api('dummyAmbush') }
      catch(error) {
        if(!error.message.includes('等待伏击就绪')) throw error
        await sleep(150)
        continue
      }
      record({...end,move:true})
    }
    await sleep(m.phase==='ready'?100:180)
  }
  throw Error('木桩计时超时')
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const client=new GameClient()
  try {
    assert(process.argv.length<=4,'参数过多')
    await run((op,params)=>client.request(op,params),process.argv[2]||'check',
      Number(process.argv[3]??300))
  } finally {client.close()}
}
