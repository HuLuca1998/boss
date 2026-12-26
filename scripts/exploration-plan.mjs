export const excludedTypes=new Set([25,34]);
export function remainingEvents(map,{statues=false}={}){
  return map.fields.filter(f=>f.unlocked).flatMap(f=>f.events.map(e=>({...e,fieldId:f.fieldId})))
    .filter(e=>!excludedTypes.has(e.type)&&!e.done&&([14,19].includes(e.type)?statues:e.allowed));
}
export const distance=(a,b)=>a&&b?Math.hypot(a.x-b.x,a.z-b.z):Infinity;
export function chooseEvent(map,state,options={}){
  const candidates=remainingEvents(map,options).filter(e=>e.observed&&(e.status>0||(e.type===23&&e.status===0))&&e.position&&!options.skip?.has(e.eventId));
  const hero=state.location.heroPos;
  const stones=map.fields.filter(f=>f.unlocked).flatMap(f=>f.events)
    .filter(e=>e.type===16&&e.done&&e.observed&&e.position);
  let best=null,min=Infinity;
  for(const e of candidates){
    const walk=distance(hero,e.position);
    const via=walk>150?stones.reduce((cost,t)=>Math.min(cost,75+distance(t.position,e.position)),walk):walk;
    // Bound the bonus so a distant cluster cannot displace an immediate interaction.
    const nearby=candidates.filter(n=>n!==e&&distance(n.position,e.position)<55).length;
    const score=via*(1-Math.min(4,nearby)*0.05)*(e.type===16?0.72:1);
    if(score<min){best=e;min=score;}
  }
  return best;
}

export function progressTracker(start,origin){
  let last=start,anchor=origin,hp=new Map(),combatStart=null;
  return (now,state)=>{
    const enemies=state.enemies.filter(n=>n.distance<=20);
    const moved=distance(anchor,state.location.heroPos)>=1;
    const damage=enemies.some(n=>hp.get(n.eid)>n.hp);
    hp=new Map(enemies.map(n=>[n.eid,n.hp]));
    if(moved){anchor=state.location.heroPos;combatStart=null;}
    if(moved||damage)last=now;
    if(enemies.length)combatStart??=now;
    else combatStart=null;
    return {idle:now-last,fighting:enemies.length>0,combatMs:combatStart===null?0:now-combatStart};
  };
}

// Require an exact nearby dynamic obstacle on the stalled route, never a nearby statue.
export function routeBarrier(e,hero){
  if(e.distance<=15||e.interaction.reason!=='dynamic_target_mismatch')return null;
  return e.route.candidateBarriers.find(b=>b.eventId===e.interaction.dynamicEventId&&
    [7,13].includes(b.type)&&b.status>0&&b.distanceToHero<=15&&
    distance(hero,b.position)+distance(b.position,e.position)<=e.distance+2&&
    distance(b.position,e.position)<e.distance)||null;
}
export function chooseTeleport(stones,target,hero){
  const stone=stones.teleports.find(t=>t.canTransfer&&t.pathCost!==null);
  // Transfer is worthwhile only when it saves substantial walking; native path costs rank stones.
  return stone&&distance(hero,target)>150&&distance(hero,target)-stone.distanceToTarget>70?stone:null;
}
export function summarize(map,options){
  const remaining=remainingEvents(map,options);
  return {areaId:map.areaId,progress:map.progress,remaining:remaining.map(e=>({eventId:e.eventId,fieldId:e.fieldId,type:e.typeName,observed:e.observed,status:e.status})),
    lockedFields:map.fields.filter(f=>!f.unlocked).map(f=>({fieldId:f.fieldId,name:f.name})),
    complete:remaining.length===0&&map.fields.every(f=>f.unlocked)};
}
