// Uses the installed released MCP. Free teleport is opt-in: --teleport EVENT_ID.
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const args=process.argv.slice(2),i=args.indexOf('--teleport'),teleportId=i<0?null:Number(args[i+1]);
if(teleportId!==null&&(!Number.isInteger(teleportId)||teleportId<=0))throw Error('Invalid teleport ID');
const c=new Client({name:'exploration-live-verification',version:'1.6.0'});
async function raw(name,fields={}){return c.callTool({name,arguments:fields});}
async function call(name,fields={}){const r=await raw(name,fields);if(r.isError)throw Error(r.content.map(x=>x.text||'').join(';'));return r.structuredContent;}
try{
 await c.connect(new StdioClientTransport({command:process.execPath,args:['/Applications/首领助手.app/Contents/Resources/ExplorationMCP.mjs']}));
 const state=await call('game_state');assert(state.location.ready&&!state.locked&&!state.combat.heroDead);
 const map=await call('game_map'),events=map.fields.flatMap(f=>f.events),baseline=map.progress.map(p=>[p.type,p.done,p.total]);
 const tools=(await c.listTools()).tools;for(const name of ['game_event','game_teleports','game_teleport','game_interact'])assert(tools.some(t=>t.name===name));
 const stones=await call('game_teleports',{areaId:map.areaId});assert(stones.teleports.every(t=>events.some(e=>e.eventId===t.eventId&&e.type===16&&e.done)));
 for(const type of [25,34]){
  const event=events.find(e=>e.type===type);if(!event)continue;
  const result=await raw('game_interact',{eventId:event.eventId});assert(result.isError);assert.match(result.content[0].text,/event_not_authorized/);
  const result2=await raw('game_teleport',{eventId:event.eventId});assert(result2.isError);assert.match(result2.content[0].text,/teleport_stone_required/);
 }
 const done=events.find(e=>e.done&&[1,14,17,29].includes(e.type));
 if(done){const inspected=await call('game_event',{eventId:done.eventId});assert(inspected.done);assert.equal(inspected.interaction.reason,'event_already_done');const result=await raw('game_interact',{eventId:done.eventId});assert(result.isError);assert.match(result.content[0].text,/already_done/);}
 let landed=false;
 if(teleportId!==null){
  const stone=stones.teleports.find(t=>t.eventId===teleportId&&t.canTransfer);assert(stone,'Choose an activated stone in the current area');
  const result=await call('game_teleport',{eventId:teleportId});assert(result.requested);assert.equal(result.completed,false);
  for(let n=0;n<30;n++){await new Promise(r=>setTimeout(r,500));const s=await call('game_state');assert(!s.locked&&!s.combat.heroDead);if(s.location.ready&&Math.hypot(s.location.heroPos.x-stone.position.x,s.location.heroPos.z-stone.position.z)<8){landed=true;break;}}
  assert(landed,'Actual teleport landing was not confirmed');
 }
 const after=await call('game_map',{areaId:map.areaId});assert.deepEqual(after.progress.map(p=>[p.type,p.done,p.total]),baseline);
 console.log(JSON.stringify({areaId:map.areaId,toolCount:tools.length,teleports:stones.teleports.length,costMetric:stones.costMetric,excludedAndCompletedGuards:true,countsUnchanged:true,teleportTest:teleportId===null?'not_requested':landed?'verified':'failed'}));
}finally{await c.close();}
