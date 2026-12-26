const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
for (const configBinding of ['ConfigMgr','ConfigMgr2']) {
let socket,followed,moved,clicked=0,now=1000;
const configs=[{id:1,type:1,ins_id:10,is_count:1},{id:2,type:2,ins_id:10,is_count:1},{id:3,type:3,ins_id:10,is_count:1},{id:4,type:4,ins_id:20,is_count:1},{id:5,type:4,ins_id:10,is_count:1}];
class KButton{event(type){if(type==='down')this.held=true;if(type==='up'&&this.held){clicked++;this.held=false;}}}
const labels={1:'采集物',2:'聚魂匣',3:'方尖碑',4:'地图宝箱'};
class Scene3D{constructor(){this.visible=true;this._children=Array.from({length:2000},()=>({visible:true,_children:[]}));}}
const stage={width:600,height:800,visible:true,name:'stage',_children:[]};
const button={parent:stage,visible:true,mouseEnabled:true,name:'collect',text:'采集',_children:[],event(){clicked++}};stage._children.push(new Scene3D(),button);
const wild={GetCurAreaId:()=>7,GetFieldIdsInArea:()=>[1,2],CheckAreaIsUnlock:()=>true,GetFieldIdByInsId:id=>id/10,GetInsIdByFieldId:id=>id*10,GetMapIdByFieldId:id=>id,GetFieldNameByFieldId:id=>'field'+id,CheckFieldIsUnlock:id=>id===1,GetCurFieldId:()=>1,GetFieldCfg:()=>({}),GetAreaNameByAreaId:()=>'',GetCurWildInsId:()=>10};
const model={GetEventTypeName:t=>labels[t],GetOutEventCfgListByInsId:ins=>configs.filter(c=>c.ins_id===ins),GetSimpleEventInfo:(ins,id)=>id===1?{status:3}:null,GetOutEventInfoByEventId:()=>null,GetOutEventPosByEventId:()=>({x:1,y:0,z:2}),CheckOutEventIsCanShowInMap:()=>true,GetCurNormalProgress:()=>50,GetAreaOutEventProgress:()=>({1:[1,2]}),StopWholeMapOutEventFollow(){},StopHideMapOutEventFollow(){},GetFollowParams:()=>null};
const ctx={KButton,WebSocket:class{constructor(){socket=this;this.readyState=1;}send(v){this.last=JSON.parse(v)}},setTimeout(fn,ms){if(ms===1000)fn()},Date:{now:()=>now},
 WildIdleModel:{inst:wild},OutEventModel:{inst:model},types:{outevent_status:{got:3}},L:x=>x,
 ConfigMgr:{inst:{GetCfg:()=>({ForEach:fn=>fn({area:7,area_name_show:'测试区'})}),GetKey:(table,id)=>configs.find(c=>c.id===id)}},configTable:{field:1,outevent:2},
 UIMgr:{inst:{_openViews:new Map([[42,{viewVo:{id:42,name:"testPanel"},gameObject:button}]]),GetOpenViewOrder:()=>1,GetView:id=>id===42?{gameObject:button}:null}},
 Laya:{stage,Scene3D,Point:class{},Event:class{static CLICK='click';static MOUSE_DOWN='down';static MOUSE_UP='up';setTo(){}},Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z})}}},
 MapPathMgr:{inst:{CheckIsMapReachable:(x,z)=>x<100}},
 EventFollowMgr:{inst:{ShowEventFollowByOutEventId:id=>followed=id,ShowEventFollowByParams:p=>moved=p.pos}},
};
let source=fs.readFileSync('BossAssistant/Resources/Runtime.js','utf8');
// Keep the actual dispatch functions; isolate existing scene policy for this unit test.
ctx.testLocation={kind:'wild',ready:true,heroPos:{x:1,y:0,z:2}};
source=source.replace('  function dispatch(m) {','  locationSnapshot=function(){return testLocation};requireHuntScene=function(){};\n  function dispatch(m) {');
if(configBinding==='ConfigMgr2'){ctx.ConfigMgr2=ctx.ConfigMgr;delete ctx.ConfigMgr;}
vm.runInNewContext(source,ctx);
function call(op,fields={}){socket.onmessage({data:JSON.stringify({op,id:1,...fields})});return socket.last;}
let r=call('exploreMap');assert(!r.error,r.error);assert.equal(r.result.fields.length,2);assert.equal(r.result.fields[0].progress,null);assert.equal(r.result.fields[0].events[0].done,true);assert.equal(r.result.fields[0].events[1].observed,false);assert.equal(r.result.fields[0].events[1].done,false);assert.equal(r.result.fields[0].events[1].allowed,false);
assert.match(call('exploreFollow',{eventId:2}).error,/not_authorized/);assert.match(call('exploreFollow',{eventId:3}).error,/not_authorized/);assert.match(call('exploreFollow',{eventId:1}).error,/already_done/);assert.match(call('exploreFollow',{eventId:4}).error,/field_locked/);assert.equal(followed,undefined);
assert.equal(call('exploreFollow',{eventId:5}).result.completed,false);assert.equal(followed,5);
assert.equal(call('exploreMove',{x:2,z:3}).result.requested,true);assert.equal(moved.x,2);assert.match(call('exploreMove',{x:101,z:3}).error,/unreachable/);
r=call('exploreUI');assert(!r.error,r.error);let revision=r.result.revision;
assert.equal(r.result.nodes.length,2);assert.equal(r.result.truncated,false);assert.equal(r.result.views[0].id,42);
assert.equal(call('exploreClick',{revision,nodeId:'2'}).result.requested,true);assert.equal(clicked,1);assert.match(call('exploreClick',{revision,nodeId:'2'}).error,/stale/);
r=call('exploreUI');revision=r.result.revision;button.visible=false;assert.match(call('exploreClick',{revision,nodeId:'2'}).error,/not_visible/);button.visible=true;
r=call('exploreUI');now+=11000;assert.match(call('exploreClick',{revision:r.result.revision,nodeId:'2'}).error,/stale/);
assert.match(call('exploreMove',{x:'bad',z:1}).error,/invalid_position/);
Object.setPrototypeOf(button,KButton.prototype);delete button.event;now+=1;r=call('exploreUI');assert.equal(call('exploreClick',{revision:r.result.revision,nodeId:'2'}).result.requested,true);assert.equal(clicked,2);button.isClickCoolDown=true;r=call('exploreUI');assert.match(call('exploreClick',{revision:r.result.revision,nodeId:'2'}).error,/cooldown/);
r=call('exploreUI',{viewId:42});assert.equal(r.result.nodes.length,1);assert.equal(r.result.viewId,42);assert.match(call('exploreUI',{viewId:99}).error,/view_not_visible/);
// Exact target binding and native teleport checks, independent of UI coordinates.
Object.assign(labels,{16:'传送石',17:'采集物',14:'神像',34:'方尖碑',25:'聚魂匣',7:'障碍物'});
configs.push({id:100,type:16,ins_id:10},{id:101,type:16,ins_id:10},{id:102,type:16,ins_id:20},
 {id:110,type:17,ins_id:10},{id:111,type:14,ins_id:10},{id:112,type:34,ins_id:10},{id:113,type:25,ins_id:10},{id:114,type:7,ins_id:10});
let status=new Map([[100,3],[101,1],[102,3],[110,1],[111,1],[112,1],[113,1],[114,1]]),dynamicId=110,interactions=0,teleported=null,nearEnemy=false,busy=false,dead=false,forbidden=false,mismatch=false;
wild.GetAreaIdByFieldId=()=>7;
model.GetSimpleEventInfo=(ins,id)=>status.has(id)?{status:status.get(id)}:null;
model.GetOutEventInfoByEventId=id=>status.has(id)?{status:status.get(id)}:null;
model.GetCurDynShowOutEventUID=()=>999;
model.CheckIsCanTransfer=id=>id===100||id===102;
const hud={CheckRangeHasMonster:()=>nearEnemy,TriggerFunc(){interactions++;return true;}};
ctx.OutEventEntityMgr={inst:{GetOutEventEntity:()=>({outEventCfg:configs.find(c=>c.id===dynamicId),GetHud:()=>hud})}};
ctx.WildModel={inst:{CheckWildSyncMemberOperateForbid:()=>forbidden}};
ctx.OutEventGeneralModel={inst:{CheckIsAnyOutEventInteract:()=>busy}};
ctx.CombatMgr={inst:{GetHightestPriorityBattle:()=>({battleData:{CheckCurHeroIsDead:()=>dead}})}};
ctx.MapModel={inst:{CheckIsCanTransfer:()=>!forbidden,TransferToPos:p=>teleported=p.pos}};
ctx.MapTool={CalcNoSqrtPathDistance:(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2,GetCommonTpPos:p=>mismatch?{x:p.x+30,z:p.z}:p};
ctx.OutEventSingleRouteModel={inst:{IsInSingleOutEventRouting:()=>false,singleOutEventRoutingEventId:null}};
assert.equal(call('exploreEvent',{eventId:110}).result.interaction.canInteract,true);
assert.equal(call('exploreInteract',{eventId:110}).result.requested,true);assert.equal(interactions,1);
dynamicId=111;assert.match(call('exploreInteract',{eventId:110}).error,/target_mismatch/);assert.equal(interactions,1);
assert.equal(call('exploreInteract',{eventId:111}).result.requested,true);assert.equal(interactions,2);
dynamicId=112;assert.match(call('exploreInteract',{eventId:112}).error,/not_authorized/);
dynamicId=113;assert.match(call('exploreInteract',{eventId:113}).error,/not_authorized/);assert.equal(interactions,2);
dynamicId=114;assert.equal(call('exploreInteract',{eventId:114}).result.requested,true);
nearEnemy=true;assert.match(call('exploreInteract',{eventId:114}).error,/nearby_enemies/);nearEnemy=false;
busy=true;assert.match(call('exploreInteract',{eventId:114}).error,/interaction_in_progress/);busy=false;
dead=true;assert.match(call('exploreInteract',{eventId:114}).error,/hero_dead/);dead=false;
status.set(114,0);ctx.types.outevent_status.unable=0;assert.match(call('exploreInteract',{eventId:114}).error,/prerequisite_unmet/);status.set(114,1);
ctx.testLocation.heroPos.x=100;assert.match(call('exploreInteract',{eventId:114}).error,/out_of_range/);ctx.testLocation.heroPos.x=1;
ctx.UIMgr.inst.GetOpenViewOrder=()=>90000;assert.match(call('exploreInteract',{eventId:114}).error,/modal_open/);assert.match(call('exploreTeleport',{eventId:100}).error,/modal_open/);ctx.UIMgr.inst.GetOpenViewOrder=()=>1;
assert.match(call('exploreTeleport',{eventId:112}).error,/stone_required/);assert.match(call('exploreTeleport',{eventId:101}).error,/not_activated/);assert.match(call('exploreTeleport',{eventId:102}).error,/field_locked/);assert.equal(teleported,null);
forbidden=true;assert.match(call('exploreTeleport',{eventId:100}).error,/forbidden/);forbidden=false;
mismatch=true;assert.match(call('exploreTeleport',{eventId:100}).error,/target_mismatch/);assert.equal(teleported,null);mismatch=false;
assert.equal(call('exploreTeleport',{eventId:100}).result.completed,false);assert.equal(teleported.x,1);assert.equal(teleported.z,2);
let stones=call('exploreTeleports',{areaId:7,eventId:110}).result;assert.equal(stones.teleports.length,1);assert.equal(stones.nearest.eventId,100);
assert.match(call('exploreTeleports',{areaId:8,eventId:110}).error,/target_area_mismatch/);
configs.push({id:120,type:23,ins_id:10});labels[23]='污染区';status.set(120,1);dynamicId=120;
model.GetTotalSceneObjNum=()=>5;model.GetRotEventSceneObjProgress=()=>4;
assert.match(call('exploreInteract',{eventId:120}).error,/pollution_objects_pending/);
model.GetRotEventSceneObjProgress=()=>5;
assert.equal(call('exploreEvent',{eventId:120}).result.pollution.ready,true);
assert.equal(call('exploreInteract',{eventId:120}).result.requested,true);
dynamicId=114;
ctx.testLocation.kind='dungeon';let outside=call('exploreEvent',{eventId:114}).result;assert.equal(outside.distance,null);assert.equal(outside.route.targetWalkable,null);assert.equal(outside.interaction.reason,'scene_not_ready');assert.equal(outside.location.kind,'dungeon');assert.match(call('exploreTeleports',{areaId:7}).error,/scene_not_ready/);assert.equal(call('exploreTeleports',{areaId:7,eventId:110}).result.nearest.eventId,100);ctx.testLocation.kind='wild';
assert.match(call('exploreEvent',{eventId:99999}).error,/unknown_event/);assert.match(call('exploreEvent',{eventId:-1}).error,/invalid_event_id/);
console.log('PASS exact dynamic identity, statues/barriers, excluded targets, blockers, free native teleport, locked/unactivated/mismatched stones and ranked data');
console.log('PASS exploration map status, excluded events, locked fields, stale/hidden UI, movement validation');

console.log('PASS native config binding:',configBinding);
}
