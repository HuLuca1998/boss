// Project skill adapter. Reuse the released MCP and repository controller.
import {Client} from '../../../../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import {StdioClientTransport} from '../../../../mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import {explore,ready} from '../../../../scripts/exploration-loop.mjs';
import {summarize} from '../../../../scripts/exploration-plan.mjs';
import fs from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

const [area,field,mode,...rest]=process.argv.slice(2);
if(![area,field].every(x=>/^[1-9]\d*$/.test(x))||rest.length||(mode&&mode!=='--run'))
  throw Error('Usage: field.mjs AREA FIELD [--run]');
const areaId=Number(area),fieldId=Number(field);
const client=new Client({name:'field-skill',version:'1.0.0'});
const lock='/tmp/boss-exploration-'+process.getuid()+'.lock';
const report={areaId,fieldId,completed:[],started:new Date().toISOString()};
let fd,baseline;
async function rpc(name,args={}){
  const r=await client.callTool({name,arguments:args});
  if(r.isError)throw Error(r.content.map(c=>c.text).join(' '));
  return r.structuredContent;
}
async function call(name,args={}){
  const data=await rpc(name,args);
  if(name==='game_map'){
    const f=data.fields.find(x=>x.fieldId===fieldId);
    if(!f||!f.unlocked||data.areaId!==areaId)throw Error('Unknown or locked field');
    const excluded=JSON.stringify(f.events.filter(e=>[25,34].includes(e.type)).map(e=>[e.eventId,e.done]));
    baseline??=excluded;
    if(excluded!==baseline)throw Error('Excluded state changed');
    if(mode&&(!data.location?.name||![f.name,f.name.split('-').at(-1)].includes(data.location.name)))
      throw Error('Move to the field entrance first');
    return {...data,fields:[f],progress:undefined};
  }
  if(name==='game_teleports')data.teleports=data.teleports.filter(t=>t.fieldId===fieldId);
  if(name==='game_event'){
    if(data.fieldId!==fieldId)throw Error('Target outside field');
    // Wait only for a known transient reward. Never dismiss another panel.
    if(mode&&data.interaction.modal?.name==='NotifyUpItemGainView'){
      for(let i=0;i<10;i++){
        await sleep(350);
        const updated=await rpc(name,args);
        if(updated.interaction.modal?.name!=='NotifyUpItemGainView')return updated;
      }
    }
  }
  return data;
}
try{
  if(mode){fd=fs.openSync(lock,'wx',0o600);fs.writeSync(fd,String(process.pid));}
  await client.connect(new StdioClientTransport({command:process.execPath,args:['/Applications/首领助手.app/Contents/Resources/ExplorationMCP.mjs']}));
  const state=await call('game_state');
  ready(state);
  const map=await call('game_map',{areaId});
  if(mode){
    if(state.navigation.wholeActive||state.navigation.singleActive)throw Error('Active navigation');
    await explore({areaId,options:{},until:Date.now()+900000,report,call,sleep});
  }
  report.fieldOnly=summarize(mode?await call('game_map',{areaId}):map,{});
}catch(e){report.error=e.message;process.exitCode=1;}
finally{
  console.log(JSON.stringify({...report,ended:new Date().toISOString()}));
  try{await client.close();}finally{if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(lock);}}
}
