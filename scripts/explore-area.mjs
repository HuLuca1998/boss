#!/usr/bin/env node
// Bounded controller for the installed, released MCP service. Defaults to a read-only plan.
import {Client} from '../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import {StdioClientTransport} from '../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import fs from 'node:fs';
import {summarize} from './exploration-plan.mjs';
import {explore,ready} from './exploration-loop.mjs';
const args=process.argv.slice(2),value=(key,fallback)=>{const i=args.indexOf(key);return i>=0?args[i+1]:fallback;};
const areaId=Number(value('--area',0)),seconds=Number(value('--max-seconds',180)),run=args.includes('--run'),statues=args.includes('--statues');
if(!Number.isInteger(areaId)||areaId<=0||!Number.isFinite(seconds)||seconds<1||seconds>3600)throw Error('Use --area ID [--run] [--statues] [--max-seconds 1..3600]');
const client=new Client({name:'area-exploration',version:'1.7.3'}),options={statues},until=Date.now()+seconds*1000,completed=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function call(name,fields={}){const r=await client.callTool({name,arguments:fields});if(r.isError)throw Error(r.content.filter(c=>c.type==='text').map(c=>c.text).join('; '));return r.structuredContent;}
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
  await explore({areaId,options,until,report,call,sleep});
  map=await call('game_map',{areaId});report.summary=summarize(map,options);
  if(map.fields.flatMap(f=>f.events).filter(e=>[25,34].includes(e.type)).some(e=>excluded.find(x=>x[0]===e.eventId)?.[1]!==e.done))throw Error('Excluded state changed: stop and inspect concurrent activity');
 }
}catch(e){report.error=e.message;process.exitCode=1;}
finally{
 report.ended=new Date().toISOString();console.log(JSON.stringify(report,null,2));
 await client.close();if(lock!==undefined){fs.closeSync(lock);fs.unlinkSync(`/tmp/boss-exploration-${process.getuid()}.lock`);}
}
