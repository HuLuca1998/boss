export const excludedTypes=new Set([25,34]);
export function remainingEvents(map,{statues=false}={}){
  return map.fields.filter(f=>f.unlocked).flatMap(f=>f.events.map(e=>({...e,fieldId:f.fieldId})))
    .filter(e=>!excludedTypes.has(e.type)&&!e.done&&(e.allowed||(statues&&[14,19].includes(e.type))));
}
export const distance=(a,b)=>a&&b?Math.hypot(a.x-b.x,a.z-b.z):Infinity;
export function chooseEvent(map,state,options){
  return remainingEvents(map,options).filter(e=>e.observed&&e.status>0&&e.position)
    .sort((a,b)=>distance(a.position,state.location.heroPos)-distance(b.position,state.location.heroPos))[0]||null;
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
