const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('BossAssistant/Resources/Runtime.js','utf8');
let now=10000,id=1,enter,active=false,tick,angle,lock=false;
const act={IsActivityInOpenState:()=>true,GetInstanceIdList:()=>[1,2,3,4],GetActivityId:()=>88,
 GetInstanceCfg:i=>({map_id:i,entry_condition:i===4}),GetInstanceName:String,
 GetInstanceRuntimeInfo:()=>null,HasReceivedOpenInstanceList:()=>true,IsInstanceOpen:i=>i!==3,
 IsFunClose:()=>false,IsActivityHeralding:()=>false,RequestEnterInstance:i=>enter=i,
 GetNormalRewardRemainCount:()=>30,GetSpecialRewardRemainCount:()=>10};
const world={},r={IsInControl:()=>active,SetInControl:(_,v)=>active=v,GetAngle:()=>angle,UpdateDirVec:(_,v)=>angle=v,ResetDirVec:()=>{}};
const ctx={Date:{now:()=>now},setTimeout:f=>tick=f,Scene:{SceneType:{HeroHunting:16}},SceneMgr:{inst:{GetCurInstanceId:()=>id}},
 CombatMgr:{inst:{GetBattleBySceneType:()=>({battleData:{GetHeroHuntingSpecialAliveCount:()=>1,GetHeroHuntingNormalAliveCount:()=>7}})}},
 ActivityModel:{inst:{GetOpenedActivitiesByType:()=>[act]}},ConditionTool:{CheckEventInCondition:()=>false},
 locationSnapshot:()=>({ready:true,kind:'dungeon',sceneType:16,heroPos:{x:0,z:0}}),targetContext:()=>({world,controller:{rightDir:{x:1,z:0},forwardDir:{x:0,z:1}}}),
 targetRows:()=>[],exploreState:()=>({}),RockerMgr:{inst:r},keyboardTopView:()=>({}),typingText:()=>false,
 assist:{get locked(){return lock}},targeting:{},teamFollowing:()=>false,keyboard:{pressed:{}},stopped:false};
vm.runInNewContext(source.slice(source.indexOf('  var activityWorld='),source.indexOf('  function exploreState()')),ctx);
const call=(op,m={})=>ctx.activityDispatch({op:'activity'+op,...m});
const {scope,areas,remaining}=call('State');
assert.equal(remaining.normal,30);assert.equal(areas[0].counts.special,1);assert.equal(areas[1].counts,null);
for(const instanceId of [1,3,4,5])assert.throws(()=>call('Enter',{scope,instanceId}),/unavailable/);
assert.equal(enter,undefined);
const step={scope,x:5,z:0,ms:500};
call('Step',step);assert.equal(active,true);assert.throws(()=>call('Enter',{scope,instanceId:2}),/busy/);
now+=500;tick();assert.equal(active,false);
call('Step',step);lock=true;tick();assert.equal(active,false);assert.throws(()=>call('Step',step),/busy/);lock=false;
call('Enter',{scope,instanceId:2});assert.equal(enter,2);
id=2;now+=4000;assert.throws(()=>call('Step',step),/stale/);
console.log('PASS activity counts, closed areas, cooldown, motion release, account lock and stale scope');
