import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {GameClient} from './game-client.mjs';
import packageInfo from './package.json' with {type:'json'};
export const instructions='Use game_state and game_map before acting; read fresh UI and identify a button by its text and ancestors before game_click. requested=true is not completion. Verify actual position, enemy HP, event done and counts after every action. Unobserved data is unknown. Never act on 方尖碑 or 聚魂匣 for the current exploration task. Stop on account protection. Do not purchase, share, or spend paid resources. The engine render contains UI only; use native window screenshots for 3D. game_watch observes changes for a bounded interval; it does not automate exploration or stop movement when cancelled.';
export function createServer(game=new GameClient()){
  const server=new McpServer({name:'boss-assistant',version:packageInfo.version},{instructions});
  const result=value=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value});
  const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(e){return {isError:true,content:[{type:'text',text:e.message}]};}};
  function register(name,description,inputSchema,op,readOnly=true){
    server.registerTool(name,{description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:false,idempotentHint:readOnly,openWorldHint:false}},safe(async fields=>result(await game.request(op,fields))));
  }
  register('game_artifact_plans','Read saved artifact plans, active ID and the exact 永恒日常挂机 match. No change.',{},'artifactPlans');
  register('game_use_idle_artifact','Use only the unique saved 永恒日常挂机 artifact plan when authorized and hunting is stopped. No edits. Check game_artifact_plans if unconfirmed.',{},'useIdleArtifact',false);
  register('game_raid_status','Read live normal and hard raid next stages, daily caps, eligibility, background and controller state.',{},'raidStatus');
  register('game_party_status','Read team IDs, leader sync, follow prompt, controller ownership, map observations and newest eligible free recruitment. No joining or sending.',{},'partyStatus');
  register('game_party_settings','Read current automatic party options, including minutes and ad age.',{},'partySettings');
  register('game_party_configure','Patch saved automatic party options while hunting is stopped. Read game_party_settings first. Enabling active hosting allows publishing the configured recruitment to the recruitment channel.',{patch:z.record(z.string(),z.union([z.string(),z.boolean(),z.number().int()]))},'partyConfigure',false);
  server.registerTool('game_party_action',{description:'Explicit single step with hunt stopped, independent of observation mode. Create a free team, join the current candidate, click the matching follow prompt, post the exact configured recruitment to the recruitment channel or leave. Only debug-owned teams. Authorize sending before recruit. Verify with game_party_status.',inputSchema:{action:z.enum(['create','join','follow','recruit','leave']),teamId:z.string().min(1).optional(),text:z.string().max(30).optional()},annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},safe(async fields=>{
    if(fields.action!=='create'&&!fields.teamId)throw Error('teamId required');
    if(fields.action==='recruit'&&!fields.text)throw Error('text required');
    return result(await game.request('partyAction',fields));
  }));
  register('game_map','Read regions, submaps, event IDs/positions/completion, prerequisites and optionally observed fog. Locked/unobserved maps are not explored.',{areaId:z.number().int().positive().optional(),includeFog:z.boolean().optional()},'exploreMap');
  register('game_state','Read actual scene, hero HP/death/auto battle, nearby enemy IDs/HP/positions, and native navigation status. No target selection or movement.',{},'exploreState');
  register('game_magic_stones','Read the full physical magic-stone bag by grid index, raw and displayed potential rolls, equipped slots and saved plans, or the complete static potential catalog. Inventory totals are unknown until the live bag has received a full sync. Equipped and saved references must not be added to the bag count. No game actions or network requests to the game server.',{section:z.enum(['inventory','catalog']).optional()},'readMagicStones');
  register('game_magic_stone_effects','Read the current equipped magic-stone effects from a fresh game server response, without changing the loadout. Only complete=true means every displayed attribute was returned.',{},'readMagicStoneEffects');
  register('game_set_magic_stones','Change only the explicitly listed slots of the active magic-stone plan. Requires the revision from a fresh game_magic_stones inventory. All indices are zero based; from=bag selects the exact cell index, from=equipped moves the actual stone from an equipped slot. Leave other slots unchanged. Use only with user authorization for the selected loadout. Read game_magic_stone_effects after the confirmed save. If unconfirmed, inspect current slots before considering any repeat.',{
    revision:z.string().min(1).max(128),
    changes:z.array(z.object({slotId:z.number().int().min(0).max(4),from:z.enum(['bag','equipped']),index:z.number().int().nonnegative()})).min(1).max(5),
  },'setMagicStoneLoadout',false);
  register('game_ui','Read2D UI tree, visible window IDs, text, parent IDs, clickable nodes and revision. Optional viewId focuses one visible window. IDs expire in10 seconds or after another UI read/click.',{viewId:z.number().int().positive().optional()},'exploreUI');
  register('game_dummy_sample','Read assassin training dummy timer, damage, DPS, distance, auto and ambush icon. Refreshes UI revision. Full indicates icon visibility, not confirmed damage amplification.',{},'dummySample');
  register('game_dummy_ambush','One bounded forward movement for an authorized assassin training dummy test. Requires auto and ready icon. Stops on icon change, distance or time limit. Verify phase and position. No automatic repeat.',{},'dummyAmbush',false);
  const scope=z.string().min(1).max(128);
  register('game_activity_state','Read current scene scope, loaded enemies, possible spawn points, remaining rewards and cached area counts. Null is unknown.',{},'activityState');
  register('game_activity_refresh','Request updated activity area counts. Wait at least 5 seconds between requests and re-read state.',{scope},'activityRefresh',false);
  register('game_activity_step','One short in-game directional move toward world x,z in the current dungeon. Check actual position afterwards.',{scope,x:z.number().finite(),z:z.number().finite(),ms:z.number().int().min(100).max(1500)},'activityStep',false);
  register('game_activity_enter','Enter an eligible activity area by listed instance ID. Re-read scene and remaining counts to verify.',{scope,instanceId:z.number().int().positive()},'activityEnter',false);
  register('game_move','Request native movement to world x,z. Observe actual position with game_state/game_watch to confirm; no teleport bypass.',{x:z.number().finite(),z:z.number().finite()},'exploreMove',false);
  register('game_follow','Follow an authorized gathering/chest/teleport/monster-group/pollution event using native game routing; refuses completed, locked or excluded events.',{eventId:z.number().int().positive()},'exploreFollow',false);
  register('game_event','Inspect one event and its exact native dynamic interaction target, completion, range and blocking reason; prefer this over screenshots.',{eventId:z.number().int().positive()},'exploreEvent');
  register('game_teleports','List activated teleport stones in an area, ranked by native path cost to an event or current position. Native eligibility is preserved.',{areaId:z.number().int().positive().optional(),eventId:z.number().int().positive().optional()},'exploreTeleports');
  register('game_teleport','Use a completed teleport stone by event ID through native free map teleport checks; no map image matching. Verify actual landing with game_state.',{eventId:z.number().int().positive()},'exploreTeleport',false);
  register('game_interact','Activate the native magnifier for the specified nearby event only when its exact dynamic target matches and prerequisites permit it. Allows exploration statues and required barriers; refuses obelisks and soul boxes. Verify done afterward.',{eventId:z.number().int().positive()},'exploreInteract',false);
  register('game_click','Click a node from the latest UI snapshot, after checking text and ancestors; preserve native button checks. Never blindly confirm purchases or excluded activities.',{revision:z.number().int().nonnegative(),nodeId:z.string().min(1)},'exploreClick',false);
  register('game_stop','Stop native single-event/whole-map routing and wild auto battle, then read game_state to verify.',{},'exploreStop',false);
  server.registerTool('game_render',{description:'Read engine UI render as an MCP JPEG image; 3D scene can be black. Use native window screenshot for full3D.',inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false}},safe(async()=>{
    const {dataURL,...metadata}=await game.request('exploreRender');
    if(!dataURL?.startsWith('data:image/jpeg;base64,'))throw Error('Unexpected game render format');
    return {content:[{type:'image',mimeType:'image/jpeg',data:dataURL.slice(dataURL.indexOf(',')+1)},{type:'text',text:JSON.stringify(metadata)}]};
  }));
  server.registerTool('game_watch',{description:'Observe state changes for up to30 seconds. Sends MCP progress notifications when supported and returns actual changed snapshots. This watches; it never moves or attacks.',inputSchema:{seconds:z.number().int().min(1).max(30).default(5),intervalMs:z.number().int().min(500).max(5000).default(1000)},annotations:{readOnlyHint:true,openWorldHint:false}},safe(async({seconds,intervalMs},extra)=>{
    const until=Date.now()+seconds*1000,changes=[];let previous='',samples=0;
    do{
      if(extra.signal.aborted)throw Error('Observation cancelled; movement is unaffected. Use game_stop if needed.');
      const state=await game.request('exploreState');samples++;
      const signature=JSON.stringify({location:{...state.location,gameTime:null},combat:state.combat,enemies:state.enemies,navigation:state.navigation,locked:state.locked});
      if(signature!==previous){previous=signature;changes.push(state);
        if(extra._meta?.progressToken!==undefined)await extra.sendNotification({method:'notifications/progress',params:{progressToken:extra._meta.progressToken,progress:samples,message:`${state.location.name||state.location.kind}; HP ${state.combat.hp}/${state.combat.maxHp}; enemies ${state.enemies.length}; routing ${state.navigation.singleActive}`}});
      }
      const delay=Math.min(intervalMs,until-Date.now());if(delay<=0)break;
      await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(Error('Observation cancelled'));};const timer=setTimeout(()=>{extra.signal.removeEventListener('abort',abort);resolve();},delay);extra.signal.addEventListener('abort',abort,{once:true});});
    }while(Date.now()<until);
    return result({samples,changes,completed:true});
  }));
  server.registerResource('exploration-guide','game://exploration/guide',{mimeType:'text/plain',description:'Current exploration constraints and confirmation workflow'},async uri=>({contents:[{uri:String(uri),mimeType:'text/plain',text:instructions}]}));
  return server;
}
if(process.argv[1] && /(?:server|ExplorationMCP)\.mjs$/.test(process.argv[1])){
  const game=new GameClient(),server=createServer(game);
  await server.connect(new StdioServerTransport());
  process.stdin.on('end',()=>game.close());
  process.on('SIGTERM',()=>{game.close();process.exit(0);});
}
