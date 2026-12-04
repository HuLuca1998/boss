const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const item = (id, value=id) => ({item_id:id,item_count:1,magic_stone_potential:[{id:100,value}]});
const vo = item => ({item,itemId:item.item_id,itemCount:1,GetItemType:()=> 'moshi'});
class BagVo {
  constructor(){this.bagType='magic_stone';this.cellMap=new Map();}
  RefreshAll(cells){this.cellMap=new Map(cells.map(([i,x])=>[i,vo(x)]));}
}
const bag=new BagVo(), player={role:{id:'test-role'},curCharIdx:1};
const slot=(slotId,stoneItem)=>({slotId,stoneId:stoneItem?.item_id??null,stoneItem});
const real={schemeId:6,magicStoneInfo:{suitId:4,stoneSlotList:[1,2,3,4,5].map((id,i)=>slot(i,item(id)))}};
const table={curSchemeId:6,curSchemeOcc:6,schemeList:[real]};
const events=new Map(), timers=new Map(), replies=new Map();
let socket, seq=0, timerSeq=0, save, read, saveCount=0, deny=false, preset=false, draft=false, alias=false;
const EventMgr={
  AddEvent(name,target,fn){if(!events.has(name))events.set(name,new Map());events.get(name).set(target,fn);},
  RemoveEvent(name,target){events.get(name)?.delete(target);},
};
function emit(name,...args){for(const f of [...(events.get(name)?.values()??[])])f(...args);}
function advance(ms){for(const [key,t] of [...timers])if(t.ms===ms){timers.delete(key);t.f();}}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const spec={
  tempPreViewMagicStoneInfo:new Map(), _editingMagicStonePlanNo:0, IsPreset:()=>preset,
  IsRealRoleMagicStoneLoaded:()=>true, IsMagicStonePlanOwnerCurrent:()=>true, GetUsedMagicStonePlanNo:()=>1,
  IsValidMagicStonePlanNo:no=>no===1, GetRoleSystemInfo:()=>table, GetCurrentRoleMagicStoneSlots:()=>real.magicStoneInfo.stoneSlotList,
  GetMagicStonePlans:()=>[{no:1,stones:real.magicStoneInfo.stoneSlotList.map(s=>({key:s.slotId,value:s.stoneItem}))}],
  GetEditingMagicStonePlanInfo:()=>draft?{}:null, GetMagicStoneNameType:id=>id===7?1:id,
  GetBagItemCurrentInlayIndex:()=>alias?0:null, BuildMagicStonePickFromCellIndex:(key,cell_index)=>({key,type:1,cell_index}),
  GetMagicStoneAffixDisplayAttrIds:()=>[1139,1140,1141],
  SaveUsedMagicStonePlan(change,close){
    assert.equal(close,false);saveCount++;
    if(deny)return false;
    const picks=new Map(real.magicStoneInfo.stoneSlotList.map(s=>[s.slotId,{key:s.slotId,type:2,idx:s.slotId}]));
    change(picks);save=Object.fromEntries(picks);return true;
  },
};
const env={Map, BagVo, EventMgr, PlayerModel:{inst:player}, PlayerEvent:{Update_Role_Attrs:'attributes'},
  VocationSpecializationModel:{inst:spec}, VocationSpecializationEvent:{UpdateMagicStonePlanInfo:'plan'},
  PlayerControl:{inst:{role_query_sys_attrs_c2s(ids,tag){read={ids,tag};}}},
  BagModel:{inst:{GetBagVoByBagType:()=>bag,GetBagItemInfoList:()=>Array.from(bag.cellMap,([cellIndex,itemVo])=>({cellIndex,itemVo}))}},
  types:{misc:{yes:1},magic_stone_plan:{pick_type:{bag:1,inlay:2}}},
  L:x=>x, AttrModel:{inst:{GetAttrName:id=>({1139:'迅击',1140:'强袭',1141:'驭伤'})[id],GetFormatAttrValue:(_id,v)=>Math.round(v*10)/10}},
  ItemHelper:{GetItemName:id=>`stone ${id}`},
  configTable:{specialization_magicstone:'stone',item_common:'item',magic_stone_potential_affix_pool:'affix',attri_config:'attr'},
  ConfigMgr2:{inst:{GetKey:(t,id)=>t==='stone'?{id,shape:1,specialization_id:id===8?[2]:[6]}:t==='item'?{id,quality:5}:null}},
  NetNodeMgr:{inst:{msgSendTimeDict:new Map()}},
  testLocation:{ready:true,kind:'wild'},
  setTimeout(f,ms){if(ms===1000){f();return 0;}const key=++timerSeq;timers.set(key,{f,ms});return key;}, clearTimeout:key=>timers.delete(key),
  WebSocket:class{constructor(){socket=this;this.readyState=1;}send(value){const msg=JSON.parse(value);replies.set(msg.id,msg);}},
};
const source=fs.readFileSync('BossAssistant/Resources/Runtime.js','utf8').replace('  function dispatch(m) {',
  '  locationSnapshot=function(){return testLocation};\n  function dispatch(m) {');
vm.runInNewContext(source,env);
function call(op, fields={}) { const id=++seq;socket.onmessage({data:JSON.stringify({id,op,...fields})});return id; }
function inventory(){return replies.get(call('readMagicStones')).result;}
function change(revision,changes){return call('setMagicStoneLoadout',{revision,changes});}
function want(slotId,from,index){return {slotId,from,index};}
function error(id,value){assert.equal(replies.get(id)?.error,value);}
function confirm(picks){
  const prior=real.magicStoneInfo.stoneSlotList;
  real.magicStoneInfo.stoneSlotList=Array.from({length:5},(_,i)=>{
    const p=picks[i]; return slot(i,p?.type===1?bag.cellMap.get(p.cell_index).item:prior[p?.idx]?.stoneItem??null);
  });
  emit('plan');
}

(async()=>{
  assert.equal(inventory().revision,null);
  bag.RefreshAll([[0,item(6)],[4,item(7)],[8,item(8)],[9,item(9)]]);
  let {revision}=inventory();assert.ok(revision);
  error(change(revision,[want(1,'bag',4)]),'duplicate_magic_stone');
  error(change(revision,[want(0,'bag',8)]),'magic_stone_wrong_specialization');
  error(change(revision,[want(0,'equipped',1)]),'duplicate_magic_stone');
  error(change(revision,[want(0,'bag',0),want(0,'bag',9)]),'invalid_magic_stone_change');
  draft=true;error(change(revision,[want(0,'bag',0)]),'magic_stone_preview_open');draft=false;
  preset=true;error(change(revision,[want(0,'bag',0)]),'magic_stone_preset_open');preset=false;
  env.testLocation.kind='dungeon';error(change(revision,[want(0,'bag',0)]),'magic_stone_scene_not_ready');env.testLocation.kind='wild';
  alias=true;error(change(revision,[want(0,'bag',0)]),'select_current_stone_by_equipped_slot');alias=false;
  bag.cellMap.set(0,vo(item(6,999)));error(change(revision,[want(0,'bag',0)]),'stale_magic_stone_cell');
  player.role.id='different-role';error(change(revision,[want(0,'bag',0)]),'stale_magic_stone_inventory');player.role.id='test-role';
  revision=inventory().revision;
  assert.deepEqual(replies.get(change(revision,[want(0,'equipped',0)])).result,
    {confirmed:true,changed:false,schemeId:6,plan:1,suitId:4});
  assert.equal(saveCount,0);

  let id=change(revision,[want(0,'bag',0)]);
  assert.equal(saveCount,1);assert.equal(replies.has(id),false);
  assert.deepEqual(JSON.parse(JSON.stringify(save[0])),{key:0,type:1,cell_index:0});
  assert.deepEqual(JSON.parse(JSON.stringify(save[1])),{key:1,type:2,idx:1});
  error(change(revision,[want(1,'bag',9)]),'magic_stone_busy');
  emit('plan');await settle();assert.equal(replies.has(id),false);
  confirm(save);await settle();assert.equal(replies.get(id).result.slots[0].item.itemId,6);
  advance(0);assert.equal(events.get('plan').size,0);
  error(change(revision,[want(1,'bag',9)]),'stale_magic_stone_inventory');

  id=call('readMagicStoneEffects');
  assert.deepEqual(read.ids,[1139,1140,1141]);
  emit('attributes',{1139:9,1140:9,1141:9},'different tag');
  await settle();assert.equal(replies.has(id),false);
  emit('attributes',{1139:596.53,1140:undefined,1141:227.7},read.tag);
  await settle();assert.equal(replies.get(id).result.complete,true);
  assert.deepEqual(replies.get(id).result.attributes,[{attrId:1139,name:'迅击',value:596.53,display:'596.5'},
    {attrId:1140,name:'强袭',value:0,display:'0'},{attrId:1141,name:'驭伤',value:227.7,display:'227.7'}]);
  advance(0);
  id=call('readMagicStoneEffects');emit('attributes',{1141:20},read.tag);await settle();
  assert.equal(replies.get(id).result.complete,false);
  assert.equal(replies.get(id).result.attributes[0].value,null);
  advance(0);

  revision=inventory().revision;
  deny=true;id=change(revision,[want(1,'bag',9)]);await settle();error(id,'magic_stone_save_rejected');deny=false;advance(0);
  revision=inventory().revision;
  id=change(revision,[want(1,'bag',9)]);const sent=saveCount;advance(5500);await settle();error(id,'magic_stone_save_unconfirmed');
  assert.equal(saveCount,sent);advance(0);
  id=call('readMagicStoneEffects'); advance(4500);await settle();error(id,'magic_stone_effects_unconfirmed');advance(0);
  assert.equal(events.get('attributes').size,0);
  console.log('PASS native magic-stone changes, slot-zero, stale and duplicate safety, acknowledgement, and fresh effects');
})().catch(error=>{console.error(error);process.exitCode=1;});
