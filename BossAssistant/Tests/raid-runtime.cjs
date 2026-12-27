const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../Resources/Runtime.js','utf8');
const code=source.slice(source.indexOf('  var raidSession='),source.indexOf('  /* PARTY_MODULE */'));
let now=86400-10802,scene=1,holding=false,limit=2462,hardLimit=82,full=true,view=null,calls=[];
class NotifySureView {
 constructor(){this.args={content:'wild_adventure_45'};this.rightBtn={};}
 OnrightBtnClick(){calls.push('confirm');holding=true;scene=1;view=null;}
}
class MainRaidBtnSubView{
 constructor(){this.handupBtn={};this.openHandUpBtnInsId=20001;}
 OnhandupBtnClick(){calls.push('hang');view=new NotifySureView();}
}
class RaidPartnerLineUpView {
 constructor(){Object.assign(this,{gameObject:{},isNormalRaid:true,isLineUpInfoPrepared:true,isAgentInfoPrepared:true,
   enterBtn:{},quickLineUpBtn:{},quickLineUpBlueImg:{visible:!full},quickLineUpRedImg:{visible:full}});}
 OnquickLineUpBtnClick(){assert(!full);calls.push('fill');full=true;}
 OnenterBtnClick(){calls.push('start');view=null;scene=this instanceof HardRaidPartnerLineUpView?6:4;}
}
class HardRaidPartnerLineUpView extends RaidPartnerLineUpView{}
const fight={mainMenuSubView:{mainRaidBtnSubView:new MainRaidBtnSubView()}};
const w={GetNextRaidInstanceCfg:()=>({id:22463,inst:2463}),GetNextHardRaidInstanceCfg:()=>({id:25083,inst:83}),
 GetCurRaidInstanceId:()=>22462,hardRaidAdventureId:25082,NextRaidIsLock:()=>false,NextHardRaidIsLock:()=>false,
 GetRaidIsLastInstance:()=>false,CheckIsWildSync:()=>false};
const ctx={WildModel:{inst:w},WildIdleModel:{inst:{GetTodayMaxOpenLevel:h=>h?hardLimit:limit,GetCurAreaId:()=>10}},
Time:{GetServerTime:()=>now},PlayerModel:{inst:{role:{id:'me'}}},Scene:{SceneType:{Wild:1,Raid:4,HardRaid:6}},
SceneMgr:{inst:{GetCurSceneType:()=>scene}},CombatProcessMgr:{inst:{IsHoldingRaid:()=>holding}},
CombatMgr:{inst:{GetBattleBySceneType:()=>({fighting:true,battleData:{GetBattleInfo:()=>({dungeon_id:22463})}})}},
TeamModel:{inst:{}},CrossTeamModel:{inst:{CheckIsInCrossTeam:()=>false}},CampModel:{inst:{GetMyCampId:()=>1}},
CombatTPMgr:{inst:{GetIsTPing:()=>false}},PartnerModel:{inst:{IsHasCanLineUpMember:()=>!full,GetUpNum:()=>10}},
UIMgr:{inst:{GetView:id=>id===1170?fight:view,OpenView(id){calls.push(id);view=id===1224?new RaidPartnerLineUpView():new HardRaidPartnerLineUpView();}}},
assist:{},targeting:{},typingText:()=>false,party:null,keyboardTopView:()=>({view}),keyboardVisible:n=>n&&n.visible!==false,
suspendHunt(){},locationSnapshot:()=>({ready:true}),L:s=>s,MainRaidBtnSubView,NotifySureView,RaidPartnerLineUpView,HardRaidPartnerLineUpView};
vm.runInNewContext(code,ctx);
function tick(){now++;return ctx.raidTick({run:1,area:10})}
assert(!tick().hold);limit=2480;hardLimit=83;
ctx.TeamModel.inst.IsInTeam=true;tick();ctx.TeamModel.inst.IsInTeam=false;
ctx.party={pending:{}};tick();ctx.party={baseline:new Map()};tick();ctx.party={hostRetry:Date.now()/1000+60};tick();ctx.party=null;view={};tick();view=null;assert(!calls.length);
assert(tick().hold);assert(ctx.raidSession.reviewParty);tick();tick();view.args.content='purchase';tick();assert.deepEqual(calls,[1224,'start','hang']);
view.args.content='wild_adventure_45';tick();assert(tick().hold);assert(holding);
full=false;tick();tick();tick();assert.equal(scene,6);tick();
assert.deepEqual(calls,[1224,'start','hang','confirm',1340,'fill','start']);
scene=1;tick();tick();assert.equal(calls.length,7);
ctx.raidSession=null;holding=false;hardLimit=82;tick();assert.equal(calls.at(-1),1224);
view=null;ctx.raidSession=null;limit=2462;hardLimit=82;assert(!tick().hold);assert.equal(calls.length,8);
limit=2480;w.NextRaidIsLock=()=>true;assert(!tick().hold);
w.NextRaidIsLock=()=>false;holding=true;assert(!tick().hold);
assert.equal(calls.length,8);
console.log('PASS live caps, 05:00 reset, ownership, valid confirmation only, background, hard fill once, restart and lock guards');
