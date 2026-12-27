const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../Resources/Runtime.js','utf8');
const idle='永恒日常挂机',other='打本打架必带';
let plans=new Map([[3,other],[9,idle]]),current=3,preset=false,mode='timeout',calls=[],view=null;
const model={IsPreset:()=>preset,GetAllPlanIdList:()=>[...plans.keys()],GetCurPlanId:()=>current,
 GetPlanName:id=>plans.get(id),CheckPlanIsUsing:id=>id===current};
let timers=[];
const ctx={ArtifactModel:{inst:model},ArtifactControl:{inst:{artifact_change_plan_c2s(data){
 assert.deepEqual(Object.keys(data),['plan_id']);calls.push(data.plan_id);
 if(mode==='ack')timers.push(()=>{current=data.plan_id;});
 if(mode==='error')throw Error('unavailable');
}}},PlayerModel:{inst:{role:{id:'me'}}},keyboardTopView:()=>({view}),typingText:()=>false,
 assist:{},targeting:{},CombatTPMgr:{inst:{GetIsTPing:()=>false}},WildIdleModel:{inst:{GetCurAreaId:()=>10}},
 locationSnapshot:()=>({kind:'wild',ready:true}),setTimeout:f=>timers.push(f)};
vm.runInNewContext(source.slice(source.indexOf('  var idleArtifactName='),source.indexOf('  // Raid automation.')),ctx);
const use=(area=10)=>ctx.useIdleArtifact({area});
function flush(){let n=0;while(timers.length){assert(++n<=22);timers.shift()();}}
(async()=>{
 assert.equal(ctx.artifactPlans().targetId,9);
 preset=true;assert.equal(use().status,'preset');preset=false;
 current=null;assert.equal(use().status,'waiting');current=3;
 plans.set(9,'永恒日常');assert.equal(use().status,'missing');
 plans.set(9,idle);plans.set(11,idle);assert.equal(use().status,'duplicate');plans.delete(11);
 view={};assert.equal(use().status,'waiting');view=null;
 assert.equal(use(15).status,'waiting');ctx.assist.locked=true;assert.equal(use().status,'waiting');ctx.assist.locked=false;
 ctx.targeting.enabled=true;assert.equal(use().status,'waiting');ctx.targeting.enabled=false;
 assert.deepEqual(calls,[]);
 mode='ack';let pending=use();assert.equal(use().status,'waiting');assert.equal(current,3);flush();
 let result=await pending;assert.equal(result.status,'changed');assert.equal(result.currentId,9);
 assert.equal(use().status,'active');assert.deepEqual(calls,[9]);
 current=3;mode='timeout';pending=use();flush();assert.equal((await pending).status,'unconfirmed');
 assert.deepEqual(calls,[9,9]);assert.equal(current,3);
 mode='error';await assert.rejects(use(),/unavailable/);assert(!ctx.artifactChanging);
 mode='ack';pending=use();ctx.PlayerModel.inst.role.id='new';flush();assert.equal((await pending).status,'unconfirmed');
 assert.deepEqual([...plans.values()],[other,idle]);
 console.log('PASS artifact exact match, active skip, preset, guards, verified receipt, timeout, role switch and no duplicate writes');
})().catch(e=>{console.error(e);process.exitCode=1});
