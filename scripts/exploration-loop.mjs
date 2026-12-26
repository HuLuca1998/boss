import {progressTracker,routeBarrier,chooseEvent,chooseTeleport,distance} from './exploration-plan.mjs';
export function ready(s){if(s.locked||!s.location.ready||s.location.kind!=='wild'||s.combat.heroDead)throw Error('Scene/account/death changed; inspect before resuming');}

export async function explore({areaId,options,until,report,call,sleep,time=Date.now}){
  const {completed}=report;
  let map,state;
  const deferred=new Map(), attemptedBarriers=new Set();
  report.attempts=[];
  let retry=false;
  while(time()<until){
   [map,state]=await Promise.all([call('game_map',{areaId}),call('game_state')]);
   ready(state);
   const target=chooseEvent(map,state,{...options,skip:deferred});
   if(!target){
    if(!retry&&deferred.size&&completed.length){retry=true;deferred.clear();continue;}
    break;
   }
   const id=target.eventId,start=time();
   const preflight=await call('game_event',{eventId:id});
   if(preflight.interaction.modal||state.navigation.wholeActive)throw Error('UI or route already active');
   if(preflight.done){deferred.set(id,'already_done');continue;}
   const attempt={eventId:id,travelMs:0,combatMs:0,interactionMs:0,waitingMs:0};
   report.attempts.push(attempt);
   const finish=reason=>{
    attempt.reason=reason;
    attempt.elapsedMs=time()-start;
    console.log('RESULT',JSON.stringify(attempt));
    if(reason==='done')completed.push({eventId:id,at:new Date().toISOString()});
    else deferred.set(id,reason);
   };
   if(distance(state.location.heroPos,target.position)>150){
    const stones=await call('game_teleports',{areaId,eventId:id});
    const stone=chooseTeleport(stones,target.position,state.location.heroPos);
    if(stone){
     attempt.teleport=stone.eventId;
     await call('game_teleport',{eventId:stone.eventId});
     let landed=false;
     for(let i=0;i<40&&time()<until;i++){
      await sleep(300);
      state=await call('game_state');
      if(state.locked||state.combat.heroDead)throw Error('Protection/death while transferring');
      if(state.location.ready&&state.location.kind==='wild'&&distance(state.location.heroPos,stone.position)<12){landed=true;break;}
     }
     if(!landed)throw Error('Teleport landing unconfirmed; no retry');
    }
   }
   console.log('TARGET',id,target.typeName);
   const move=()=>call('game_move',{x:target.position.x,z:target.position.z});
   const follow=()=>target.type!==23&&target.allowed?call('game_follow',{eventId:id}):move();
   try{await follow();}
   catch(err){
    if(!/event_not_visible|position_unreachable|event_already_done/.test(err.message))throw err;
    finish((await call('game_event',{eventId:id})).done?'done':err.message);
    continue;
   }
   let tick=time(),tracker=progressTracker(tick,state.location.heroPos);
   attempt.setupMs=tick-start;
   let objectId=null,gauge=-1;
   let clicked=0,fallback=false,barrier=null,delay=150;
   while(time()<until){
    await sleep(delay);
    const [s,e]=await Promise.all([call('game_state'),call('game_event',{eventId:barrier?.eventId??id})]);
    ready(s);
    const now=time(),p=tracker(now,s);
    const phase=p.fighting?'combatMs':clicked?'interactionMs':p.idle>=1000?'waitingMs':'travelMs';
    attempt[phase]+=now-tick;tick=now;
    if(e.done&&target.type===23&&!barrier&&p.fighting&&p.idle<6000){
     if(p.combatMs>=45000)throw Error('Combat still active after completion; inspect before resuming');
     continue;
    }
    if(e.done){
     if(!barrier){finish('done');break;}
     barrier=null;clicked=0;fallback=false;
     await follow();tracker=progressTracker(now,s.location.heroPos);continue;
    }
    if(e.interaction.modal||s.navigation.wholeActive||
       (s.navigation.singleActive&&s.navigation.eventId&&s.navigation.eventId!==id))
      throw Error('UI or navigation changed; inspect before resuming');
    if(!barrier&&target.type===23&&!clicked){
     const poll=e.pollution;
     if(!poll)throw Error('Missing pollution gauge; verify runtime version');
     if(gauge!==poll.cleared){
      gauge=poll.cleared;
      attempt.pollution={cleared:gauge,total:poll.total};
      tracker=progressTracker(now,s.location.heroPos);
      console.log('POLLUTION',id,gauge,poll.total);
     }
     // Approach only the live objects from this pollution point. Native auto
     // combat clears them. A missing entity is never proof of completion.
     if(!p.fighting&&!poll.ready){
      const obj=poll.objects.find(o=>o.id===objectId)??poll.objects[0];
      if(obj&&obj.id!==objectId){
       objectId=obj.id;
       if(obj.distance>2){
        try{await call('game_move',obj.position);}
        catch(err){
         if(!err.message.includes('position_unreachable'))throw err;
         finish('object_unreachable');break;
        }
       }
       tracker=progressTracker(now,s.location.heroPos);
       continue;
      }
     }
     if(poll.ready&&objectId){
      objectId=null;
      if(e.distance>10)await move();
      tracker=progressTracker(now,s.location.heroPos);
      continue;
     }
    }
    if(!clicked&&e.interaction.canInteract&&(target.type!==23||barrier||e.pollution.ready)){
     await call('game_interact',{eventId:e.eventId});
     clicked=now;delay=180;continue;
    }
    delay=e.distance<=18?200:p.fighting?450:330;
    if(clicked){
     if(now-clicked>15000&&p.idle>6000)throw Error('Interaction pending; verify before continuing');
     continue;
    }
    if(p.idle>=3000&&!p.fighting&&!barrier){
     const b=routeBarrier(e,s.location.heroPos);
     if(b&&!attemptedBarriers.has(b.eventId)){
      const live=await call('game_event',{eventId:b.eventId});
      if(live.fieldId===e.fieldId&&live.type===b.type&&live.interaction.canInteract){
       attemptedBarriers.add(b.eventId);barrier=b;attempt.barrier=b.eventId;
       await call('game_interact',{eventId:b.eventId});clicked=time();continue;
      }
     }
     if(!objectId&&!fallback&&!s.navigation.singleActive&&e.distance>15&&e.route.targetWalkable){
      await move();fallback=true;tracker=progressTracker(now,s.location.heroPos);continue;
     }
    }
    if(p.idle>=(p.fighting?15000:6500)||p.combatMs>=45000){
     attempt.dynamicEventId=e.interaction.dynamicEventId;
     attempt.prerequisite=e.conditions?.description;
     finish(p.fighting?'combat_stalled':e.interaction.reason||'no_progress');break;
    }
   }
   if(!attempt.reason){finish('batch_deadline');break;}
  }
}
