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

// Return from a real sequence of automated ordinary and hard raids, including
// the two native surfaces left on screen after reaching today's caps.
class BaseView { Close(){calls.push('closed:'+this.viewVo.id);view=null;} }
class WildInstanceView extends BaseView {
 constructor(tab=625){super();this.viewVo={id:1077};this.gameObject={};this.closeBtn={};
  this.instanceScrollView={selectedIndex:0};this.dataList=[{id:tab}];}
 AutoGUI(){this.AddClickEvent(this.closeBtn,this.OncloseBtnClick);}
 OncloseBtnClick(){this.Close()}
}
class RaidHandUpResultView extends BaseView {
 constructor(){super();this.viewVo={id:1197};this.gameObject={};this.lingquBtn={label:'确定'};
  this.data={begin_instance:22464,reward_instance:22480};}
 OnlingquBtnClick(){this.Close()}
}
Object.assign(ctx,{BaseView,WildInstanceView,RaidHandUpResultView});
vm.runInNewContext(source.slice(source.indexOf('  function keyboardDirectBack('),source.indexOf('  function escapeBack(')),ctx);
view=null;calls=[];ctx.raidSession=null;holding=false;full=true;hardLimit=83;
tick();tick();tick();tick();tick();
assert.equal(ctx.raidSession.heldId,22463);
tick();tick();tick();assert.equal(scene,6);
scene=1;w.GetNextHardRaidInstanceCfg=()=>({id:25084,inst:84});
view=new WildInstanceView();
assert.match(tick().event,/进度已更新/);
assert.match(ctx.raidSession.progress,/2463\/2480/);
const portal=view;
ctx.assist.locked=true;assert(!tick().hold);ctx.assist.locked=false;
assert.equal(view,portal);
assert.match(tick().event,/返回野外/);assert.equal(view,null);
view=new WildInstanceView();assert(!tick().hold);assert(view,'manual reopen must be preserved');
view=null;tick();now+=730;
w.GetNextRaidInstanceCfg=()=>({id:22481,inst:2481});
w.GetCurRaidInstanceId=()=>22480;
const resultPage=new RaidHandUpResultView();
view=resultPage;assert(!tick().hold);assert(view,'still holding');
holding=false;
ctx.TeamModel.inst.IsInTeam=true;assert(!tick().hold);ctx.TeamModel.inst.IsInTeam=false;
for(const change of [v=>v.data.begin_instance=22400,v=>v.data.reward_instance=22479,
 v=>v.lingquBtn.disabled=true,v=>v.lingquBtn.label='购买',v=>v.lingquBtn.visible=false,
 v=>v.OnlingquBtnClick=()=>{throw Error('overridden button')},v=>v.Close=()=>{throw Error('overridden close')}]){
 view=new RaidHandUpResultView();change(view);assert(!tick().hold);assert(view);
}
view=resultPage;assert.match(tick().event,/确认通关结算/);assert.equal(view,null);
view=resultPage;assert(!tick().hold);assert.equal(view,resultPage,'no double confirmation');
assert.deepEqual(calls.filter(x=>String(x).startsWith('closed:')),['closed:1077','closed:1197']);
for(const tab of [6,90]){ctx.raidSession.portalUntil=now+10;view=new WildInstanceView(tab);ctx.raidSession.portalPage=view;assert(!tick().hold);assert(view);}
ctx.raidSession.portalUntil=now+10;now+=15;view=new WildInstanceView();ctx.raidSession.portalPage=view;assert(!tick().hold);assert(view);
ctx.raidSession.heldId=22463;ctx.raidSession.resultUntil=now+5;now+=8;view=resultPage;assert(!tick().hold);assert(view);
ctx.raidSession=null;view=new RaidHandUpResultView();tick();assert(view,'never close another run’s reward');
console.log('PASS automatic raid portal and final result return, tab, ownership, lock, team, timeout and callback guards');
