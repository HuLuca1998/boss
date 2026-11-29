#!/usr/bin/env node
// Bounded controller for the installed, released MCP service. Defaults to a read-only plan.
import {Client} from '../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import {StdioClientTransport} from '../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import fs from 'node:fs';
import {chooseEvent,chooseTeleport,distance,summarize} from './exploration-plan.mjs';
const args=process.argv.slice(2),value=(key,fallback)=>{const i=args.indexOf(key);return i>=0?args[i+1]:fallback;};
const areaId=Number(value('--area',0)),seconds=Number(value('--max-seconds',180)),run=args.includes('--run'),statues=args.includes('--statues');
if(!Number.isInteger(areaId)||areaId<=0||!Number.isFinite(seconds)||seconds<1||seconds>3600)throw Error('Use --area ID [--run] [--statues] [--max-seconds 1..3600]');
const client=new Client({name:'area-exploration',version:'1.6.0'}),options={statues},until=Date.now()+seconds*1000,completed=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function call(name,fields={}){const r=await client.callTool({name,arguments:fields});if(r.isError)throw Error(r.content.filter(c=>c.type==='text').map(c=>c.text).join('; '));return r.structuredContent;}
function ready(s){if(s.locked||!s.location.ready||s.location.kind!=='wild'||s.combat.heroDead)throw Error('Scene/account/death changed; inspect before resuming');}
const report={areaId,statues,completed,started:new Date().toISOString(),run};
let lock;
try{
 if(run){lock=fs.openSync(`/tmp/boss-exploration-${process.getuid()}.lock`,'wx',0o600);fs.writeSync(lock,String(process.pid));}
 await client.connect(new StdioClientTransport({command:process.execPath,args:['/Applications/首领助手.app/Contents/Resources/ExplorationMCP.mjs']}));
 let map=await call('game_map',{areaId}),state=await call('game_state');ready(state);
 const excluded=map.fields.flatMap(f=>f.events).filter(e=>[25,34].includes(e.type)).map(e=>[e.eventId,e.done]);
 if(!run){console.log(JSON.stringify(summarize(map,options),null,2));process.exitCode=0;}
 else {
  const tools=(await client.listTools()).tools.map(t=>t.name);
  for(const name of ['game_event','game_interact','game_teleports','game_teleport'])if(!tools.includes(name))throw Error('Update/reinject released App: missing '+name);
  while(Date.now()<until){
   map=await call('game_map',{areaId});state=await call('game_state');ready(state);
   const target=chooseEvent(map,state,options);if(!target)break;
   const stones=await call('game_teleports',{areaId,eventId:target.eventId}),stone=chooseTeleport(stones,target.position,state.location.heroPos);
   if(stone){
    console.log('TELEPORT',stone.eventId,'FOR',target.eventId);await call('game_teleport',{eventId:stone.eventId});
    let landed=false;for(let i=0;i<30&&Date.now()<until;i++){await sleep(400);state=await call('game_state');if(state.locked||state.combat.heroDead)throw Error('Protection/death while transferring');if(state.location.ready&&distance(state.location.heroPos,stone.position)<12){landed=true;break;}}
    if(!landed)throw Error('Teleport landing unconfirmed; no retry');
   }
   console.log('TARGET',target.eventId,target.typeName);
   await call(target.allowed?'game_follow':'game_move',target.allowed?{eventId:target.eventId}:{x:target.position.x,z:target.position.z});
   let last=null,stagnant=0,clicked=false,fallback=false,done=false;
   while(Date.now()<until){
    await sleep(400);const [s,e]=await Promise.all([call('game_state'),call('game_event',{eventId:target.eventId})]);ready(s);state=s;
    if(e.done){done=true;completed.push({eventId:e.eventId,at:new Date().toISOString()});console.log('DONE',e.eventId);break;}
    if(!clicked&&e.interaction.canInteract){await call('game_interact',{eventId:e.eventId});clicked=true;console.log('INTERACT',e.eventId);}
    stagnant=last&&distance(last,s.location.heroPos)<0.3?stagnant+1:0;last=s.location.heroPos;
    if(!s.navigation.singleActive&&stagnant>=8&&!clicked&&e.distance>15&&!fallback&&s.enemies.every(n=>n.distance>20)){
     await call('game_move',{x:target.position.x,z:target.position.z});fallback=true;stagnant=0;
    }
    if(stagnant>=25&&!s.navigation.singleActive&&s.enemies.every(n=>n.distance>20)){
     report.blocked={eventId:e.eventId,reason:e.interaction.reason,dynamicEventId:e.interaction.dynamicEventId,location:s.location};break;
    }
   }
   if(!done){report.reason='Paused for live inspection or time bound';break;}
   await sleep(500);
  }
  map=await call('game_map',{areaId});report.summary=summarize(map,options);
  if(map.fields.flatMap(f=>f.events).filter(e=>[25,34].includes(e.type)).some(e=>excluded.find(x=>x[0]===e.eventId)?.[1]!==e.done))throw Error('Excluded state changed: stop and inspect concurrent activity');
 }
}catch(e){report.error=e.message;process.exitCode=1;}
finally{
 report.ended=new Date().toISOString();console.log(JSON.stringify(report,null,2));
 await client.close();if(lock!==undefined){fs.closeSync(lock);fs.unlinkSync(`/tmp/boss-exploration-${process.getuid()}.lock`);}
}
