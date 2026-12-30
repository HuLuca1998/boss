const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../Resources/Party.js','utf8');
const runtime=fs.readFileSync(__dirname+'/../Resources/Runtime.js','utf8');
new vm.Script(runtime.replace('/* PARTY_MODULE */',()=>source));
let now=1000,view,team,sync,owner,created,ads=[],calls=[],filter,rows,config;
class NotifySureView{
 constructor(){this.args={content:'team_061',confirmText:'team_066',cancelText:'team_065',confirmFun(){},cancelFun(){}};this.leftBtn={};this.rightBtn={};}
 OnleftBtnClick(){calls.push('dismiss');view=null;}
 OnrightBtnClick(){calls.push('follow');view=null;}
}
const tm={get MyTeamInfo(){return team;},get IsInTeam(){return !!team;},get ImLeader(){return team?.leader_id==='me';},
 get MyStatus(){return sync?1:2;},GetMemberLimitByInstType:()=>[1,5],CheckIsForbidTeamOpt:()=>false,
 HasApplyThisTeam:()=>false,GetTeamInfoById:()=>null,defaultTeamSetting:{min_level:1,max_level:99},LeaveTeam(){calls.push('leave');}};
const ctx={Date:{now:()=>now*1000},Time:{GetServerTime:()=>now},TeamModel:{inst:tm},TeamDefine:{FreeTeamInstType:0},
 PlayerModel:{inst:{role:{id:'me',level:97},IsMySelf:id=>id==='me'}},TeamControl:{inst:{
 team_join_team_c2s(id){calls.push('join:'+id);},team_create_team_c2s(s){assert.equal(s.need_apply,false);assert.equal(s.instance_type,0);calls.push('create');},
 SendRecruit(channels){assert.deepEqual(Array.from(channels),[1001]);calls.push('send:'+team.team_setting.recruit.msg);return true;}}},
 ChatModel:{inst:{_chatDataMap:new Map([[1001,new Map([[0,ads]])]])}},EventMgr:{AddEvent(e,p,cb){created=cb;},RemoveEvent(){},AddOnceEvent(e,p,cb){created=cb;}},TeamEvent:{OnTeamCreateSucc:1},
 WildModel:{inst:{insId2WildReviveInfoMap:new Map(),GetWildSyncLeaderId:()=>owner,CheckIsWildSync:()=>sync}},WildIdleModel:{inst:{GetInsIdsInArea:()=>[1],GetInsIdByFieldId:()=>1}},
 OutEventModel:{inst:{UpdateOutEventInfoMap(){},GetOutEventCfgListByInsId:()=>[{id:7,type:23}]}},
 OutEventGeneralModel:{inst:{CheckIsTeamTypeOutEvent:()=>true}},OutEventBattleModel:{inst:{GetRotOutEventMonPoint:()=>2}},
 BadWordFilter:{CheckOrFilterWords(text,cb){filter=cb;}},CrossTeamModel:{inst:{CheckIsInCrossTeam:()=>false}},
 MapModel:{inst:{RequestBossReviveInfo(){ctx.WildModel.inst.insId2WildReviveInfoMap.set(1,{});}}},teamFollowing:()=>sync,typingText:()=>false,keyboardTopView:()=>({view}),
 NotifySureView,UIMgr:{inst:{GetView:()=>view}},keyboardVisible:()=>true,L:x=>x,assist:{},targeting:{},suspendHunt(){},
 targetContext:()=>null,types:{chat:{channel:{team_recruit:1001},data_type:{team_recruit:2}},team:{agent_status:{follow:1}},
 outevent_status:{enable:0,unable:1,got:2,interactive:3}},snapshot:()=>({location:ctx.locationSnapshot(),fieldId:1,areaId:10,rows}),
 locationSnapshot:()=>({ready:true,kind:'wild'}),CombatTPMgr:{inst:{GetIsTPing:()=>false}}};
vm.runInNewContext(source,ctx);
function ad(id,age=0,note='',num=1,order=0){return {timestamp:now-age,order,type:2,sender:{id:'L'+id},message:id+'#0#1#99#'+num+'#5#1#'+note};}
function reset(){
 ctx.partyReset();team=view=null;sync=false;owner='L2';calls=[];now=1000;ads.length=0;filter=null;
 rows=[{kind:'normal',insId:1,pointId:2,bossId:7,status:'cooldown',cdSeconds:1100}];
 config={enabled:true,age:15,include:'装备',exclude:'副本',rank:true,slots:1,members:1,join:true,joinWait:8,load:15,
  host:true,publish:true,posts:1,ad:'装备',postGap:60,create:5,threshold:1,disband:true,minutes:10,unknown:true,pollution:1,
  idleBan:30,dirtyBan:60,doneBan:20,failedBan:2,gap:5,reserve:30,rest:60,failures:3};
}
function tick(delta=0){now+=delta;return ctx.partyTick({config,run:1,selected:['1-2'],area:10});}
function joined(){team={team_id:'2',leader_id:'L2',agent_list:[{}],team_setting:{instance_type:0}};}
function request(){
 ads.push(ad(1,2,'装备'),ad(2),ad(3,0,'',5),ad(4,0,'副本'));
 tick();tick(3);assert.deepEqual(calls,['join:2']);
}
function follow(){
 request();joined();tick();view=new NotifySureView();tick();assert.equal(calls.at(-1),'follow');
 sync=true;tick();ctx.WildModel.inst.insId2WildReviveInfoMap.set(1,{});rows[0].status='ready';
}
function map(status,id='L2'){ctx.OutEventModel.inst.UpdateOutEventInfoMap({events:[{event_id:7,status}]},id);}
reset();config.observe=true;ads.push(ad(2));assert.match(tick().text,/匹配/);assert.deepEqual(calls,[]);
reset();ads.push(ad(1,16));tick();tick(3);assert.deepEqual(calls,[]);
ads.push(ad(2,0,'装备',1,1),ad(3,0,'',1,2),ad(5,3));assert.match(tick().event,/选中 0 秒前 · 候选 3 条 · 最近 5 条秒数 0\/0\/3/);assert.deepEqual(calls,['join:3']);
tick(9);tick(5);assert.equal(calls.length,1);ads.push(ad(4));tick();assert.equal(calls.at(-1),'join:4');
reset();tick();ctx.partyReceive({...ad(2),channel_id:1001});tick(3);assert.equal(calls.at(-1),'join:2');
reset();joined();tick();tick(700);assert.deepEqual(calls,[]);
reset();request();joined();tick();view=new NotifySureView();view.args.content='purchase';tick();assert.equal(calls.length,1);
view.args.content='team_061';view.rightBtn.disabled=true;tick();assert.equal(calls.length,1);
view.rightBtn.disabled=false;tick();assert.equal(calls.at(-1),'follow');tick(16);assert.equal(calls.at(-1),'leave');
reset();follow();map(0,'me');assert.match(tick(3).text,/待核验/);map(0);tick();assert.equal(calls.at(-1),'leave');
tick(15);assert.equal(calls.filter(x=>x==='leave').length,1);
team=null;sync=false;const refresh=ctx.MapModel.inst.RequestBossReviveInfo;ctx.MapModel.inst.RequestBossReviveInfo=()=>{};tick();tick(4);ctx.MapModel.inst.RequestBossReviveInfo=refresh;assert.equal(calls.length,3);
reset();follow();map(2);assert.match(tick(3).text,/无污染/);tick(596);assert.equal(calls.length,2);tick(1);assert.equal(calls.at(-1),'leave');
reset();follow();map(2);config.finish=true;tick(3);rows[0].status='cooldown';assert.equal(tick().kills,1);tick(3);assert.equal(calls.at(-1),'leave');
reset();follow();map(2);team.leader_id='me';sync=false;
assert.match(tick().event,/接任队长/);tick(2);assert.deepEqual(calls,['join:2','follow','leave']);
team=null;assert.match(tick().event,/已确认离队/);
reset();follow();team.leader_id='me';view={viewVo:{id:1277}};assert.match(tick().event,/等待可退队.*窗口 1277/);
assert.equal(tick().event,'');
view=null;tick();assert.equal(calls.at(-1),'leave');
reset();follow();team.leader_id='me';team.team_id='manual';tick(900);assert.equal(calls.length,2);
reset();follow();team.leader_id='me';team.team_setting.instance_type=1;tick(900);assert.equal(calls.length,2);
reset();joined();team.leader_id='me';tick(900);assert.deepEqual(calls,[]);
reset();follow();map(2);config.idle=true;config.idleSeconds=20;
tick(19);assert.equal(calls.length,2);assert.match(tick(1).event,/队长停滞/);
reset();follow();map(2);config.idle=true;config.idleSeconds=20;tick(2);
rows[0].status='cooldown';tick(18);assert.equal(calls.length,2);
console.log('PASS promotion immediate leave, blocked retry, manual teams, 20s idle, kill resets inactivity');
reset();follow();config.idle=true;config.idleSeconds=60;map(2);tick(61);assert.equal(calls.at(-1),'leave');
reset();follow();map(2);config.slow=true;config.slowMinutes=3;tick(181);assert.equal(calls.at(-1),'leave');
reset();follow();owner='other';tick(2);tick(16);assert.equal(calls.at(-1),'leave');
reset();rows[0].status='ready';tick();team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0},agent_list:[{}]};created();tick();tick();filter(false);
assert.equal(tick().hold,false);tick(60);assert.deepEqual(calls,['create','send:装备']);rows[0].status='cooldown';tick();tick(3);assert.equal(calls.at(-1),'leave');
reset();ads.push(ad(2));const debug=(action,teamId)=>ctx.partyDiagnostic({op:'partyAction',action,teamId,config});
assert.throws(()=>debug('join','1'));debug('join','2');joined();view=new NotifySureView();debug('follow','2');
assert.throws(()=>debug('leave','9'));debug('leave','2');assert.deepEqual(calls,['join:2','follow','leave']);
reset();joined();assert.throws(()=>debug('leave','2'));assert.equal(calls.length,0);
console.log('PASS party freshness, follow confirmation, map owner, timeout, exit, team identity, recruitment, diagnostic actions');
function batch(count,ready){
 reset();config.threshold=0;
 rows=Array.from({length:count},(_,i)=>({...rows[0],pointId:i+2,status:i<ready?'ready':'cooldown',cdSeconds:i<ready?0:(i-ready+1)*20}));
}
function step(delta=0){now+=delta;return ctx.partyTick({config,run:1,selected:rows.map(b=>b.insId+'-'+b.pointId),area:10});}
// Replay the 05:21 departure, then the 1276 result arriving nine seconds later.
{
 const handle=runtime.slice(runtime.indexOf('function handleAreaBossBox('),runtime.indexOf('function avoidEmptyKeyBoss('));
 vm.runInNewContext(handle,ctx);
 let keys=3,requests=0;
 Object.assign(ctx,{popupLastAction:0,popupRecorder:{active:{}},popupAttempts:{},targetedAreaBosses:{},
   assistDialog:()=>null,popupSnapshot(){},popupQueue(){},requireHuntScene(){},
   AreaBossModel:{inst:{GetTodayRewardTimes:()=>keys,GetAreaBossIsNotRewarded:()=>false}}});
 ctx.WildIdleModel.inst.GetCurFieldId=()=>1;
 function depart(){
   reset();follow();map(2);tick(600);assert.equal(calls.at(-1),'leave');
   team=null;sync=false;
   rows.push({kind:'areaBoss',insId:1,pointId:701,keyCount:3,status:'cooldown'});
   assert.match(step(1).event,/已确认离队/);
   now+=9;
   view={viewVo:{id:1276,name:'AreaBossResultView'},gameObject:{visible:true},open:false,
     data:{ins_id:1,mon_point:701},normalBtn:{visible:true},OnnormalBtnClick(){requests++}};
   ctx.popupRecorder.active[1276]={view,openedAt:now*1000,occurrence:'fresh',info:{}};
   now+=3;
 }
 const box=(enabled=true)=>ctx.handleAreaBossBox({areaBossBox:enabled,huntArea:10});
 depart();assert.match(step().event,/宝箱待处理/);assert.equal(step().event,'');
 box(false);keys=0;box();keys=3;view.data.mon_point=702;box();view.data.mon_point=701;
 joined();box();team=null;assert.equal(requests,0);
 box();assert.equal(requests,1);now+=4;ctx.popupRecorder.active[1276].occurrence='duplicate';box();
 assert.equal(requests,1,'one key request per confirmed return');
 ctx.popupAttempts={};ctx.popupLastAction=0;
 depart();now+=20;box();depart();tick();box(); // selection removed
 depart();ctx.popupRecorder.active[1276].openedAt-=15000;box();
 depart();ctx.partyReset();box();assert.equal(requests,1,'expired, deselected, stale and unrelated boxes are left alone');
 console.log('PASS scoped follow-return box, selected point, setting, keys, stale popup, membership and single request');
}
batch(16,8);step();team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0},agent_list:[{}]};created();step();
view={viewVo:{id:1277,name:'AreaBossRebornView'}};
assert.match(step(1).text,/复活后招募/);view=null;assert(step(9).hold);filter(false);
assert(!step(1).hold);assert.deepEqual(calls,['create','send:装备']);
console.log('PASS first recruitment after regional respawn and asynchronous text check');
batch(16,7);assert(step().hold);assert(step(3).hold);assert.deepEqual(calls,[]);
rows[7].status='ready';rows.push({...rows[0],pointId:123,kind:'areaBoss',keyCount:0},{...rows[0],pointId:124,status:'blocked'});
step();assert.deepEqual(calls,['create']);
team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0},agent_list:[{}]};created();step();step();filter(false);
assert.equal(step().hold,false);assert.deepEqual(calls,['create','send:装备']);
rows[0].status='cooldown';assert.equal(step().hold,false);
for(const b of rows.slice(0,16))b.status='cooldown';
step();step(3);assert.equal(calls.at(-1),'leave');
batch(15,7);config.join=false;assert(step().hold);assert(step(4).hold);assert.deepEqual(calls,[]);
rows[7].status='ready';step();assert.deepEqual(calls,['create']);
batch(16,1);ads.push(ad(2));step();step(3);assert.deepEqual(calls,['join:2']);
assert.equal(ctx.party.pending.home,now+140);
batch(16,7);ads.push(ad(2));step();assert(step(3).hold);assert.deepEqual(calls,[]);
batch(16,8);rows[8].status='unknown';assert(step().hold);assert.deepEqual(calls,[]);
batch(16,8);config.host=false;assert.equal(step().hold,false);rows[0].status='cooldown';assert.equal(step().hold,false);
console.log('PASS half-ready batch, odd counts, excluded bosses, full sweep, countdown, reserve, stale status');
for(const limit of [30,40,60]){
 reset();config.firstFightSeconds=limit;follow();map(2);
 const old=ctx.locationSnapshot;
 ctx.locationSnapshot=()=>({...old(),heroPos:{x:now*5,z:1}});
 assert.match(tick(limit-1).text,/等待开打/);
 assert.match(tick(1).event,/未开打/);
 tick();assert.equal(calls.filter(x=>x==='leave').length,1);
 ctx.locationSnapshot=old;
}
reset();config.firstFightSeconds=40;follow();map(2);tick(5);
rows[0].status='cooldown';tick(35);assert.equal(calls.length,2);
for(const cfgId of [7,99]){
 reset();config.firstFightSeconds=40;follow();map(2);
 ctx.targetContext=()=>({});let hp=100;
 ctx.targetRows=()=>[{eid:1,cfgId,hp}];
 tick(39);hp=80;tick(1);
 assert.equal(calls.includes('leave'),cfgId!==7);
 ctx.targetContext=()=>null;
}
console.log('PASS first-fight timeout 30/40/60, movement, boss damage, non-boss damage, cooldown at deadline');
reset();config.firstFightSeconds=30;follow();map(2);tick(2);
rows[0].status='cooldown';assert.equal(tick(27).kills,1);
assert.match(tick(29).text,/等待下一只 1秒/);assert.match(tick(1).event,/首领间隔 30 秒/);
reset();config.firstFightSeconds=30;follow();map(2);tick(1);
rows[0].status='cooldown';rows[0].cdSeconds=1;tick(15);rows[0].status='ready';tick(1);
ctx.targetContext=()=>({});let bossHealth=100;
ctx.targetRows=()=>[{eid:2,cfgId:7,hp:bossHealth}];
tick(28);bossHealth--;assert.match(tick(1).text,/战斗中/);
for(let i=0;i<4;i++){bossHealth--;tick(10);}
rows[0].status='cooldown';ctx.targetContext=()=>null;assert.equal(tick(1).kills,2);
tick(29);assert.equal(calls.length,2);tick(1);assert.equal(calls.at(-1),'leave');
console.log('PASS 30 seconds after each kill, next fight on deadline, prolonged damage, second kill restarts timer');
// One team reported 23 transitions across 16 points. Replay stale ready
// snapshots, including two different points with the same monster type.
reset();config.firstFightSeconds=20;config.nextFightSeconds=25;follow();map(2);
rows.push({...rows[0],pointId:3});step(1);
rows[0].status='cooldown';assert.equal(step(1).kills,1);
rows[0].status='ready';step(1);rows[0].status=rows[1].status='cooldown';
let duplicate=step(2);assert.equal(duplicate.kills,2);assert.match(duplicate.event,/忽略未到期重复冷却 1 个/);
rows[1].status='ready';step(12);rows[1].status='cooldown';assert.equal(step(8).kills,2);
assert.match(step(5).event,/首领间隔 25 秒/);
reset();config.firstFightSeconds=30;follow();map(2);tick(1);
rows[0].cdSeconds=10;rows[0].status='cooldown';tick(1);
rows[0].status='ready';tick(9);rows[0].status='cooldown';assert.equal(tick(2).kills,1);
rows[0].status='ready';tick(10);rows[0].status='cooldown';assert.equal(tick(1).kills,2);
console.log('PASS point-specific cooldown deduplication, no idle extension and genuine respawn');
// 23:58:40, four points in field II changed together, but only one began
// a new cycle. The other three had 3, 13 and 21 seconds left.
{
 function mixed(){
  reset();config.firstFightSeconds=20;config.nextFightSeconds=25;config.finish=true;
  follow();map(2);rows=Array.from({length:4},(_,i)=>({...rows[0],pointId:i+2}));
  step(1);
 }
 function timers(delta,seconds){
  rows.forEach((r,i)=>{r.cdSeconds=seconds[i];r.status=r.cdSeconds?'cooldown':'ready';});
  return step(delta);
 }
 mixed();
 const first=timers(10,[1199,3,13,21]);
 assert.equal(first.kills,1);assert.match(first.event,/暂不计入短冷却 3 个/);
 assert.equal(timers(2,[1197,1,11,19]).event,'');
 assert.equal(timers(2,[1195,0,0,0]).kills,1);
 assert.equal(timers(4,[1190,1199,4,12]).kills,2);
 assert.equal(timers(4,[1186,1195,1,8]).kills,2);
 assert(!calls.includes('leave'));
 assert.equal(timers(5,[1181,1190,1199,0]).kills,3);
 assert.equal(timers(8,[1173,1182,1191,1199]).kills,4);
 assert.match(timers(3,[1170,1179,1188,1196]).event,/所选首领已冷却/);
 mixed();timers(1,[1199,45,51,55]);
 assert.equal(timers(20,[1179,25,31,35]).kills,1);
 assert.match(timers(5,[1174,20,26,30]).event,/首领间隔 25 秒/);
 mixed();assert.equal(timers(1,[3,13,21,30]).kills,4);
 mixed();assert.equal(timers(1,[1199,1198,1199,1199]).kills,4);
 mixed();assert.equal(timers(1,[21,13,3,1199]).kills,1);
 // A different field or a point already cooling at join cannot suppress
 // a genuine short-cycle transition in the current field.
 const state={ready:new Map([['1-2',now]]),gains:0};
 const sample={location:{},serverTime:now};
 const cd=(insId,pointId,cdSeconds)=>({insId,pointId,status:'cooldown',cdSeconds});
 assert.equal(ctx.partyProgress(state,sample,[cd(1,2,20),cd(1,3,1199)],now),1);
 const other={ready:new Map([['1-2',now],['2-3',now]]),gains:0};
 assert.equal(ctx.partyProgress(other,sample,[cd(1,2,20),cd(2,3,1199)],now),2);
 console.log('PASS mixed field timers, direct full replacement, no early completion and no idle extension');
}
// 18:45:39 four points changed at once. Two later transitions were already
// counted, but each had fresh personal loot. The old timer left at 18:46:15.
{
 const get=ctx.UIMgr.inst.GetView,oldConfig=ctx.gameConfig,oldTable=ctx.configTable;
 vm.runInNewContext(runtime.slice(runtime.indexOf('var previousDropSlots='),runtime.indexOf('// Retry may dismiss 1183')),ctx);
 const slots=[];
 ctx.UIMgr.inst.GetView=id=>id===1279?{showList:slots}:get(id);
 ctx.configTable={item_common:1};
 ctx.gameConfig=()=>({inst:{GetKey:()=>({item_type:'equip',quality:5,shinny:1})}});
 function drop(){
  slots.push({simpleIconItem:{itemId:42},numTxt:{text:'x1'},itemNameTxt:{text:'护腿'}});
  const items=ctx.equipmentDrops();
  assert.equal(items.length,1);
  return items[0].mode;
 }
 function burst(){
  reset();config.firstFightSeconds=20;config.nextFightSeconds=25;follow();map(2);
  rows=Array.from({length:5},(_,i)=>({...rows[0],pointId:2+i}));
  step(1);rows.slice(0,4).forEach(r=>r.status='cooldown');
  assert.equal(step(17).kills,4);
 }
 burst();
 rows[1].status='ready';step(11);rows[1].status='cooldown';
 assert.match(step(1).event,/忽略未到期重复冷却/);
 now+=0.5;assert.equal(drop(),'follow');
 assert.match(step(0.5).event,/收到跟队装备/);
 rows[2].status='ready';step(9);now+=0.5;assert.equal(drop(),'follow');
 rows[2].status='cooldown';const paired=step(0.5);
 assert.equal(paired.kills,4);assert.match(paired.event,/收到跟队装备/);
 assert.match(step(13).text,/等待下一只 12秒/);
 assert.equal(ctx.equipmentDrops().length,0);assert.equal(calls.includes('leave'),false);
 assert.match(step(12).event,/首领间隔 25 秒/);
 for(const reason of ['stale','other leader','loot alone','sync loss']){
  burst();rows[0].status='ready';step(reason==='stale'?15:19);
  if(reason==='other leader')team.leader_id='L3';
  if(reason==='sync loss')sync=false;
  assert.equal(drop(),['other leader','sync loss'].includes(reason)?'other':'follow');
  team.leader_id='L2';sync=true;
  if(reason!=='loot alone')rows[0].status='cooldown';
  const result=step(reason==='stale'?5:1);
  assert.doesNotMatch(result.event,/收到跟队装备/);
  assert.match(step(5).event,/首领间隔 25 秒/);
 }
 ctx.UIMgr.inst.GetView=get;ctx.gameConfig=oldConfig;ctx.configTable=oldTable;
 console.log('PASS paired follower drops in either order renew idle only once, without extra kills or unrelated loot');
}
reset();config.firstFightSeconds=20;config.nextFightSeconds=35;follow();map(2);tick(1);
rows[0].status='cooldown';tick(14);tick(34);assert.equal(calls.length,2);
assert.match(tick(1).event,/首领间隔 35 秒/);
// The original leader hands off to someone else while we are still following.
reset();follow();map(2);tick(2);owner='L3';team.leader_id='L3';
assert.match(tick().event,/队长切换/);assert.equal(calls.at(-1),'leave');
team.leader_id='me';tick();assert.equal(calls.filter(x=>x==='leave').length,1);
team=null;sync=false;assert.match(tick().event,/已确认离队/);
rows[0].status='cooldown';tick(6);tick(4);ads.push(ad(8));tick();assert.equal(calls.at(-1),'join:8');
// Missing state must not discard ownership. Remember a switch behind a modal.
reset();follow();team.leader_id=null;team.team_setting=null;assert(tick().managed);
team.leader_id='L3';assert(tick().managed);team.team_setting={instance_type:0};view={};
assert.match(tick().text,/等待可退队/);team.leader_id='me';view=null;
assert.match(tick().event,/接任队长/);assert.equal(calls.at(-1),'leave');
reset();follow();team.leader_id='L3';team.team_id='other';tick();assert.equal(calls.length,2);
reset();request();joined();team.leader_id='L3';assert.match(tick().event,/队长切换/);
reset();rows[0].status='ready';tick();team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0}};created();tick();
team.leader_id='someone';assert.match(tick().event,/队长切换/);assert.deepEqual(calls,['create','leave']);
console.log('PASS same-team leader handoff, missing state, chained transfer, delayed exit, fresh rejoin and hosting');
reset();request();joined();team.leader_id='L3';view=new NotifySureView();tick();tick();
assert.deepEqual(calls,['join:2','dismiss','leave']);
function reconnect(resume,run=1){
 ctx.partyReset();
 return ctx.partyTick({config,run,selected:['1-2'],area:10,resume});
}
reset();follow();map(2);tick(2);rows[0].status='cooldown';const receipt=tick(1).resume;
assert.match(reconnect(receipt).event,/恢复原队伍/);assert.equal(tick().kills,1);
rows[0].status='ready';tick(1);rows[0].status='cooldown';assert.equal(tick(2).kills,1);
team.leader_id='L9';assert.match(reconnect(receipt).event,/队长切换/);assert.equal(calls.at(-1),'leave');
reset();joined();assert(reconnect(receipt,2).manual);assert(!calls.length);
reset();joined();team.team_id='different';assert(reconnect(receipt).manual);assert(!calls.length);
reset();joined();assert(reconnect(JSON.stringify({...JSON.parse(receipt),role:'other'})).manual);assert(!calls.length);
reset();joined();assert(reconnect(null).manual);assert(!calls.length);
reset();rows[0].status='ready';tick();team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0},agent_list:[{}]};created();tick();tick();filter(false);
const hostReceipt=tick().resume;assert(reconnect(hostReceipt).managed);tick(61);assert.deepEqual(calls,['create','send:装备']);
console.log('PASS hunt-scoped reconnect, same team only, counters, changed leader, no duplicate recruitment');
const originalSnapshot=ctx.snapshot;
let area=10;
ctx.snapshot=()=>({...originalSnapshot(),areaId:area});
ctx.exploreTeleports=m=>{assert.equal(m.areaId,10);return {nearest:{canTransfer:true,eventId:42}};};
ctx.exploreDispatch=m=>calls.push(m.op+':'+m.eventId);
reset();follow();area=11;sync=false;
assert.match(tick().event,/队长不在目标区域/);assert.equal(calls.at(-1),'leave');
tick(2);assert.equal(calls.length,3);team=null;sync=true;tick();assert.equal(calls.length,3);
sync=false;assert(tick().managed);view={};tick();assert.equal(calls.length,3);view=null;
tick();tick(2);assert.deepEqual(calls.slice(3),['exploreTeleport:42']);
area=10;assert.match(tick().event,/已返回目标区域/);tick(15);assert.deepEqual(calls.slice(4),['create']);
reset();area=11;tick();joined();tick();team=null;tick();assert.deepEqual(calls,[]);
reset();area=10;follow();area=11;tick();team=null;sync=false;tick();joined();tick();team=null;tick();assert.equal(calls.length,3);
console.log('PASS cross-area leave before sync, verified return, manual team protection');
area=10;
reset();request();view=new NotifySureView();tick(7);tick(1);assert.deepEqual(calls,['join:2']);
tick(1);tick(2);assert(view);tick(1);assert.equal(view,null);assert.deepEqual(calls,['join:2','dismiss']);
tick(1);ads.push(ad(9));tick(3);assert.equal(calls.at(-1),'join:9');
reset();request();view=new NotifySureView();tick(3);joined();tick();tick();assert.deepEqual(calls,['join:2','follow']);
reset();view=new NotifySureView();tick();tick(2);joined();tick(1);tick(3);assert.deepEqual(calls,[]);
reset();view=new NotifySureView();tick();tick(25);view=new NotifySureView();tick(2);tick(2);assert(!calls.length);
sync=true;tick(1);tick(3);sync=false;config.observe=true;tick();tick(3);assert(!calls.length);
reset();view=new NotifySureView();view.args.content='purchase';tick();tick(3);assert(!calls.length);
reset();view=new NotifySureView();view.OnleftBtnClick=()=>calls.push('override');tick();tick(3);assert(!calls.length);
reset();view=new NotifySureView();view.leftBtn.disabled=true;tick();tick(3);assert(!calls.length);
reset();const nativeCancel=NotifySureView.prototype.OnleftBtnClick;
NotifySureView.prototype.OnleftBtnClick=()=>calls.push('blocked');view=new NotifySureView();
tick();tick(3);tick(3);assert.match(tick(3).text,/手动关闭/);assert.deepEqual(calls,['blocked','blocked']);
NotifySureView.prototype.OnleftBtnClick=nativeCancel;
console.log('PASS orphan follow recovery, fresh ad, valid follow, interruption, modal guards and retry limit');
reset();config.threshold=0;
const roster={team_setting:{instance_type:0,need_apply:false},agent_list:[{}],leader_id:'L2'};
let partial={};tm.GetTeamInfoById=()=>partial;
ads.push(ad(2));tick();const polling=tick(3);assert(polling.polling && polling.hold && !polling.managed);
partial={team_setting:roster.team_setting};tick();assert(!calls.length);
partial={...roster,npc_list:{}};tick();assert(!calls.length);
partial=roster;tick();assert.deepEqual(calls,['join:2']);
reset();tm.GetTeamInfoById=id=>String(id)==='3'?{}:roster;
ads.push(ad(3),ad(2,1));tick();tick(3);assert.deepEqual(calls,['join:2']);
reset();joined();assert.equal(tick().polling,false);team=null;area=11;assert.equal(tick().polling,false);
area=10;view={};assert.equal(tick().polling,false);view=null;sync=true;assert.equal(tick().polling,false);
console.log('PASS incomplete recruitment cache, next valid ad, recovered roster and resumed polling guards');
tm.GetTeamInfoById=()=>null;
// Personal refresh is a forecast, never an instruction to abandon a live team.
reset();config.back=true;config.finish=true;config.firstFightSeconds=30;
follow();map(2);ctx.party.active.home=now+2;
tick(1);assert.match(tick(1).text,/等本队结束/);
tick(10);assert.equal(calls.length,2);rows[0].status='cooldown';tick();
assert.match(tick(3).event,/所选首领已冷却/);
batch(16,8);step();step(5);step(4);assert.deepEqual(calls,['create']);
step(1);assert.deepEqual(calls,['create','create']);
console.log('PASS finish current team before own batch and retry timed-out hosting');
let scene=1,holding=false;
ctx.Scene={SceneType:{Wild:1,WildSync:5,Raid:4,HardRaid:6}};
ctx.SceneMgr={inst:{GetCurSceneType:()=>scene}};
ctx.CombatProcessMgr={inst:{IsHoldingRaid:()=>holding}};
ctx.CombatMgr={inst:{GetBattleBySceneType:()=>({fighting:true,battleData:{world:{},CheckCurHeroCreated:()=>true}})}};
ctx.CombatProcess_WildMgr={inst:{ReturnToWild:()=>calls.push('home')}};
for(const state of ['holding','lineup','hard','normal']){
 batch(16,8);holding=state==='holding';scene=state==='hard'?6:state==='normal'?4:1;
 ctx.raidSession=state==='lineup'?{active:{}}:holding?{role:'me',run:1,progress:'普通突袭挂起中 2539/2540'}:null;
 assert.match(step().event,/暂停组队/);const waitingRaid=step(20);if(holding)assert.match(waitingRaid.text,/2539.2540/);assert.deepEqual(calls,[]);
 assert.throws(()=>debug('create'),/party_raid_busy/);
 holding=false;scene=1;ctx.raidSession=null;
 assert.match(step().event,/复核本人首领/);assert(!calls.length);
 step(1);assert.deepEqual(calls,['create']);
}
batch(16,8);ctx.raidSession={role:'me',run:1,reviewParty:true};
assert.match(step().event,/复核本人首领/);step(1);assert.deepEqual(calls,['create']);
ctx.raidSession=null;
reset();holding=true;ads.push(ad(2));tick();tick(4);assert(!calls.length);
holding=false;tick();tick(1);tick(3);assert(!calls.length);
ads.push(ad(9));tick();assert.deepEqual(calls,['join:9']);
reset();rows[0].status='ready';tick();team={team_id:'mine',leader_id:'me',team_setting:{instance_type:0},agent_list:[{}]};
created();tick();tick();filter(false);holding=true;tick();assert.deepEqual(calls,['create']);holding=false;
console.log('PASS no hosting, recruiting or joining during held, starting or foreground raids, fresh check on completion');
reset();follow();team.leader_id='me';const departure=tick();assert(departure.leaving);
function probe(run=1){return ctx.partyReturnProbe({run});}
scene=5;assert(!probe().waiting);team=null;sync=false;holding=true;
assert(!probe(2).waiting);ctx.PlayerModel.inst.role.id='other';assert(!probe().waiting);ctx.PlayerModel.inst.role.id='me';
assert(probe().waiting);now+=4;assert.equal(probe().elapsed,0);
view={};assert(!probe().waiting);view=null;
const savedSnapshot=ctx.snapshot;ctx.snapshot=()=>{throw Error('game_not_ready');};
for(let i=0;i<=20;i++){
 const result=probe();
 assert.equal(result.restart,i===20);assert.equal(calls.filter(c=>c==='home').length,i>=5?1:0);now++;
}
assert(holding);scene=1;assert(!probe().waiting);ctx.snapshot=savedSnapshot;
holding=false;assert.match(reconnect(departure.resume).event,/重连后已确认离队/);
assert.equal(tick(1).joins,1);assert.equal(calls.at(-1),'create');
console.log('PASS stale sync recovery without snapshot, scoped guards, one native return, bounded restart and personal recheck');

// A click can be acknowledged before a usable wild world exists. A probe
// must neither need snapshot() nor acquire a team that wasn't ours.
const savedLocation=ctx.locationSnapshot;
ctx.WildIdleModel.inst.GetCurAreaId=()=>10;
function startSync(){
 reset();scene=1;ctx.snapshot=savedSnapshot;ctx.locationSnapshot=savedLocation;
 request();joined();assert.equal(tick().awaitingSync,false);
 view=new NotifySureView();assert.equal(tick().awaitingSync,true);
 scene=5;ctx.snapshot=()=>{throw Error('game_not_ready');};
 ctx.locationSnapshot=()=>({kind:'wild',ready:false});
}
function syncProbe(delta=1,run=1){
 now+=delta;return ctx.partyTick({op:'partySyncProbe',config,run,area:10});
}
function waitSync(n){let r;for(let i=0;i<n;i++)r=syncProbe();return r;}
startSync();sync=true;syncProbe();waitSync(14);assert.equal(calls.length,2);
const timedOut=syncProbe();
assert.match(timedOut.event,/请求退队.*跟随切图超时.*15 秒.*地图未就绪/);
assert(timedOut.leaving && JSON.parse(timedOut.resume).leaving && !timedOut.awaitingSync);
waitSync(540);assert.deepEqual(calls,['join:2','follow','leave']);
team=null;sync=false;assert(probe().waiting);
startSync();config.load=5;waitSync(5);syncProbe(120);waitSync(4);assert.equal(calls.length,2);
view={viewVo:{id:1270}};assert.match(syncProbe().event,/等待可退队.*1270/);
assert.equal(syncProbe().event,'');view=null;
tm.CheckIsForbidTeamOpt=()=>true;assert.match(syncProbe().event,/暂不允许/);
tm.CheckIsForbidTeamOpt=()=>false;assert(syncProbe().leaving);
startSync();waitSync(15);ctx.locationSnapshot=savedLocation;sync=true;
assert(!syncProbe().leaving);ctx.snapshot=savedSnapshot;
const ok=tick();assert.match(ok.event,/已确认跟随/);assert(!ok.awaitingSync);
ctx.CombatTPMgr.inst.GetIsTPing=()=>true;waitSync(40);assert.equal(calls.length,2);
startSync();ctx.locationSnapshot=savedLocation;assert.match(waitSync(16).event,/传送中/);
ctx.CombatTPMgr.inst.GetIsTPing=()=>false;
startSync();for(let i=0;i<20;i++)syncProbe(1,2);
assert.equal(ctx.party.run,1);ctx.PlayerModel.inst.role.id='other';waitSync(20);ctx.PlayerModel.inst.role.id='me';
config.observe=true;waitSync(20);config.observe=false;holding=true;waitSync(20);holding=false;
ctx.assist.locked=true;waitSync(20);ctx.assist.locked=false;scene=4;waitSync(20);scene=5;
team.team_setting.instance_type=1;waitSync(20);team.team_setting.instance_type=0;
team.team_id='manual';waitSync(20);assert.equal(calls.length,2);
startSync();team.leader_id='me';assert.match(syncProbe().event,/本人接任队长/);
assert.deepEqual(calls,['join:2','follow','leave']);
reset();joined();waitSync(30);assert(!calls.length);
console.log('PASS follow world timeout without snapshot, late ready, gaps, transfers, locks, raids and manual teams');
