import assert from 'node:assert/strict';
import {chooseEvent,chooseTeleport,summarize} from '../../scripts/exploration-plan.mjs';
const event=(eventId,type,extra={})=>({eventId,type,allowed:[1,17].includes(type),observed:true,status:1,done:false,position:{x:eventId,z:0},...extra});
const map={areaId:9,fields:[{fieldId:1,unlocked:true,events:[event(1,25),event(2,34),event(3,14),event(4,17),event(5,1,{done:true})]},{fieldId:2,unlocked:false,events:[event(6,17)]}]};
const state={location:{heroPos:{x:0,z:0}}};
assert.equal(chooseEvent(map,state,{}).eventId,4);assert.equal(chooseEvent(map,state,{statues:true}).eventId,3);
assert.equal(summarize(map,{statues:true}).complete,false);assert.deepEqual(summarize(map,{}).remaining.map(e=>e.eventId),[4]);
const stones={teleports:[{eventId:1,canTransfer:false,pathCost:1,distanceToTarget:1},{eventId:2,canTransfer:true,pathCost:2,distanceToTarget:50},{eventId:3,canTransfer:true,pathCost:3,distanceToTarget:10}]};
assert.equal(chooseTeleport(stones,{x:500,z:0},{x:0,z:0}).eventId,2);assert.equal(chooseTeleport(stones,{x:30,z:0},{x:0,z:0}),null);
map.fields[0].events.forEach(e=>{if(e.type!==25&&e.type!==34)e.done=true;});assert.equal(summarize(map,{statues:true}).complete,false);
map.fields[1].unlocked=true;map.fields[1].events[0].done=true;assert.equal(summarize(map,{statues:true}).complete,true);
console.log('PASS planner exclusions, explicit statue scope, locked regions, native-cost ranking and transfer savings');

import {progressTracker,routeBarrier} from '../../scripts/exploration-plan.mjs';
import {explore} from '../../scripts/exploration-loop.mjs';
const stone=event(12,16,{allowed:true});
const field={fieldId:1,unlocked:true,events:[event(10,1),stone]};
const area={fields:[field]};
assert.equal(chooseEvent(area,state).eventId,12);
assert.equal(chooseEvent(area,state,{skip:new Set([12])}).eventId,10);
const track=progressTracker(0,state.location.heroPos);
const fight=hp=>({...state,enemies:[{eid:1,distance:3,hp}]});
track(1,fight(30));
assert.equal(track(4000,fight(10)).idle,0);
assert.equal(track(5000,fight(10)).idle,1000);
const obstacle={eventId:44,type:7,status:1,distanceToHero:5,position:{x:5,z:0}};
const blocked={distance:25,position:{x:25,z:0},interaction:{reason:'dynamic_target_mismatch',dynamicEventId:44},route:{candidateBarriers:[obstacle]}};
assert.equal(routeBarrier(blocked,state.location.heroPos),obstacle);
assert.equal(routeBarrier(blocked,{x:0,z:25}),null);
assert.equal(routeBarrier({...blocked,interaction:{...blocked.interaction,dynamicEventId:9}},state.location.heroPos),null);

// Simulate a failed route, immediate collection elsewhere and one successful revisit.
let clock=1;
const report={completed:[]},visits=[];
const live={...state,location:{...state.location,ready:true,kind:'wild'},navigation:{},combat:{},enemies:[]};
async function call(name,{eventId}={}){
  if(name==='game_map')return area;
  if(name==='game_state')return live;
  const item=field.events.find(e=>e.eventId===eventId);
  if(name==='game_follow')return visits.push(eventId);
  if(name==='game_interact'){item.done=true;return;}
  assert.equal(name,'game_event');
  return {...item,distance:10,route:{},interaction:{canInteract:visits.length>1,reason:'prerequisite_unmet'}};
}
const config={call,areaId:9,options:{},until:30000,report,time:()=>clock,sleep:async ms=>{clock+=ms;}};
await explore(config);
assert.deepEqual(visits,[12,10,12]);
assert.equal(report.completed.length,2);
assert.equal(report.attempts[0].reason,'prerequisite_unmet');
assert.ok(report.attempts[1].elapsedMs<500);
stone.done=false;
await assert.rejects(explore({...config,call:(n,v)=>n==='game_event'?{interaction:{modal:{}}}:call(n,v)}),/UI/);
assert.equal(visits.length,3);
console.log('PASS simulated deferral, retry, timing, combat, barrier identity and modal handoff');

// An initially locked pollution point must be visited before activation.
for(const total of [4,5]){
 const zone=event(23,23,{status:0,allowed:true});
 const actions=[];
 let cleared=0,boss=0;
 const result={completed:[]};
 await explore({...config,report:result,until:clock+30000,call:async(name,args)=>{
  if(name==='game_state'){
   if(!zone.done&&boss>0&&++boss===4)zone.done=true;
   return {...live,enemies:boss&&!zone.done?[{eid:88,hp:100-boss,distance:4}]:[]};
  }
  if(name==='game_map')return {fields:[{...field,events:[zone]}]};
  if(name==='game_move'){
   actions.push(args.x);
   if(args.x!==23)cleared++;
   return;
  }
  if(name==='game_event')return {...zone,distance:12,interaction:{canInteract:true},
    pollution:{total,cleared,ready:cleared===total,objects:[{id:String(cleared),distance:6,position:{x:cleared,z:1}}]}};
  assert.equal(name,'game_interact');
  assert.equal(cleared,total);
  actions.push('boss');boss=1;
 }});
 assert.deepEqual(actions,[23,...Array.from({length:total},(_,n)=>n),23,'boss']);
 assert.equal(boss,4);
 assert.equal(result.completed.length,1);
}
console.log('PASS four/five objects before activation, followed by verified boss completion');
