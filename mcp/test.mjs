import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from './server.mjs';
const calls=[];let tick=0;
const state=()=>({at:++tick,location:{kind:'wild',name:'test',heroPos:{x:tick,y:0,z:2},gameTime:tick},combat:{hp:100,maxHp:100,auto:false},enemies:[],navigation:{singleActive:false},locked:false});
const game={async request(op,fields){calls.push({op,fields});if(op==='exploreState')return state();if(op==='exploreRender')return {dataURL:'data:image/jpeg;base64,/9j/2Q==',width:1,height:1};if(op==='exploreFollow')throw Error('event_not_authorized');return {requested:true,op};}};
const server=createServer(game),client=new Client({name:'test',version:'1'});
const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
try{
 const listed=await client.listTools();assert.equal(listed.tools.length,29);
 for(const [name,op,args] of [['state','State',{}],['refresh','Refresh',{scope:'a'}],['enter','Enter',{scope:'a',instanceId:1}],['step','Step',{scope:'a',x:1,z:2,ms:400}]]){
   assert.equal((await client.callTool({name:'game_activity_'+name,arguments:args})).structuredContent.op,'activity'+op);
   assert.deepEqual(calls.at(-1).fields,args);
 }
 assert.equal((await client.callTool({name:'game_activity_step',arguments:{scope:'a',x:1,z:2,ms:2000}})).isError,true);assert(listed.tools.find(t=>t.name==='game_state').annotations.readOnlyHint);assert.equal(listed.tools.find(t=>t.name==='game_move').annotations.readOnlyHint,false);
 assert.equal(listed.tools.find(t=>t.name==='game_magic_stones').annotations.readOnlyHint,true);
 assert.equal((await client.callTool({name:'game_magic_stones',arguments:{section:'catalog'}})).structuredContent.op,'readMagicStones');
 assert.deepEqual(calls.at(-1).fields,{section:'catalog'});
 for(const [name,op,read] of [['game_artifact_plans','artifactPlans',true],['game_use_idle_artifact','useIdleArtifact',false],['game_dummy_sample','dummySample',true],['game_dummy_ambush','dummyAmbush',false]]){
  assert.equal(listed.tools.find(t=>t.name===name).annotations.readOnlyHint,read);
  assert.equal((await client.callTool({name,arguments:{}})).structuredContent.op,op);
 }
 for(const [name,op,args] of [['game_raid_status','raidStatus',{}],['game_party_status','partyStatus',{}],['game_party_settings','partySettings',{}],['game_party_configure','partyConfigure',{patch:{minutes:10}}],['game_party_action','partyAction',{action:'follow',teamId:'100'}]]){
   assert.equal((await client.callTool({name,arguments:args})).structuredContent.op,op);
 }
 assert.equal((await client.callTool({name:'game_party_action',arguments:{action:'recruit'}})).isError,true);
 const beforeBadSection=calls.length;
 assert.equal((await client.callTool({name:'game_magic_stones',arguments:{section:'wrong'}})).isError,true);
 assert.equal(calls.length,beforeBadSection);
 assert.equal(listed.tools.find(t=>t.name==='game_magic_stone_effects').annotations.readOnlyHint,true);
 assert.equal(listed.tools.find(t=>t.name==='game_set_magic_stones').annotations.readOnlyHint,false);
 assert.equal((await client.callTool({name:'game_magic_stone_effects',arguments:{}})).structuredContent.op,'readMagicStoneEffects');
 const changes=[{slotId:0,from:'bag',index:0}];
 assert.equal((await client.callTool({name:'game_set_magic_stones',arguments:{revision:'fixture',changes}})).structuredContent.op,'setMagicStoneLoadout');
 assert.deepEqual(calls.at(-1).fields,{revision:'fixture',changes});
 const beforeBadLoadout=calls.length;
 assert.equal((await client.callTool({name:'game_set_magic_stones',arguments:{revision:'fixture',changes:[{slotId:5,from:'bag',index:0}]}})).isError,true);
 assert.equal(calls.length,beforeBadLoadout);
 for(const [name,op,readOnly] of [['game_event','exploreEvent',true],['game_teleports','exploreTeleports',true],['game_teleport','exploreTeleport',false],['game_interact','exploreInteract',false]]){
  assert.equal(listed.tools.find(t=>t.name===name).annotations.readOnlyHint,readOnly);
  assert.equal((await client.callTool({name,arguments:{eventId:7}})).structuredContent.op,op);
  const before=calls.length;assert.equal((await client.callTool({name,arguments:{eventId:0}})).isError,true);assert.equal(calls.length,before);
 }
 assert.equal((await client.callTool({name:'game_map',arguments:{areaId:7}})).structuredContent.op,'exploreMap');
 let r=await client.callTool({name:'game_move',arguments:{x:1,z:2}});assert.equal(r.structuredContent.requested,true);assert.equal(calls.at(-1).fields.x,1);
 r=await client.callTool({name:'game_move',arguments:{x:'bad',z:2}});assert.equal(r.isError,true);assert.equal(calls.at(-1).fields.x,1);
 r=await client.callTool({name:'game_follow',arguments:{eventId:1}});assert.equal(r.isError,true);assert.match(r.content[0].text,/not_authorized/);
 r=await client.callTool({name:'game_render',arguments:{}});assert.equal(r.content[0].type,'image');assert.equal(r.content[0].mimeType,'image/jpeg');
 const progress=[];r=await client.callTool({name:'game_watch',arguments:{seconds:1,intervalMs:500}},undefined,{onprogress:p=>progress.push(p)});assert(r.structuredContent.changes.length>=2);assert(progress.length>=2);assert(progress[1].progress>progress[0].progress);
 assert((await client.readResource({uri:'game://exploration/guide'})).contents[0].text.includes('聚魂匣'));
 console.log('PASS MCP negotiation, schemas, native RPC routing, read/write annotations, errors, image content, streamed progress and guide resource');
}finally{await client.close();await server.close();}
