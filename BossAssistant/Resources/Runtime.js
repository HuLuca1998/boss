(function () {
  // Main-a1c86 renamed the module binding while preserving its native API.
  function gameConfig(){
    if(typeof ConfigMgr2!=='undefined')return ConfigMgr2;
    if(typeof ConfigMgr!=='undefined')return ConfigMgr;
    throw new Error('game_config_unavailable');
  }
  var socket, stopped = false, navigation = null, priorAuto = null, targetedAreaBosses={};
  var keyboard = {enabled:false,pressed:{},eventCount:0,lastEvent:null,lastNativeAt:0};
  var originalHasKeyDown=null, keyboardInstalled=false, escapeHeld=false, spaceHeld=false, actionHeld={}, keyboardSkillPress=null;
  function keyboardTopView(){
    var mgr=UIMgr.inst,map=mgr._openViews,top=null,order=-Infinity,ambiguous=false;
    if(!map || !map.forEach || typeof mgr.GetOpenViewOrder!=='function')return {reason:'unavailable'};
    map.forEach(function(v){
      if(!v || !v.gameObject || !v.gameObject.visible || v.gameObject.destroyed || typeof v.Layer!=='function')return;
      // Passive toast/damage/reward tickers are also excluded by the game's own view stack checks.
      if(['NotifyMsgView','NotifyLongMsgView','NotifyScoreUpView','DropItemNotifyView','NotifyTaskUpView'].indexOf(v.viewName || (v.viewVo && v.viewVo.name))>=0)return;
      if(['MiddleLayer','HighLayer','TopLayer'].indexOf(v.Layer())<0)return;
      var n=mgr.GetOpenViewOrder(v);if(!Number.isFinite(n))return;
      if(n>order){top=v;order=n;ambiguous=false;}else if(n===order)ambiguous=true;
    });
    if(ambiguous)return {reason:'no_safe_top_view'};
    return {view:top};
  }
  function keyboardDungeonExit(){
    if(typeof RightTopMenuItem==='undefined' || typeof CombatRightTopSubView==='undefined' ||
      typeof SceneMgr==='undefined' || typeof Scene==='undefined' || typeof CombatMgr==='undefined')return null;
    var scene=SceneMgr.inst.GetCurSceneType();
    if(!(scene>0) || scene===Scene.SceneType.Wild || scene===Scene.SceneType.WildSync ||
      CombatMgr.inst.GetCurRenderSceneType()!==scene)return null;
    var mgr=UIMgr.inst,exit=null,ambiguous=false;
    mgr._openViews.forEach(function(view){
      if(!view || !view.viewVo || mgr.GetView(view.viewVo.id)!==view || !keyboardVisible(view.gameObject))return;
      var sub=view.combatRightTopSubView || view.rightTopSubView;
      if(!(sub instanceof CombatRightTopSubView) || sub.rootView!==view || sub.targetScene!==scene ||
        !keyboardVisible(sub.gameObject) || !Array.isArray(sub._rightTopMenuItemList))return;
      sub._rightTopMenuItemList.forEach(function(item){
        if(!(item instanceof RightTopMenuItem) || item.btnType!==0 || !item.isActive ||
          item.strategy!==RightTopMenuItem.btnStrategies.get(0) ||
          item.OnclickBtnClick!==RightTopMenuItem.prototype.OnclickBtnClick ||
          !keyboardVisible(item.gameObject) || !keyboardVisible(item.clickBtn) || item.clickBtn.disabled)return;
        if(exit)ambiguous=true;else exit={item:item,viewId:view.viewVo.id};
      });
    });
    if(!exit || ambiguous)return null;
    exit.item.OnclickBtnClick();
    return {closed:false,action:'dungeonExit',viewId:exit.viewId};
  }
  function keyboardConfirmDungeonExit(){
    if(typingText())return {requested:false,reason:'typing'};
    if(assist.locked || targeting.locked)return {requested:false,reason:'account_locked'};
    var mgr=UIMgr.inst,top=keyboardTopView().view;
    if(typeof NotifySureView==='undefined' || !(top instanceof NotifySureView) || mgr.GetView(1004)!==top ||
      top.OnrightBtnClick!==NotifySureView.prototype.OnrightBtnClick)return {requested:false,reason:'no_exit_dialog'};
    var args=top.args;
    if(!args || args.title!==L('instance_tips22') || args.confirmText!==L('instance_tips25') ||
      [L('instance_tips23'),L('instance_tips55')].indexOf(args.content)<0 ||
      typeof args.confirmFun!=='function' || !keyboardVisible(top.rightBtn) || top.rightBtn.disabled ||
      !keyboardVisible(top.leftBtn))return {requested:false,reason:'no_exit_dialog'};
    top.OnrightBtnClick();
    return {requested:true,action:'confirmDungeonExit'};
  }
  function keyboardDirectBack(view){
    if(typeof BaseView==='undefined' || !(view instanceof BaseView) ||
      !keyboardVisible(view.closeBtn) || view.closeBtn.disabled)return false;
    var proto=Object.getPrototypeOf(view),handler=proto.OncloseBtnClick,setup=proto.AutoGUI;
    // Standalone native return buttons share a direct Close handler, without a tab subview.
    if(typeof handler!=='function' || view.OncloseBtnClick!==handler ||
      typeof setup!=='function' || view.AutoGUI!==setup || view.Close!==BaseView.prototype.Close)return false;
    return /^OncloseBtnClick\s*\(\s*\)\s*\{\s*this\.Close\(\s*\)\s*;?\s*\}$/.test(Function.prototype.toString.call(handler)) &&
      /\bthis\.AddClickEvent\(\s*this\.closeBtn\s*,\s*this\.OncloseBtnClick\s*\)/.test(Function.prototype.toString.call(setup));
  }
  function escapeBack(){
    if(typingText())return {closed:false,reason:'typing'};
    var mgr=UIMgr.inst,stack=keyboardTopView(),top=stack.view;
    if(stack.reason)return {closed:false,reason:stack.reason};
    if(!top){
      if(!assist.locked && !targeting.locked){
        var exit=keyboardDungeonExit();
        if(exit)return exit;
      }
      return {closed:false,reason:'no_safe_top_view'};
    }
    var cfg=top.viewVo,sub=null,action=null;
    if(!cfg || mgr.GetView(cfg.id)!==top)return {closed:false,reason:'stale'};
    // Only original return handlers. Never invoke confirmation, purchase or claim handlers.
    var returnFrames=[];
    Object.keys(top).slice(0,300).forEach(function(k){
      var d=Object.getOwnPropertyDescriptor(top,k),s=d && d.value;
      if(!s)return;
      var known=(typeof CommonTab2SubView!=='undefined' && s instanceof CommonTab2SubView && s.OncloseBtnClick===CommonTab2SubView.prototype.OncloseBtnClick) ||
        (typeof CommonTab3SubView!=='undefined' && s instanceof CommonTab3SubView && s.OncloseBtnClick===CommonTab3SubView.prototype.OncloseBtnClick) ||
        (typeof CommonBg3SubView!=='undefined' && s instanceof CommonBg3SubView && s.OncloseBtnClick===CommonBg3SubView.prototype.OncloseBtnClick) ||
        (typeof CommonBg2SubView!=='undefined' && s instanceof CommonBg2SubView && s.rootView===top && s.OncloseBtnClick===CommonBg2SubView.prototype.OncloseBtnClick);
      if(known && s.baseView===top && !s._closeCb && returnFrames.indexOf(s)<0)returnFrames.push(s);
    });
    if(returnFrames.length===1){sub=returnFrames[0];action=function(){sub.OncloseBtnClick();};}
    if(!action && keyboardDirectBack(top))action=function(){top.OncloseBtnClick();};
    if(!action && typeof LotteryShopView!=='undefined' && top instanceof LotteryShopView && top.OncloseBtnClick===LotteryShopView.prototype.OncloseBtnClick)action=function(){top.OncloseBtnClick();};
    if(!action){sub=commonBackgroundClose(top);if(sub)action=function(){sub.OncloseBtnClick();};}
    if(!action && cfg.mask===2 && typeof BaseView!=='undefined' && top.OnMaskBgClick===BaseView.prototype.OnMaskBgClick)action=function(){top.OnMaskBgClick();};
    if(!action)return {closed:false,reason:'unsupported',viewId:cfg.id};
    action();return {closed:true,viewId:cfg.id};
  }
  function typingText() {
    var focus=Laya.stage && Laya.stage.focus;
    return UIMgr.inst.IsOpen(1007) || !!(focus && Laya.Input && focus instanceof Laya.Input);
  }
  function clearArrowKeys(){keyboard.pressed={};}
  function keyboardEvent(e,down){
    var code=e.keyCode || (e.nativeEvent && e.nativeEvent.keyCode);
    if(!Number.isFinite(code) || code<37 || code>40 || !keyboard.enabled)return;
    keyboard.eventCount++;keyboard.lastEvent={code:code,down:down,time:Date.now()};
    if(typingText()){clearArrowKeys();return;}
    if(keyboard.lastNativeAt)return;
    if(down)keyboard.pressed[code]=true;else delete keyboard.pressed[code];
    if(e.nativeEvent && e.nativeEvent.preventDefault)e.nativeEvent.preventDefault();
  }
  function installKeyboard(){
    if(keyboardInstalled)return;
    if(!Laya.stage || !Laya.InputManager || typeof Laya.InputManager.hasKeyDown!=='function')throw Error('game_not_ready');
    originalHasKeyDown=Laya.InputManager.hasKeyDown;
    Laya.stage.on(Laya.Event.KEY_DOWN,keyboard,function(e){keyboardEvent(e,true);});
    Laya.stage.on(Laya.Event.KEY_UP,keyboard,function(e){keyboardEvent(e,false);});
    Laya.stage.on(Laya.Event.BLUR,keyboard,function(){clearArrowKeys();cancelKeyboardSkill();});
    if(typeof window!=='undefined' && window.addEventListener)window.addEventListener('blur',function(){clearArrowKeys();cancelKeyboardSkill();});
    Laya.InputManager.hasKeyDown=function(code){
      var arrow={87:38,83:40,65:37,68:39}[code];
      if(keyboard.enabled && arrow) {
        if(typingText()){clearArrowKeys();return false;}
        if(keyboard.lastNativeAt) {
          if(Date.now()-keyboard.lastNativeAt>900)clearArrowKeys();
          // The native stream has already resolved opposing keys and release delay.
          // Do not merge raw engine keys back into that resolved direction.
          return !!keyboard.pressed[arrow];
        }
        if(keyboard.pressed[arrow])return true;
      }
      return originalHasKeyDown.apply(this,arguments);
    };
    keyboardInstalled=true;
  }
  function keyboardStatus(){return {sceneType:typeof SceneMgr!=='undefined' ? SceneMgr.inst.GetCurSceneType() : null,enabled:keyboard.enabled,pressed:Object.keys(keyboard.pressed).map(Number),eventCount:keyboard.eventCount,lastEvent:keyboard.lastEvent,escape:keyboard.lastEscape||null,action:keyboard.lastAction||null};}
  function keyboardVisible(node){
    if(!node)return false;
    for(var n=node;n;n=n.parent)if(n.destroyed || n.visible===false || n.active===false)return false;
    return true;
  }
  function keyboardCombatAction(code){
    if(typingText())return {requested:false,reason:'typing'};
    if(assist.locked || targeting.locked)return {requested:false,reason:'account_locked'};
    var loc=locationSnapshot();
    if(!loc.ready || CombatTPMgr.inst.GetIsTPing() || teamFollowing())return {requested:false,reason:'scene_unavailable'};
    var opened=UIMgr.inst._openViews,candidates=[],blocked=false;
    if(!opened || !opened.forEach)return {requested:false,reason:'ui_unavailable'};
    function visit(view,depth){
      if(!view || depth>6 || !keyboardVisible(view.gameObject))return;
      if(code===81){
        var classes=[typeof MainMoreMenuSubView==='undefined'?null:MainMoreMenuSubView,typeof CombatMainView==='undefined'?null:CombatMainView,typeof BattleViewerAllianceDungeonSubView==='undefined'?null:BattleViewerAllianceDungeonSubView];
        var autoControl=keyboardVisible(view.isAutoImage) ? view.isAutoImage : view.lzidongBtn;
        if(classes.some(function(c){return c && view instanceof c && view.OnlzidongBtnClick===c.prototype.OnlzidongBtnClick;}) && keyboardVisible(autoControl) && autoControl.mouseEnabled!==false && !autoControl.disabled)candidates.push(view);
      }else if(typeof MainSkillSubView!=='undefined' && view instanceof MainSkillSubView)candidates.push(view);
      (view._subViewList||[]).forEach(function(sub){visit(sub,depth+1);});
    }
    opened.forEach(function(view){
      if(!view || !keyboardVisible(view.gameObject))return;
      var name=view.viewName || (view.viewVo && view.viewVo.name);
      if(['NotifyMsgView','NotifyLongMsgView','NotifyScoreUpView','DropItemNotifyView','NotifyTaskUpView'].indexOf(name)<0 && typeof view.Layer==='function' && ['MiddleLayer','HighLayer','TopLayer'].indexOf(view.Layer())>=0)blocked=true;
      visit(view,0);
    });
    if(blocked)return {requested:false,reason:'modal_open'};
    if(candidates.length!==1)return {requested:false,reason:'no_unique_control'};
    var view=candidates[0];
    if(code===81){view.OnlzidongBtnClick();return {requested:true,action:'auto'};}
    var index=code-49,slot=view.activeSkillList && view.activeSkillList[index];
    if(!slot || slot.lock || !slot.skillId || view.isInControl)return {requested:false,reason:'skill_unavailable'};
    var items=view.skillListScrollView.GetShowItemDic(),item=null;
    Object.keys(items).forEach(function(k){if(items[k].GetSlotId()===slot.slotId)item=items[k];});
    if(!item || typeof SkillCardItem==='undefined' || !(item instanceof SkillCardItem) || item.OnClickHandler!==SkillCardItem.prototype.OnClickHandler || item.TryOperate!==SkillCardItem.prototype.TryOperate || !keyboardVisible(item.gameObject) || item.gameObject.mouseEnabled===false || item.IsDisableOperate())return {requested:false,reason:'skill_disabled'};
    var battle=item.GetBindBattle(),data=battle && battle.battleData;
    if(!data || !data.CheckHasWorldInfo(false) || data.CheckCurHeroIsDead())return {requested:false,reason:'hero_unavailable'};
    if(keyboardSkillPress || !view.rockerComp || !Laya.timer || !Laya.timer.frameOnce)return {requested:false,reason:'skill_busy'};
    if(item.OnMouseDown!==SkillCardItem.prototype.OnMouseDown || item.OnMouseUp!==SkillCardItem.prototype.OnMouseUp)return {requested:false,reason:'unsupported_skill'};
    item.Update(0);
    if(!item.ableToCastSkill)return {requested:false,reason:'native_rejected',slot:slot.slotId};
    var point=item.clickBtn.localToGlobal(new Laya.Point(item.clickBtn.width/2,item.clickBtn.height/2));
    var event={stageX:point.x,stageY:point.y,touchPos:point,touchId:98761,stopPropagation:function(){}};
    item.OnMouseDown(event);
    if(view.rockerComp.touchId!==event.touchId || !RockerMgr.inst.IsInControl('skill')){item.ResetPressInfo();return {requested:false,reason:'native_rejected',slot:slot.slotId};}
    var press={item:item,view:view,data:data,event:event,frames:0};keyboardSkillPress=press;
    function releaseWhenReady(){
      if(keyboardSkillPress!==press)return;
      var state=data.world && data.world.GetGlobalComp(RCompEnum.GSkillSelectSfx);
      if(!keyboard.enabled || typingText() || !keyboardVisible(item.gameObject) || data.CheckCurHeroIsDead() || ++press.frames>15){cancelKeyboardSkill();return;}
      // The render system must see the native rocker held for a frame to create
      // curSkill and its targeting data. Selection + TryOperate in one tick loses it.
      if(!state || !state.curSkill || state.curSkill.skillId!==item.skillId){Laya.timer.frameOnce(1,keyboard,releaseWhenReady);return;}
      keyboardSkillPress=null;
      item.OnMouseUp();view.rockerComp.onUp(event);
    }
    Laya.timer.frameOnce(1,keyboard,releaseWhenReady);
    return {requested:true,action:'petSkill',slot:slot.slotId};
  }
  function cancelKeyboardSkill(){
    var press=keyboardSkillPress;if(!press)return;keyboardSkillPress=null;
    press.data.SetSkillSelectIsCancel(true);press.item.ResetPressInfo();press.view.rockerComp.onUp(press.event);
  }

  function keyboardActions(keys){
    var next={};
    keys.forEach(function(code){if([49,50,51,81].indexOf(code)>=0)next[code]=true;});
    var previous=actionHeld;actionHeld=next;
    Object.keys(next).forEach(function(code){if(!previous[code]){
      try{keyboard.lastAction=keyboardCombatAction(Number(code));}catch(e){keyboard.lastAction={requested:false,reason:'unavailable'};}
      keyboard.lastAction.code=Number(code);keyboard.lastAction.at=Date.now();
    }});
  }
  function locationSnapshot() {
    var type=SceneMgr.inst.GetCurSceneType();
    var battle=CombatMgr.inst.GetBattleBySceneType(type);
    var data=battle && battle.battleData, world=data && data.world;
    var wild=type===Scene.SceneType.Wild || type===Scene.SceneType.WildSync;
    var init=world && world.battleInitData;
    var dungeonId=init && init.dungeon_id || null;
    var ready=!!(battle && battle._fighting && data && data.world && data.CheckCurHeroCreated() && CombatMgr.inst.GetCurRenderSceneType()===type);
    var pos=ready && data.GetHeroPos ? data.GetHeroPos() : null;
    var fieldId=WildIdleModel.inst.GetCurFieldId();
    var field=wild && fieldId ? WildIdleModel.inst.GetFieldCfg(fieldId) : null;
    var cfg=!wild && dungeonId ? gameConfig().inst.GetKey(configTable.instance,dungeonId,false) : null;
    var names={2:'副本',4:'团队副本',6:'高难团队副本',7:'联盟副本',9:'联盟战场',10:'时空裂隙',11:'神器宝库',12:'副本',13:'庆典副本',14:'数字门挑战',15:'爆竹战斗',16:'英雄狩猎'};
    return {kind:wild ? 'wild' : type>0 ? 'dungeon' : 'loading',sceneType:type,
      name:wild ? (field ? L(field.field_name) : '野外加载中') : (cfg && cfg.inst_name ? L(cfg.inst_name) : names[type] || '场景加载中'),
      ready:ready,
      gameTime:world && world.GetGameTime ? world.GetGameTime() : null,dungeonId:dungeonId,heroPos:pos ? {x:pos.x,y:pos.y,z:pos.z} : null};
  }
  function teamFollowing(){
    return typeof WildModel!=='undefined' && typeof WildModel.inst.CheckIsWildSync==='function' && WildModel.inst.CheckIsWildSync() && !WildModel.inst.IsWildSyncLeader();
  }
  function changeOwnedAuto(enabled){
    if(!teamFollowing())WildModel.inst.ChangeAutoSkill(enabled);
  }
  function currentWildData(){
    var type=SceneMgr.inst.GetCurSceneType();
    if(type!==Scene.SceneType.Wild && type!==Scene.SceneType.WildSync)return null;
    var battle=CombatMgr.inst.GetBattleBySceneType(type);return battle && battle.battleData;
  }
  function clearOwnedPath(){
    if(!navigation || !navigation.ownsPath)return;
    var data=currentWildData();
    if(data && data===navigation.pathData && typeof data.ClearClientHeroPathInfo==='function')data.ClearClientHeroPathInfo(true);
    navigation.ownsPath=false;
  }
  function beginBossRoute(route,params){
    var bountyActive=false,paused=false;
    try{bountyActive=typeof BountyTaskModel!=='undefined' && BountyTaskModel.inst.GetAutoBountyStatus()===types.bounty_task.helper_status.action;paused=typeof AutoBountyTaskMgr!=='undefined' && AutoBountyTaskMgr.inst.isClientAutoBountyPause===true;}catch(e){}
    if(bountyActive && !paused){route.phase='blocked';route.error='游戏内悬赏助手正在运行';return;}
    EventFollowMgr.inst.ShowEventFollowByParams(params);
    if(bountyActive && paused){
      var data=currentWildData(),pos=data && data.GetHeroPos();
      if(!pos || typeof data.SetClientHeroPathInfo!=='function' || typeof QVector3==='undefined'){route.phase='blocked';route.error='普通移动接口尚未就绪';return;}
      var path=MapPathMgr.inst.DoubleAStar(pos,params.pos,undefined,false,5000,true);
      if(!Array.isArray(path) || !path.length){route.phase='blocked';route.error='目标位置没有可用路径';return;}
      route.mode='pausedBountyPath';route.pathData=data;route.ownsPath=true;
      data.SetClientHeroPathInfo(path.map(function(p){return new QVector3(p.x*100,0,p.z*100);}),true);
      route.phase='moving';route.target={x:params.pos.x,y:params.pos.y,z:params.pos.z};
      changeOwnedAuto(true);
    }else{
      var accepted=typeof OutEventSingleRouteModel!=='undefined' && OutEventSingleRouteModel.inst.IsInSingleOutEventRouting();
      route.phase=accepted ? 'moving' : 'blocked';
      if(accepted)changeOwnedAuto(true);
      if(!accepted)route.error='游戏未接受自动寻路';
    }
  }
  function observeBossRoute(){
    if(!navigation || !navigation.ownsPath)return;
    var data=currentWildData();if(!data || data!==navigation.pathData)return;
    var pos=data.GetHeroPos(),target=navigation.target;
    if(pos && target){
      var dx=pos.x-target.x,dz=pos.z-target.z;navigation.distance=Math.sqrt(dx*dx+dz*dz);
      if(navigation.distance<=8){clearOwnedPath();navigation.phase='attacking';changeOwnedAuto(true);}
    }
  }
  function suspendHunt() {
    clearOwnedPath();navigation=null;priorAuto=null;
    EventFollowMgr.inst.ClearTargetSceneEventFollow(Scene.SceneType.Wild);
    return {paused:true};
  }
  function requireHuntScene(areaId) {
    if(assist.locked)throw Error('account_recovery_locked');
    if(teamFollowing())throw Error('team_following');
    var location=locationSnapshot();
    if(location.kind!=='wild' || !location.ready || CombatTPMgr.inst.GetIsTPing() || (areaId && areaId!==WildIdleModel.inst.GetCurAreaId()))throw Error('hunt_scene_unavailable');
  }
  function snapshot() {
    var area = WildIdleModel.inst.GetCurAreaId();
    if (!area) throw Error('game_not_ready');
    var location=locationSnapshot();
    if(!location.ready)throw Error('game_not_ready');
    if(navigation && (location.kind==='dungeon' || (area && navigation.areaId!==area)))suspendHunt();
    observeBossRoute();
    var areaKey=null;
    try{if(typeof AreaBossModel!=='undefined'){var keyId=AreaBossModel.inst.boxKeyItemId,keyCount=AreaBossModel.inst.GetTodayRewardTimes();if(Number.isInteger(keyId) && Number.isFinite(keyCount))areaKey={itemId:keyId,count:keyCount,limit:AreaBossModel.inst.boxKeyDayLimit||null};}}catch(e){}
    var raw = WildModel.inst.insId2WildReviveInfoMap;
    var now = Time.GetServerTime();
    var rows = (area ? MapModel.inst.GetMonsterItemDataListByAreaId(area, true, false, true) : []).map(function (b) {
      var cfg = gameConfig().inst.GetKey(configTable.monster_type, b.bossId);
      var received = !!(raw && raw.has(b.insId));
      var info = received ? raw.get(b.insId) : null;
      var item = info && Array.isArray(info.info) ? info.info.find(function (p) { return p.point_id === b.pointId; }) : null;
      var cd = received ? MapModel.inst.GetWildPointCD(b.insId, b.pointIndex) : null;
      var areaBoss=b.monsterType===3,areaInfo=null,areaAlive=false;
      if(areaBoss){
        try{areaInfo=AreaBossModel.inst.GetAreaBossInfo(b.insId,b.pointId);}catch(e){}
        received=!!areaInfo;info=areaInfo;item=areaInfo;
        areaAlive=!!(areaInfo && typeof types!=='undefined' && types.area_boss && types.area_boss.status && areaInfo.status===types.area_boss.status.alive);
        var revive=areaInfo && areaInfo.revive_time;
        if(typeof revive==='string' && /^\d+(\.\d+)?$/.test(revive))revive=Number(revive);
        // Alive state is authoritative. Living bosses may omit revive_time entirely,
        // or retain the previous cycle's future timestamp in cached data.
        cd=areaAlive ? 0 : Number.isFinite(revive) && revive>0 ? Math.max(0,revive-now) : null;
      }
      var forbidden=WildModel.inst.insId2ForbidMonPointMap;
      var blocked=!!(forbidden && forbidden.has(b.insId) && forbidden.get(b.insId).includes(b.pointId));
      var alive=!areaBoss || areaAlive;
      return {kind:areaBoss ? 'areaBoss' : 'normal',keyItemId:areaBoss && areaKey ? areaKey.itemId : null,keyCount:areaBoss && areaKey ? areaKey.count : null,monsterType:b.monsterType||2,name:L(cfg.name), bossId:b.bossId, insId:b.insId, mapId:b.mapId,
        pointId:b.pointId, pointIndex:b.pointIndex, uid:b.uid, loaded:received,
        reviveTime:item ? item.revive_time : null, cdSeconds:cd, blocked:blocked,
        areaStatus:areaInfo ? areaInfo.status : null,status:!received || !Number.isFinite(cd) ? 'unknown' : blocked ? 'blocked' : cd > 0 ? 'cooldown' : !alive ? 'unknown' : 'ready'};
    });
    var battle=CombatMgr.inst.GetWildBattleData() || CombatMgr.inst.GetWildSyncBattleData();
    var hero=battle && battle.GetWildHeroPos ? battle.GetWildHeroPos() : null;
    var follow=EventFollowMgr.inst.GetEventFollowVo(Scene.SceneType.Wild);
    var grouped={};
    gameConfig().inst.GetCfg(configTable.field).GetCfgList().forEach(function(f){if(!grouped[f.area])grouped[f.area]={id:f.area,name:L(f.area_name_show),unlocked:WildIdleModel.inst.CheckAreaIsUnlock(f.area),current:f.area===area};});
    var fieldCfg=WildIdleModel.inst.GetCurFieldId() ? WildIdleModel.inst.GetFieldCfg(WildIdleModel.inst.GetCurFieldId()) : null;
    return {scriptIdentity:'__CODEX_SCRIPT_ID__',runtimeVersion:3,party:typeof partyInfo==="function"?partyInfo():null,areaBossKey:areaKey,areaBossVersion:1,location:location,areaName:area ? WildIdleModel.inst.GetAreaNameByAreaId(area) : null,fieldName:fieldCfg ? L(fieldCfg.field_name) : null,areas:Object.keys(grouped).map(function(k){return grouped[k];}).sort(function(a,b){return a.id-b.id;}), areaId:area || 0, fieldId:WildIdleModel.inst.GetCurFieldId(), serverTime:now, navigation:navigation ? {areaId:navigation.areaId,bossId:navigation.bossId,insId:navigation.insId,pointId:navigation.pointId,phase:navigation.phase,mode:navigation.mode||'singleRoute',error:navigation.error||null,target:navigation.target,distance:navigation.distance} : null,
      isTeleporting:CombatTPMgr.inst.GetIsTPing(), followUid:follow ? follow.GetUid() : null,
      heroPos:hero ? {x:hero.x,y:hero.y,z:hero.z} : null, keyboard:keyboardStatus(), rows:rows};
  }
  // Passive event observation only: no frame, login-handler or notification hooks.
  var assist={session:String(Date.now())+'-'+Math.random().toString(36).slice(2),seq:0,args:null,token:null,lastLogin:null,replacedEvents:[],listening:false,locked:false,packets:[],attempted:{},claimed:0,confirmations:0,lastScan:0,lastAction:0,lastClaim:0,redPacketsEnabled:false,fastEnabled:false,fastTimer:false,packetDelayMin:200,packetDelayMax:3000};
  function assistListen(){
    if(assist.listening || typeof EventMgr==='undefined' || typeof ChatDefine==='undefined' || typeof LoginEvent==='undefined')return;
    EventMgr.AddEvent(LoginEvent.OnLoginS2C,assist,function(e){assist.lastLogin={code:e&&e.result,time:Date.now(),token:assist.session+':login:'+(++assist.seq)};if(e && e.result===200104){assist.replacedEvents.push({token:assist.lastLogin.token,time:assist.lastLogin.time});if(assist.replacedEvents.length>20)assist.replacedEvents.shift();}});
    EventMgr.AddEvent(ChatDefine.ChatEvent.ReceiveOneMsg,assist,function(e){assistMessage(e&&e.data,true);if(typeof partyReceive==="function")partyReceive(e&&e.data);});
    assist.listening=true;
  }
  function assistMessage(m,live){
    if(!m || [1000,1004].indexOf(m.channel_id)<0 || m.type!==8 || typeof m.message!=='string')return;
    var p=ChatModel.inst.SplitRedPacketMessage(m.message);
    if(!p.id || !p.hongbaoMainId || !Number.isFinite(p.expiredTimeStamp) || p.expiredTimeStamp<=Time.GetServerTime())return;
    var key=m.channel_id+':'+String(m.session_id)+':'+String(p.id);
    if(assist.packets.some(function(x){return x.key===key;}))return;
    if(assist.packets.length>=200)assist.packets.shift();
    var now=Date.now(),delay=live===true ? assist.packetDelayMin+Math.floor(Math.random()*(assist.packetDelayMax-assist.packetDelayMin+1)) : 0;
    assist.packets.push({claimAt:now+delay,key:key,id:p.id,channel:m.channel_id,session:m.session_id,type:p.hongbaoMainId,seenAt:now,expires:p.expiredTimeStamp,state:'new',attempts:0,checked:0,sent:0,fast:live===true && assist.fastEnabled});
    if(live===true && assist.fastEnabled && !assist.locked)setTimeout(assistFastPump,delay);
  }
  function assistScan(){
    if(typeof ChatModel==='undefined' || Date.now()-assist.lastScan<5000)return;
    assist.lastScan=Date.now();
    Object.keys(assist.attempted).forEach(function(k){if(assist.attempted[k]<=Time.GetServerTime())delete assist.attempted[k];});
    // Inspect existing caches only; do not open/read-mark sessions or fetch private chat.
    var map=ChatModel.inst._chatDataMap;
    if(map && map.forEach)map.forEach(function(sessions,channel){
      if([1000,1004].indexOf(channel)<0 || !sessions || !sessions.forEach)return;
      sessions.forEach(function(messages){if(Array.isArray(messages))messages.slice(-100).forEach(assistMessage);});
    });
  }
  function assistDialog(){
    if(typeof UIMgr==='undefined' || !UIMgr.inst || typeof UIMgr.inst.GetView!=='function')return null;
    // Any other open modal blocks unattended confirmation.
    var ids=[1183,1137,1004],view=null,id=null;
    for(var i=0;i<ids.length;i++){var v=UIMgr.inst.GetView(ids[i]);if(v && v.gameObject && v.gameObject.visible && !v.gameObject.destroyed){if(view)return null;view=v;id=ids[i];}}
    if(!view || !view.args)return null;
    var a=view.args,text=String(a.content||'');
    var pipeline=typeof LoginModel!=='undefined' && LoginModel.inst.loginPipeline;
    var step=pipeline && pipeline.defaultFailStep;
    var active=!!(step && pipeline.curSteps && pipeline.curSteps.has(step));
    var retry=active && typeof a.confirmFun==='function' && a.confirmFun.name==='bound Retry' && !a.cancelFun;
    var h5=typeof SDKMgr!=='undefined' && SDKMgr.inst.CheckIsH5ByConfig();
    // Correlate a newly observed dialog with the login failure once. The
    // dialog may stay open for hours. Expiry must not give it a new identity.
    var login=assist.lastLogin;
    if(assist.args!==a || assist.dialogText!==text || assist.dialogAction!==a.confirmFun){
      assist.args=a;assist.token=assist.session+':'+(++assist.seq);assist.dialogText=text;assist.dialogAction=a.confirmFun;
      assist.dialogFailure=null;
    }
    var occupied=text==='账号正在别处游戏中，无法退出，本次登录失败，请稍后再试';
    if(login && login.code===200104 && Date.now()-login.time<90000 &&
       (occupied || text==='您的账号已在别处登录' || text===L('login_txt_13')))assist.dialogFailure=login.token;
    var replaced=occupied || text==='您的账号已在别处登录' ||
      (assist.dialogFailure && text===L('login_txt_13'));
    var kind=replaced ? 'replaced' : [L('login_txt_14'),L('login_txt_21')].indexOf(text)>=0 ? 'network' : 'unknown';
    return {id:id,token:assist.dialogFailure || assist.token,kind:kind,canConfirm:!!(retry && !h5 && id!==1004),view:view,args:a};
  }
  function assistFastPump(){
    if(!assist.redPacketsEnabled || !assist.fastEnabled || assist.locked || assistDialog())return;
    if(typeof PlayerModel==='undefined' || !PlayerModel.inst.role)return;
    var now=Date.now();
    var pending=assist.packets.filter(function(p){return p.claimAt<=now && p.fast && p.attempts===0 && p.state==='new';});
    if(!pending.length)return;
    var wait=Math.max(0,200-(now-assist.lastClaim));
    if(wait>0){
      if(!assist.fastTimer){assist.fastTimer=true;setTimeout(function(){assist.fastTimer=false;assistFastPump();},wait);}
      return;
    }
    for(var i=0;i<pending.length;i++){
      var p=pending[i],cfg=ChatModel.inst.GetHongbaoMainCfg(p.type);
      if(p.expires<=Time.GetServerTime()){p.state='expired';continue;}
      if(!cfg || !Array.isArray(cfg.hongbao_channel) || cfg.hongbao_channel.indexOf(p.channel)<0 || !ChatModel.inst.CheckRedPacketCanGrab(p.type,false)){p.state='restricted';continue;}
      var info=ChatModel.inst.GetRedPacketInfoById(p.id);
      if(info){
        var vo=new RedPacketVo(info),state=vo.GetStatus();
        if(String(vo.GetRedPacketId())!==String(p.id) || vo.GetChannelId()!==p.channel || String(vo.GetSessionId())!==String(p.session) || vo.GetHongbaoMainId()!==p.type){p.state='mismatch';continue;}
        if(state===1){p.state='claimed';continue;}
        if(state===2 || state===3){p.state='finished';continue;}
      }
      if(assist.attempted[p.key])continue;
      // The received chat message already supplies the original claim context.
      // Send the normal claim request, then verify the server response.
      var sent=Date.now();assist.attempted[p.key]=p.expires;p.attempts=1;p.sent=sent;p.state='pending';assist.lastClaim=sent;
      ChatModel.inst.GrabRedPacket(p.id,p.channel,p.session,p.type);
      assistFastPump();return;
    }
  }
  function assistPacketRecords(){
    return assist.packets.map(function(p){
      var r={key:p.key,id:String(p.id),channel:p.channel,type:p.type,seenAt:p.seenAt,expires:p.expires,status:p.state,attempted:p.attempts>0,sentAt:p.sent||null,requestDelayMs:p.sent ? Math.max(0,p.sent-p.seenAt) : null};
      try {
        var info=ChatModel.inst.GetRedPacketInfoById(p.id),cfg=ChatModel.inst.GetHongbaoMainCfg(p.type);
        r.name=cfg && cfg.hongbao_show_name ? L(cfg.hongbao_show_name) : '聊天红包';
        r.currencyId=cfg && cfg.huobi_id || null;
        r.currencyName=r.currencyId && typeof ItemHelper!=='undefined' && typeof ItemHelper.GetItemName==='function' ? ItemHelper.GetItemName(r.currencyId) : null;
        if(info && PlayerModel.inst.role){
          var vo=new RedPacketVo(info);
          if(String(vo.GetRedPacketId())===String(p.id) && vo.GetChannelId()===p.channel && String(vo.GetSessionId())===String(p.session) && vo.GetHongbaoMainId()===p.type){
            r.serverStatus=vo.GetStatus();r.totalMoney=vo.GetTotalMoney();r.totalNum=vo.GetTotalNum();r.remainingNum=vo.GetCurRestNum();
            if(r.serverStatus===1)r.myAmount=vo.GetMyGrabMoneyNum();
          }
        }
      }catch(e){}
      return r;
    });
  }
  var popupAttempts={},popupLastAction=0,noKeyBossExits=0,noKeyExitAt=0;
  var popupRecorder={sequence:0,active:{},queue:[],listening:false,dropped:0};
  function popupData(value){
    var seen=[],nodes=0;
    function copy(v,depth,key){
      if(/pass(word)?|token|auth|cookie|secret|sign(ature)?|accountInfo|phone|mobile|email|openid|unionid|user_uid|身份证/i.test(key||''))return '[REDACTED]';
      if(++nodes>150)return '[LIMIT]';
      if(v===null || v===undefined)return null;
      if(typeof v==='string')return v.slice(0,1000);
      if(typeof v==='boolean')return v;
      if(typeof v==='number')return Number.isFinite(v)?v:String(v);
      if(typeof v==='bigint')return String(v);
      if(typeof v==='function')return {functionName:String(v.name||'anonymous').slice(0,120),argumentCount:v.length};
      if(typeof v!=='object')return '['+typeof v+']';
      if(seen.indexOf(v)>=0)return '[CIRCULAR]';
      if(depth>=3)return '[DEPTH_LIMIT]';
      seen.push(v);
      if(Array.isArray(v))return v.slice(0,15).map(function(x){return copy(x,depth+1,'');});
      var out={};Object.keys(v).slice(0,40).forEach(function(k){
        if(/gameObject|owner|parent|world|battleData|_pipeline|agents|sender|avatar|texture|socket|_dataSource/i.test(k)){out[k]='[OMITTED]';return;}
        var d=Object.getOwnPropertyDescriptor(v,k);out[k]=d && Object.prototype.hasOwnProperty.call(d,'value') ? copy(d.value,depth+1,k) : '[ACCESSOR_NOT_READ]';
      });return out;
    }
    return copy(value,0,'');
  }
  function popupRead(v,k){try{return v && v[k];}catch(e){return undefined;}}
  function popupText(value){return typeof value==='string' ? value.slice(0,1000) : '';}
  function popupComponent(id,v){
    if(!v || !v.gameObject || !v.gameObject.visible || v.gameObject.destroyed)return null;
    var cfg=v.viewVo||{},name=String(cfg.name||v.viewName||'View_'+id),type=cfg.type;
    // Game UI types 1/4/5 are popups; include known dialog names even with missing config.
    if(cfg.mask!==2 && [1,4,5].indexOf(type)<0 && !/Notify|Tips|Result|Confirm|Sure|Invitation|Invivation|Reborn|PopView/i.test(name) && [1004,1137,1183].indexOf(Number(id))<0)return null;
    // Chat content and text-entry pages are not popup diagnostics.
    if(/ChatView|ChatMain|PrivateChat|InputView|LoginView|Rename|EditView/i.test(name))return null;
    var texts={},buttons=[],callbacks={},args=popupRead(v,'args');
    Object.keys(v).slice(0,250).forEach(function(k){
      var desc=Object.getOwnPropertyDescriptor(v,k);if(!desc || !Object.prototype.hasOwnProperty.call(desc,'value'))return;
      var c=desc.value;
      if(c && typeof c==='object' && /Btn$|Button$/.test(k)){
        buttons.push({field:k,label:popupText(popupRead(c,'label')||popupRead(c,'text')),visible:popupRead(c,'visible')!==false,disabled:popupRead(c,'disabled')===true || popupRead(c,'mouseEnabled')===false});
      }else if(/title|content|wenben|biaoti|desc|message|tip|Txt$|Lbl$|Label$/i.test(k) && !/input|password|account|phone/i.test(k)){
        var text=popupText(typeof c==='string' ? c : popupRead(c,'text'));
        if(text && texts[k]===undefined && Object.keys(texts).length<25)texts[k]=text;
      }
    });
    if(args && typeof args==='object')Object.keys(args).forEach(function(k){var d=Object.getOwnPropertyDescriptor(args,k);if(d && typeof d.value==='function')callbacks[k]={name:String(d.value.name||'anonymous'),argumentCount:d.value.length};});
    var scene={};
    try{scene.sceneType=SceneMgr.inst.GetCurSceneType();scene.areaId=WildIdleModel.inst.GetCurAreaId();scene.fieldId=WildIdleModel.inst.GetCurFieldId();}catch(e){}
    var title=popupText(popupRead(args,'title'))||texts.biaotiTxt||texts.titleTxt||name;
    var body=popupText(popupRead(args,'content'))||texts.wenben1Lbl||texts.descTxt||'';
    return {viewId:Number(id),viewName:name,title:title,body:body,data:{schemaVersion:1,viewType:type||null,mask:cfg.mask||null,blankClose:!!commonBackgroundClose(v) || (cfg.mask===2 && typeof BaseView!=='undefined' && BaseView.prototype && v.OnMaskBgClick===BaseView.prototype.OnMaskBgClick),scene:scene,visible:true,texts:texts,buttons:buttons.slice(0,25),callbacks:callbacks,
      parameters:popupData({args:args,openInfo:popupRead(v,'openInfo'),params:popupRead(v,'params'),openParameters:popupRead(v,'_params')}),collection:'read-only; no callbacks executed; secrets and object graphs omitted'},args:args,params:popupRead(v,'_params'),view:v};
  }
  function popupQueue(record){
    if(popupRecorder.queue.length>=200){popupRecorder.queue.shift();popupRecorder.dropped++;}
    popupRecorder.queue.push(record);
  }
  function popupSnapshot(id,forceOpen){
    try {
      var v=UIMgr.inst.GetView(id),info=popupComponent(id,v);if(!info)return;
      var previous=popupRecorder.active[id],fresh=forceOpen || !previous || previous.view!==v || previous.args!==info.args || previous.params!==info.params;
      var content=JSON.stringify({title:info.title,body:info.body,data:info.data}).replace(/\(\d+\)/g,'(#)');
      if(!fresh && previous.content===content)return;
      if(!fresh && previous.updates>=5)return;
      var occurrence=fresh ? assist.session+':popup:'+(++popupRecorder.sequence) : previous.occurrence;
      var phase=fresh ? 'opened' : 'updated',now=Date.now();
      popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:occurrence,phase:phase,capturedAt:now,viewId:info.viewId,viewName:info.viewName,title:info.title,body:info.body,data:info.data});
      popupRecorder.active[id]={view:v,args:info.args,params:info.params,occurrence:occurrence,openedAt:fresh ? now : previous.openedAt,content:content,updates:fresh ? 0 : previous.updates+1,info:info};
    }catch(e){}
  }
  function popupClosed(id){
    var previous=popupRecorder.active[id];if(!previous)return;
    popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:previous.occurrence,phase:'closed',capturedAt:Date.now(),viewId:Number(id),viewName:previous.info.viewName,title:previous.info.title,body:previous.info.body,data:{visible:false,reason:'close observed; actual user/automatic action not inferred'}});
    delete popupRecorder.active[id];
  }
  function popupObserve(){
    try {
      if(typeof UIMgr==='undefined' || !UIMgr.inst || typeof UIMgr.inst.GetView!=='function')return;
      if(!popupRecorder.rewardListening && typeof AreaBossEvent!=='undefined' && typeof EventMgr!=='undefined'){
        EventMgr.AddEvent(AreaBossEvent.Open_Reward_Box,popupRecorder,function(reward){
          var p=popupRecorder.active[1276];if(!p || !popupAttempts[p.occurrence])return;
          popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:p.occurrence,phase:'rewarded',capturedAt:Date.now(),viewId:1276,viewName:'AreaBossResultView',title:p.info.title,body:'服务器已返回区域BOSS宝箱奖励',data:{rule:'areaBossBox',serverConfirmed:true,rewards:popupData(reward),keysAfter:AreaBossModel.inst.GetTodayRewardTimes()}});
        });popupRecorder.rewardListening=true;
      }
      if(!popupRecorder.listening && typeof GameCoreEvent!=='undefined' && typeof EventMgr!=='undefined'){
        EventMgr.AddEvent(GameCoreEvent.OpenView,popupRecorder,function(id){popupSnapshot(id,true);});
        EventMgr.AddEvent(GameCoreEvent.CloseView,popupRecorder,popupClosed);
        popupRecorder.listening=true;
      }
      var map=UIMgr.inst._openViews,visible={};
      if(map && map.forEach)map.forEach(function(view,id){if(view && view.gameObject && view.gameObject.visible && !view.gameObject.destroyed){visible[id]=true;popupSnapshot(id,false);}});
      [1004,1137,1183,1023,1017,1276].forEach(function(id){var v=UIMgr.inst.GetView(id);if(v && v.gameObject && v.gameObject.visible){visible[id]=true;popupSnapshot(id,false);}});
      Object.keys(popupRecorder.active).forEach(function(id){if(!visible[id])popupClosed(id);});
    }catch(e){}
  }
  function popupBatch(ack){
    if(typeof ack==='number')popupRecorder.queue=popupRecorder.queue.filter(function(e){return Number(e.eventId.split(':').pop())>ack;});
    return popupRecorder.queue.slice(0,5);
  }

  // Read the personal drop ticker only. The client reuses four display slots.
  var previousDropSlots=new Map();
  function equipmentDrops(){
    var next=new Map(),items=[];
    try{
      var v=UIMgr.inst.GetView(1279);
      if(v && Array.isArray(v.showList))v.showList.forEach(function(slot){
        try{
          var id=Number(slot.simpleIconItem.itemId);
          if(!Number.isSafeInteger(id)||id<=0)return;
          var label=String(slot.numTxt.text),key=id+':'+label;
          next.set(slot,key);
          if(previousDropSlots.get(slot)===key)return;
          var cfg=gameConfig().inst.GetKey(configTable.item_common,id);
          if(!cfg || cfg.item_type!=='equip')return;
          var qty=/^[x×](\d+)$/.exec(label);
          if(!qty || !(+qty[1]>0) || +qty[1]>9999)return;
          var attr=cfg.outfit_attr && gameConfig().inst.GetKey(configTable.outfits_attr,cfg.outfit_attr);
          var flash=cfg.shinny || (attr && attr.is_flash);
          var mode='other';
          if(typeof party!=='undefined' && party && party.active){
            var a=party.active,tm=TeamModel.inst,t=tm.MyTeamInfo;
            if(t && a.id===String(t.team_id) && a.leader===String(t.leader_id)){
              if(a.host && tm.ImLeader)mode='host';
              else if(!a.host && partySync(t))mode='follow';
            }
          }
          var at=Date.now();
          items.push({item:id,name:String(slot.itemNameTxt.text||'').slice(0,60),count:+qty[1],
            quality:Number.isInteger(cfg.quality)?cfg.quality:-1,
            flash:Number.isInteger(flash)?flash:-1,mode:mode,at:at});
          // Only a new personal drop while following this exact leader is evidence.
          if(mode==='follow' && a.synced && !a.leaving && !a.transfer && !assist.locked)
            a.followDropAt=at/1000;
        }catch(ignore){}
      });
      previousDropSlots=next;
    }catch(ignore){}
    return items;
  }
  // Retry may dismiss 1183 immediately and leave only the loading mask.
  // A missing hero on its own (teleport, party sync, login) is not evidence.
  function networkRetryLoading(dialog){
    var r=assist.networkRetry;
    if(!r)return false;
    assist.networkRetry=null;
    try{
      var age=Date.now()-r.at;
      if(age<0 || assist.locked || assist.lastLogin!==r.login || targeting.enabled ||
         TeamModel.inst.IsInTeam || TeamModel.inst.MyTeamInfo || WildModel.inst.CheckIsWildSync() ||
         CrossTeamModel.inst.CheckIsInCrossTeam() || partyRaidBusy() || typingText())return false;
      if(dialog){
        if(!r.seen && age<5000 && dialog.kind==='network' && dialog.token===r.token)assist.networkRetry=r;
        return false;
      }
      var loc=locationSnapshot(),top=keyboardTopView(),v=top.view;
      if(loc.sceneType!==Scene.SceneType.Wild || loc.ready || loc.heroPos || loc.gameTime!=null || loc.dungeonId)return false;
      if(!v || v!==UIMgr.inst.GetView(1112) || (v.viewName || v.viewVo && v.viewVo.name)!=='SimpleLoadingView'){
        if(!r.seen && age<5000 && !v && !top.reason)assist.networkRetry=r;
        return false;
      }
      r.seen=true;assist.networkRetry=r;
      return true;
    }catch(e){return false;}
  }
  function assistStatus(){
    popupObserve();
    assistListen();assistScan();
    var d=assistDialog();
    return {version:1,noKeyBossExits:noKeyBossExits,popupHandlingVersion:2,areaBossVersion:2,popupSession:assist.session,popupDropped:popupRecorder.dropped,popupEvents:popupBatch(),packets:assistPacketRecords(),session:assist.session,confirmations:assist.confirmations,replacedEvents:assist.replacedEvents,locked:assist.locked,claimed:assist.claimed,queued:assist.packets.filter(function(p){return ['new','pending'].indexOf(p.state)>=0;}).length,
      networkLoading:networkRetryLoading(d),
      dialog:d ? {id:d.id,token:d.token,kind:d.kind,canConfirm:d.canConfirm} : null};
  }
  function assistPacket(){
    if(typeof ChatModel==='undefined' || typeof RedPacketVo==='undefined' || typeof PlayerModel==='undefined' || !PlayerModel.inst.role)return;
    var now=Date.now();if(!assist.fastEnabled && now-assist.lastAction<3000)return;
    for(var i=0;i<assist.packets.length;i++){
      var p=assist.packets[i];if(['new','pending'].indexOf(p.state)<0)continue;
      if(p.expires<=Time.GetServerTime()){p.state='expired';continue;}
      if(p.claimAt>now || (p.fast && assist.fastEnabled && p.state==='new'))continue;
      var info=ChatModel.inst.GetRedPacketInfoById(p.id);
      if(info){
        var vo=new RedPacketVo(info),state=vo.GetStatus();
        // The server context must match the original received message.
        if(String(vo.GetRedPacketId())!==String(p.id) || vo.GetChannelId()!==p.channel || String(vo.GetSessionId())!==String(p.session) || vo.GetHongbaoMainId()!==p.type){p.state='mismatch';continue;}
        if(state===1){if(p.attempts>0)assist.claimed++;p.state='claimed';continue;}
        if(state===2 || state===3){p.state='finished';continue;}
        var cfg=ChatModel.inst.GetHongbaoMainCfg(p.type);
        if(!cfg || !Array.isArray(cfg.hongbao_channel) || cfg.hongbao_channel.indexOf(p.channel)<0 || !ChatModel.inst.CheckRedPacketCanGrab(p.type,false)){p.state='restricted';continue;}
        // Never resubmit an uncertain grant; query until acknowledged or expired.
        if(state===0 && p.attempts===0 && !assist.attempted[p.key]){
          assist.attempted[p.key]=p.expires;p.attempts=1;p.sent=now;p.state='pending';assist.lastAction=now;
          ChatModel.inst.GrabRedPacket(p.id,p.channel,p.session,p.type);return;
        }
      }
      if(now-p.checked>=10000){p.checked=now;assist.lastAction=now;ChatModel.inst.RequestRedPacketInfo(p.id);return;}
    }
  }
  function handleKnownPopup(m){
    if(assistDialog() || Date.now()-popupLastAction<3000)return;
    popupObserve();
    var ids=[1023];
    for(var i=0;i<ids.length;i++){
      var id=ids[i],enabled=id===1023 ? m.idleReward===true : m.rewardNotice===true;
      if(!enabled)continue;
      var v=UIMgr.inst.GetView(id),p=popupRecorder.active[id];
      if(!v || !p || p.view!==v || !v.gameObject || !v.gameObject.visible || v.gameObject.destroyed || Date.now()-p.openedAt<2000 || popupAttempts[p.occurrence])continue;
      var name=v.viewVo && v.viewVo.name;
      if(name!==(id===1023 ? 'WildIdleRewardView' : 'NotifyItemGainView'))continue;
      var action;
      if(id===1023){
        var btn=v.rewardReceiveBtn;
        if(!btn || btn.visible===false || btn.disabled===true || btn.mouseEnabled===false || typeof v.OnrewardReceiveBtnClick!=='function')continue;
        if(typeof WildIdleModel==='undefined' || !WildIdleModel.inst || !Array.isArray(WildIdleModel.inst.incomeInfo) || WildIdleModel.inst.incomeInfo.length===0)continue;
        action='OnrewardReceiveBtnClick';
      }else{
        if(!Array.isArray(v.gainItems) || !v.gainItems.length || typeof v.Close!=='function')continue;
        action='Close';
      }
      // One attempt per visible occurrence; never repeatedly claim on uncertain acknowledgement.
      popupAttempts[p.occurrence]=true;popupLastAction=Date.now();
      var result='已触发原有处理，等待游戏确认';
      try{v[action]();}catch(e){result='处理失败，保留弹窗等待人工检查';}
      popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:p.occurrence,phase:'handled',capturedAt:Date.now(),viewId:id,viewName:p.info.viewName,title:p.info.title,body:p.info.body,data:{action:action,result:result,rule:id===1023 ? 'idleReward' : 'rewardNotice',confirmation:'Only a later close event confirms dismissal; no award amount inferred'}});
      return;
    }
  }
  function commonBackgroundClose(v){
    var sub=v && v.commonBg1SubView,btn=sub && sub.closeBtn,label=sub && sub.guanbiTxt;
    if(typeof CommonBg1SubView==='undefined' || !sub || sub.baseView!==v || sub.OncloseBtnClick!==CommonBg1SubView.prototype.OncloseBtnClick)return null;
    if(!btn || btn.visible===false || btn.disabled===true || btn.mouseEnabled===false || (sub.gameObject && sub.gameObject.visible===false))return null;
    var text=label && label.text;
    if(text!==L('com_close_windows') && text!=='点击空白处关闭')return null;
    return sub;
  }
  function handleBlankPopup(m){
    if(m.blankClose!==true || assist.locked || assistDialog() || Date.now()-popupLastAction<3000)return;
    var adapt=typeof UIAdaptMgr!=='undefined' && UIAdaptMgr.inst,v=adapt && adapt.maskView,sub=null,action='UIAdaptMgr._OnMaskClick';
    var candidates=[],map=UIMgr.inst._openViews;
    function add(view){if(view && view.gameObject && view.gameObject.visible && !view.gameObject.destroyed && commonBackgroundClose(view) && candidates.indexOf(view)<0)candidates.push(view);}
    if(map && map.forEach)map.forEach(add);add(UIMgr.inst.GetView(1017));add(UIMgr.inst.GetView(1276));
    if(candidates.length===1){
      var c=candidates[0];
      if(!v || v===c || !v.gameObject || !v.gameObject.visible || (Number.isFinite(c.layerOrder) && Number.isFinite(v.layerOrder) && c.layerOrder>v.layerOrder) || (c.gameObject.parent && c.gameObject.parent===v.gameObject.parent && c.gameObject.parent.getChildIndex(c.gameObject)>c.gameObject.parent.getChildIndex(v.gameObject))){v=c;sub=commonBackgroundClose(c);action='CommonBg1SubView.OncloseBtnClick';}
    }
    var cfg=v && v.viewVo;
    if(!cfg || cfg.id===1023 || (cfg.id===1276 && v.open!==true) || !v.gameObject || !v.gameObject.visible || v.gameObject.destroyed || UIMgr.inst.GetView(cfg.id)!==v)return;
    if(!sub){
      if(cfg.mask!==2 || !adapt || !adapt.closeTipsGo || adapt.closeTipsGo.visible!==true || typeof adapt._OnMaskClick!=='function' || typeof BaseView==='undefined' || typeof BaseView.prototype.OnMaskBgClick!=='function' || v.OnMaskBgClick!==BaseView.prototype.OnMaskBgClick)return;
    }
    popupSnapshot(cfg.id,false);var p=popupRecorder.active[cfg.id],attempt=p && p.occurrence+':blank';
    if(!p || p.view!==v || Date.now()-p.openedAt<2000 || popupAttempts[attempt])return;
    popupAttempts[attempt]=true;popupLastAction=Date.now();var result='已触发游戏空白关闭，等待关闭事件';
    try{if(sub)sub.OncloseBtnClick();else adapt._OnMaskClick();}catch(e){result='空白关闭失败，等待人工检查';}
    popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:p.occurrence,phase:'handled',capturedAt:Date.now(),viewId:Number(cfg.id),viewName:p.info.viewName,title:p.info.title,body:p.info.body,data:{action:action,rule:'blankClose',result:result,mask:cfg.mask||null,confirmation:'Dismissal confirmed only by a later close event'}});
  }
  function handleAreaBossBox(m){
    if(m.areaBossBox!==true || assist.locked || assistDialog() || Date.now()-popupLastAction<3000)return;
    var v=UIMgr.inst.GetView(1276),cfg=v && v.viewVo,d=v && v.data;
    if(!v || !cfg || cfg.name!=='AreaBossResultView' || !d || v.open!==false || !v.gameObject || !v.gameObject.visible || v.gameObject.destroyed)return;
    var owned=targetedAreaBosses[d.ins_id+':'+d.mon_point];
    var routed=owned && owned.areaId===m.huntArea && Date.now()>=owned.at && Date.now()-owned.at<=600000;
    try{requireHuntScene(m.huntArea);}catch(e){return;}
    popupSnapshot(1276,false);var p=popupRecorder.active[1276];
    if(!p || popupAttempts[p.occurrence] || Date.now()-p.openedAt<2000)return;
    var returned=false;
    if(!routed){
      try{returned=typeof partyReturnBox==='function' && partyReturnBox(v,p,m.huntArea);}catch(e){return;}
      if(!returned)return;
    }
    var keyCount=AreaBossModel.inst.GetTodayRewardTimes();
    if(!(keyCount>0))return; // Never use substitute item 3361 or open a purchase page.
    var free=AreaBossModel.inst.GetAreaBossIsNotRewarded(d.ins_id,d.mon_point);
    var btn=free ? v.specialBtn : v.normalBtn,action=free ? 'OnspecialBtnClick' : 'OnnormalBtnClick';
    if(!btn || btn.visible===false || btn.disabled===true || btn.gray===true || typeof v[action]!=='function')return;
    if(returned)party.returnBox=null;
    popupAttempts[p.occurrence]=true;popupLastAction=Date.now();var result=returned?'跟队返回后请求开箱，等待服务器确认':'已通过原有按钮请求开箱，等待服务器确认';
    try{v[action]();}catch(e){result='开箱请求失败，等待人工检查';}
    popupQueue({eventId:assist.session+':popup-event:'+(++popupRecorder.sequence),occurrenceId:p.occurrence,phase:'handled',capturedAt:Date.now(),viewId:1276,viewName:cfg.name,title:p.info.title,body:p.info.body,data:{action:action,rule:'areaBossBox',result:result,keyBefore:keyCount,keyItemId:AreaBossModel.inst.boxKeyItemId,insId:d.ins_id,pointId:d.mon_point,free:free,confirmation:'Request only; award must be confirmed by server Open_Reward_Box event'}});
  }
  function avoidEmptyKeyBoss(m){
    if(m.avoidNoKeyBoss!==true || assist.locked || Date.now()-noKeyExitAt<15000)return;
    if(typeof AreaBossModel==='undefined' || typeof AreaBossMgr==='undefined' || !(AreaBossModel.inst.GetTodayRewardTimes()===0) || !AreaBossMgr.inst.GetIsInAreaBossArea())return;
    try{requireHuntScene(m.huntArea);}catch(e){return;}
    if(navigation && navigation.phase==='leavingNoKey')return;
    // Leave only the regional-boss combat zone. Normal-boss patrol intent is retained.
    suspendHunt();changeOwnedAuto(false);noKeyExitAt=Date.now();
    if(!MapModel.inst.CheckIsCanTransfer())return;
    var rows=MapModel.inst.GetMonsterItemDataListByAreaId(m.huntArea,false,false,true),destination=null;
    for(var i=0;i<rows.length;i++){
      if(rows[i].monsterType===3)continue;
      var pos=new Laya.Vector3();WildMapMgr.inst.GetMapPointByTypeAndId1(rows[i].mapId,'wild_mon',rows[i].pointId,pos);pos.scale(.01,pos);
      var tp=MapTool.GetCommonTpPos(pos.clone());if(tp){destination=tp;break;}
    }
    if(!destination)return; // Keep battle off if no safe ordinary-field destination exists.
    var route={areaId:m.huntArea,bossId:0,insId:0,pointId:0,phase:'leavingNoKey'};navigation=route;
    WildIdleModel.inst.HandleWildTPInfo(destination,1,function(){
      if(navigation!==route)return;
      navigation=null;noKeyBossExits++;
    });
  }
  function assistRun(m){
    popupBatch(m.popupAck);
    if(!m.watchNetworkRetry)assist.networkRetry=null;
    assist.redPacketsEnabled=m.redPackets===true;assist.fastEnabled=assist.redPacketsEnabled && m.fastRedPackets===true;
    var min=m.redPacketDelayMinMs,max=m.redPacketDelayMaxMs;
    if(Number.isInteger(min) && Number.isInteger(max) && min>=0 && min<=max && max<=2147483647){
      assist.packetDelayMin=min;assist.packetDelayMax=max;
    }
    assist.locked=m.locked===true;
    if(assist.locked){
      // Protection owns only assistant navigation/auto mode, never the team's combat state.
      if(navigation || priorAuto!==null){try{var loc=locationSnapshot();suspendHunt();if(loc.kind==='wild')changeOwnedAuto(false);}catch(e){}}
      return assistStatus();
    }
    var d=assistDialog();
    if(m.confirmToken && d && d.token===m.confirmToken && d.canConfirm && d.kind!=='unknown' && assist.confirmedToken!==d.token && Date.now()-(assist.lastConfirm||0)>=10000){
      assist.confirmedToken=d.token;assist.lastConfirm=Date.now();
      var retry=m.watchNetworkRetry && d.kind==='network' && (d.id===1183 || d.id===1137) ?
        {at:Date.now(),login:assist.lastLogin,token:d.token}:null;
      // Execute the view's normal handler, including close/callback bookkeeping.
      if(d.id===1137)d.view.OnrightBtnClick();
      else if(d.view.left1Btn && d.view.left1Btn.visible)d.view.Onleft1BtnClick();
      else d.view.OnrightBtnClick();
      assist.confirmations++;assist.networkRetry=retry;
    }
    avoidEmptyKeyBoss(m);
    handleAreaBossBox(m);
    handleKnownPopup(m);
    handleBlankPopup(m);
    if(m.redPackets===true && !assistDialog()){assistFastPump();assistPacket();}
    return assistStatus();
  }

  // Nearby monster selection uses the same distance gate and handler as a normal click.
  var targeting={enabled:false,autoHighest:false,world:null,scope:0,owned:null,lastSwitch:0,locked:false};
  function targetContext(readOnly){
    var scene=SceneMgr.inst.GetCurSceneType(),battle=CombatMgr.inst.GetBattleBySceneType(scene);
    var data=battle && battle.battleData,world=data && data.world;
    if(!readOnly && world!==targeting.world){targeting.world=world;targeting.scope++;targeting.owned=null;targeting.lastSwitch=0;}
    if((!readOnly && !targeting.enabled) || !world || !battle._fighting || CombatMgr.inst.GetCurRenderSceneType()!==scene || !data.CheckCurHeroCreated() || CombatTPMgr.inst.GetIsTPing())return null;
    var monitor=world.GetGlobalComp(CompEnum.GMonitor),eid=monitor && monitor.GetHeroEid(world.localAgentId),hero=eid && world.GetEntity(eid);
    if(!hero || UtilsInterface.EntityUtils.CheckEntityHasDieTypeTag(hero))return null;
    var transform=hero.Get(RCompEnum.RTransform),controller=world.GetGlobalComp(RCompEnum.GController);
    var radius=gameConfig().inst.GetBattleParam('lock_distance')/100;
    if(!transform || !controller || !Number.isFinite(radius) || radius<=0)return null;
    return {scene:scene,world:world,hero:hero,pos:transform.pos,controller:controller,radius:radius};
  }
  function targetRows(ctx){
    var entities=ctx.world.dataCenter && ctx.world.dataCenter.entities,rows=[];
    if(!entities)return rows;
    var ai=Utils.GetPlayerControlHeroAIComp(ctx.hero),selected=ai && ai.playerSelectedTargetEid;
    Object.keys(entities).forEach(function(k){
      var entity=entities[k];
      if(!entity || [3,6].indexOf(entity.type)<0 || ctx.world.GetEntity(entity.eid)!==entity || UtilsInterface.EntityUtils.CheckEntityHasDieTypeTag(entity))return;
      if(Utils.GetRelationshipWithoutCombat(ctx.hero,entity)!==CType.Relationship.Enemy)return;
      var transform=entity.Get(RCompEnum.RTransform),attr=entity.Get(CompEnum.Attr);
      if(!transform || !attr)return;
      var distance=Utils.CalcDistance(ctx.pos,transform.pos),hp=attr.GetNowHp(true),maxHp=attr.GetMaxHp();
      if(!Number.isFinite(distance) || distance>ctx.radius || !Number.isFinite(hp) || !Number.isFinite(maxHp) || hp<=0 || maxHp<=0)return;
      var cfg=gameConfig().inst.GetKey(configTable.monster_type,entity.cfgId,false);
      rows.push({eid:String(entity.eid),name:cfg ? L(cfg.name) : '怪物',cfgId:entity.cfgId,hp:hp,maxHp:maxHp,distance:distance,
        selected:String(selected)===String(entity.eid),requested:String(ctx.controller.curHeroSelectTargetEid)===String(entity.eid)});
    });
    rows.sort(function(a,b){return b.hp-a.hp || a.distance-b.distance || a.eid.localeCompare(b.eid);});
    return rows;
  }
  function targetRelease(){
    var world=targeting.world,controller=world && world.GetGlobalComp(RCompEnum.GController);
    if(controller && targeting.owned!==null && String(controller.curHeroSelectTargetEid)===String(targeting.owned))ClientStateSyncUtils.ResetLocalHeroAISelectTargetEid(world);
    targeting.owned=null;
  }
  function targetChoose(ctx,eid){
    if(assist.locked || targeting.locked)throw Error('账号保护已暂停集火操作');
    var row=targetRows(ctx).find(function(r){return r.eid===String(eid);});
    if(!row)throw Error('目标已死亡、离开范围或无法选中');
    var entity=ctx.world.GetEntity(Number(row.eid));
    if(!entity || String(entity.eid)!==row.eid)throw Error('目标已经变化');
    EntityClickHelper.OnClickMonster(ctx.hero,entity);
    if(String(ctx.controller.curHeroSelectTargetEid)!==row.eid)throw Error('游戏未接受目标选择');
    targeting.owned=row.eid;targeting.lastSwitch=Date.now();return row;
  }
  function targetStatus(tick){
    var ctx=targetContext(),rows=ctx ? targetRows(ctx) : [];
    if(tick && ctx && targeting.autoHighest && !assist.locked && !targeting.locked){
      var candidates=rows.filter(function(r){return r.name.indexOf('图腾')<0;});
      var excluded=rows.find(function(r){return r.requested && r.name.indexOf('图腾')>=0;});
      if(excluded && excluded.eid===targeting.owned)targetRelease();
      var top=candidates[0],current=candidates.find(function(r){return r.requested;});
      if(top && current && current.hp===top.hp)top=current;
      if(top && !top.requested && Date.now()-targeting.lastSwitch>=800)targetChoose(ctx,top.eid);
      rows=targetRows(ctx);
    }
    return {version:1,enabled:targeting.enabled,autoHighest:targeting.autoHighest,scope:String(targeting.scope),sceneType:ctx ? ctx.scene : null,
      ready:!!ctx,locked:assist.locked || targeting.locked,radius:ctx ? ctx.radius : null,rows:rows};
  }
  function targetDispatch(m){
    if(m.op==='targetMode'){
      targeting.locked=m.locked===true;
      if(m.enabled!==true){targetRelease();targeting.enabled=false;targeting.autoHighest=false;return targetStatus(false);}
      targeting.enabled=true;targeting.autoHighest=m.autoHighest===true;
      return targetStatus(true);
    }
    if(m.op==='targetTick'){targeting.locked=m.locked===true;return targetStatus(true);}
    if(m.op==='targetSelect'){
      var ctx=targetContext();
      if(!ctx || String(m.scope)!==String(targeting.scope))throw Error('场景已变化，请等待列表刷新');
      targetChoose(ctx,m.eid);targeting.autoHighest=false;return targetStatus(false);
    }
  }

  // Public exploration API: no arbitrary evaluation or direct protocol packets.
  var exploreNodes={},exploreRevision=0,exploreAt=0;
  function exploreAllowed(type){
    var name=OutEventModel.inst.GetEventTypeName(type)||'';
    if(/方尖碑|聚魂|神像/.test(name))return false;
    return /采集|宝箱|传送石|怪群|污染/.test(name);
  }
  function exploreMap(m){
    var wild=WildIdleModel.inst,model=OutEventModel.inst;
    var area=Number(m.areaId)||wild.GetCurAreaId(),fields=wild.GetFieldIdsInArea(area);
    if(!fields || !fields.length)throw Error('unknown_area');
    var areas={},cfg=gameConfig().inst.GetCfg(configTable.field);
    cfg.ForEach(function(f){if(!areas[f.area])areas[f.area]={areaId:f.area,name:L(f.area_name_show),unlocked:wild.CheckAreaIsUnlock(f.area)};});
    var rows=fields.map(function(field){
      var ins=wild.GetInsIdByFieldId(field),map=wild.GetMapIdByFieldId(field);
      var events=model.GetOutEventCfgListByInsId(ins).map(function(c){
        var info=model.GetSimpleEventInfo(ins,c.id),live=model.GetOutEventInfoByEventId(c.id),pos=null;
        try {var p=model.GetOutEventPosByEventId(c.id);pos={x:p.x,y:p.y,z:p.z};}catch(e){}
        return {eventId:c.id,type:c.type,typeName:model.GetEventTypeName(c.type),name:L(c.name||c.event_name||c.text||''),conditions:{trigger:c.trigger_limit||null,appearance:c.appear_limit||null,description:c.trigger_limit_desc ? L(c.trigger_limit_desc) : null},
          counted:c.is_count===1,weight:c.finish_pro||1,hidden:c.is_hidden===1,visible:model.CheckOutEventIsCanShowInMap(c,ins),
          status:live ? live.status : info ? info.status : null,observed:!!(live||info),
          done:!!info && info.status===types.outevent_status.got,allowed:exploreAllowed(c.type),position:pos};
      });
      var fog=null;
      if(typeof WarFogMgr!=='undefined'){
        var f=WarFogMgr.inst,known=f.hasInfoFields.has(field),origin=WildMapMgr.inst.MapId2MapPos(map,new Laya.Vector3());
        fog={observed:known,allRevealed:known ? f.IsMapIdAllUnlock(map) : null,division:WarFogMgr.MAP_DIVISION,bitsPerWord:WarFogMgr.FogInfoLength,blockSize:WarFogMgr.BlockSize,
          origin:{x:origin.x,z:origin.z},words:m.includeFog===true && known ? (f.fieldId2FogInfoList.get(field)||[]).slice() : null};
      }
      return {fieldId:field,insId:ins,mapId:map,name:wild.GetFieldNameByFieldId(field),unlocked:wild.CheckFieldIsUnlock(field),fog:fog,
        progress:(function(){var total=0,done=0,observed=true;events.forEach(function(e){if(e.counted && !e.hidden){total+=e.weight;if(e.done)done+=e.weight;if(!e.observed)observed=false;}});return total && observed ? Math.floor(done/total*100) : null;})(),events:events};
    });
    var counts=model.GetAreaOutEventProgress(area,1);
    return {version:1,at:Date.now(),location:locationSnapshot(),areaId:area,areas:Object.keys(areas).map(function(k){return areas[k];}),
      progress:Object.keys(counts).map(function(k){return {type:Number(k),name:model.GetEventTypeName(Number(k)),done:counts[k][0],total:counts[k][1],allowed:exploreAllowed(Number(k))};}),
      fields:rows,excluded:['方尖碑','聚魂匣'],following:model.GetFollowParams() ? model.GetFollowParams().GetUid()||null : null};
  }
  // Scene-scoped activity controls. A world replacement invalidates previous commands.
  var activityWorld=null,activitySerial=0,activityMotion=null,activityRefreshAt=-Infinity,activityEnterAt=-Infinity;
  function activityContext(){
    var loc=locationSnapshot(),ctx=targetContext(true);
    if(!loc.ready || !ctx || !loc.heroPos)throw Error('scene_not_ready');
    if(activityWorld!==ctx.world){activityWorld=ctx.world;activitySerial=Math.max(Date.now(),activitySerial+1);}
    var id=SceneMgr.inst.GetCurInstanceId(),hunt=loc.sceneType===Scene.SceneType.HeroHunting;
    var candidates=(hunt || loc.kind==='wild') && typeof ActivityModel!=='undefined' ?
      ActivityModel.inst.GetOpenedActivitiesByType(59)||[] : [];
    var act=candidates.find(function(a){return a.IsActivityInOpenState() && (!hunt || a.GetInstanceIdList().includes(id));});
    return {loc:loc,ctx:ctx,id:id,hunt:hunt,act:act,scope:[activitySerial,loc.sceneType,id,act?act.GetActivityId():0].join('/')};
  }
  function activityAreas(a){
    var act=a.act;
    if(!act)return [];
    return act.GetInstanceIdList().map(function(id){
      var cfg=act.GetInstanceCfg(id),info=act.GetInstanceRuntimeInfo(id),current=a.hunt && a.id===id;
      var data=current && CombatMgr.inst.GetBattleBySceneType(a.loc.sceneType).battleData;
      var open=act.HasReceivedOpenInstanceList()?act.IsInstanceOpen(id):null;
      return {id:id,name:act.GetInstanceName(id),current:current,open:open,
        canEnter:!!(!current && open && cfg && cfg.map_id>0 && !act.IsFunClose() && !act.IsActivityHeralding() &&
          (!cfg.entry_condition || ConditionTool.CheckEventInCondition(cfg.entry_condition))),
        players:info?info.agentCount:null,counts:data?{special:data.GetHeroHuntingSpecialAliveCount(),normal:data.GetHeroHuntingNormalAliveCount()}:
          info?{special:info.specialMonsterCount,normal:info.normalMonsterCount}:null};
    });
  }
  function activityState(a){
    var ctx=a.ctx,act=a.act,cfg=a.hunt && act && act.GetInstanceCfg(a.id);
    var enemies=targetRows(Object.assign({},ctx,{radius:Infinity})).map(function(row){
      var p=ctx.world.GetEntity(Number(row.eid)).Get(RCompEnum.RTransform).pos;
      row.position={x:p.x,z:p.z};
      row.category=cfg && Object.prototype.hasOwnProperty.call(cfg.special_mon_list||{},row.cfgId)?'special':
        cfg && Object.prototype.hasOwnProperty.call(cfg.normal_mon_list||{},row.cfgId)?'normal':null;
      return row;
    });
    var points=[];
    if(cfg && Array.isArray(cfg.mon_point) && typeof Conf!=='undefined'){
      var base=ctx.world.GetMapId2MapPos(cfg.map_id,new QVector3(0,0,0));
      if(base)(Conf.GetMapWildMonPoints(cfg.map_id)||[]).forEach(function(p){
        if(p.mon_point && cfg.mon_point.includes(p.id))points.push({id:p.id,x:base.x+p.mon_point.x/100,z:base.z+p.mon_point.z/100});
      });
    }
    var state=exploreState();
    return {scope:a.scope,at:state.at,location:a.loc,instanceId:a.id,locked:state.locked,combat:state.combat,
      moving:!!activityMotion,enemies:enemies,spawnPoints:points,areas:activityAreas(a),
      remaining:act && act.HasReceivedOpenInstanceList()?{special:act.GetSpecialRewardRemainCount(),normal:act.GetNormalRewardRemainCount()}:null};
  }
  function activityBlocked(){
    var top=keyboardTopView();
    return assist.locked || targeting.locked || targeting.enabled || typingText() || teamFollowing() || Object.keys(keyboard.pressed).length ||
      top.reason || (top.view && !['MainView','CombatMainView'].includes(top.view.viewName || (top.view.viewVo||{}).name));
  }
  function activityStep(a,m){
    if(a.loc.kind!=='dungeon'||!Number.isFinite(m.x)||!Number.isFinite(m.z)||!Number.isInteger(m.ms)||m.ms<100||m.ms>1500)throw Error('invalid_step');
    var r=RockerMgr.inst,c=a.ctx.controller,p=a.loc.heroPos,dx=m.x-p.x,dz=m.z-p.z;
    if(!c.rightDir||!c.forwardDir||Math.hypot(dx,dz)<0.5||r.IsInControl('move'))throw Error('movement_unavailable');
    var right=dx*c.rightDir.x+dz*c.rightDir.z,forward=dx*c.forwardDir.x+dz*c.forwardDir.z;
    if(!(Math.hypot(right,forward)>0))throw Error('direction_unavailable');
    var angle=270-Math.atan2(right,-forward)*180/Math.PI;
    var start=Date.now(),motion={};activityMotion=motion;
    function release(){
      if(activityMotion!==motion)return;
      activityMotion=null;
      if(r.IsInControl('move') && r.GetAngle('move')===motion.angle){
        r.ResetDirVec('move');r.SetInControl('move',false);
      }
    }
    function tick(){
      try{
        var next=activityContext(),q=next.loc.heroPos;
        if(stopped||next.scope!==a.scope||activityBlocked()||Date.now()-start>=m.ms||
          (m.x-q.x)*dx+(m.z-q.z)*dz<=0||Math.hypot(m.x-q.x,m.z-q.z)<0.7||
          !r.IsInControl('move')||r.GetAngle('move')!==motion.angle)return release();
        setTimeout(tick,40);
      }catch(e){release();}
    }
    try{
      r.UpdateDirVec('move',angle);motion.angle=r.GetAngle('move');r.SetInControl('move',true);
      setTimeout(tick,40);
    }catch(e){release();throw e;}
  }
  function activityDispatch(m){
    var a=activityContext();
    if(m.op==='activityState')return activityState(a);
    if((m.requireDungeon && a.loc.kind!=='dungeon')||a.scope!==m.scope||activityBlocked()||activityMotion||Date.now()-activityEnterAt<3000)throw Error('activity_busy_or_stale');
    if(m.op==='activityStep')activityStep(a,m);
    else if(!a.act)throw Error('activity_unavailable');
    else if(m.op==='activityRefresh'){
      if(Date.now()-activityRefreshAt<5000)throw Error('refresh_throttled');
      activityRefreshAt=Date.now();
      a.act.RequestBaseInfo();
      var ids=a.act.GetOpenInstanceIdList();
      if(ids.length)a.act.RequestInstanceInfo(ids);
    }else if(m.op==='activityEnter'){
      if(!activityAreas(a).some(function(row){return row.id===m.instanceId && row.canEnter;}))throw Error('area_unavailable');
      activityEnterAt=Date.now();a.act.RequestEnterInstance(m.instanceId);
    }else throw Error('unsupported_activity_operation');
    return {requested:true,completed:false,scope:a.scope};
  }
  function exploreState(){
    var loc=locationSnapshot(),scene=SceneMgr.inst.GetCurSceneType(),battle=CombatMgr.inst.GetBattleBySceneType(scene),data=battle && battle.battleData;
    var ctx=targetContext(true),heroAttr=ctx && ctx.hero.Get(CompEnum.Attr),follow=OutEventModel.inst.GetFollowParams();
    var params=follow && follow.GetParams(),pos=follow && follow.GetFollowPos(),single=OutEventSingleRouteModel.inst;
    var board=single.defaultSOE_BB,target=board && board.curTargetOutEventPos;
    var rows=ctx ? targetRows(ctx).map(function(r){var e=ctx.world.GetEntity(Number(r.eid)),t=e && e.Get(RCompEnum.RTransform);r.position=t ? {x:t.pos.x,y:t.pos.y,z:t.pos.z} : null;return r;}) : [];
    return {version:1,at:Date.now(),scriptIdentity:'__CODEX_SCRIPT_ID__',location:loc,
      locked:assist.locked || targeting.locked,nearbyReady:!!ctx,selectionRadius:ctx ? ctx.radius : null,enemies:rows,
      keyboard:keyboardStatus(),
      combat:{auto:data && typeof data.IsHeroAutoUseSkill==='function' ? data.IsHeroAutoUseSkill() : null,
        heroDead:data && typeof data.CheckCurHeroIsDead==='function' ? data.CheckCurHeroIsDead() : null,
        hp:heroAttr ? heroAttr.GetNowHp(true) : null,maxHp:heroAttr ? heroAttr.GetMaxHp() : null},
      navigation:{singleActive:single.IsInSingleOutEventRouting(),eventId:single.singleOutEventRoutingEventId||null,
        target:target ? {x:target.x,y:target.y,z:target.z} : null,wholeActive:OutEventRouteModel.inst.IsInOutEventRouting(),
        follow:follow ? {type:follow.GetFollowType(),uid:follow.GetUid()||null,auto:!!(params && params.isAutoGoTo),position:pos ? {x:pos.x,y:pos.y,z:pos.z} : null} : null}};
  }
  function exploreUI(m){
    var views=[],root=Laya.stage;
    if(typeof UIMgr!=='undefined'){
      var mgr=UIMgr.inst,opened=mgr._openViews;
      if(opened && opened.forEach)opened.forEach(function(v,id){
        if(v && v.gameObject && v.gameObject.visible && !v.gameObject.destroyed)views.push({id:v.viewVo ? v.viewVo.id : Number(id),name:v.viewName||(v.viewVo && v.viewVo.name)||'',order:typeof mgr.GetOpenViewOrder==='function' ? mgr.GetOpenViewOrder(v) : null});
      });
      if(m.viewId!==undefined){var view=mgr.GetView(Number(m.viewId));if(!view || !view.gameObject || !view.gameObject.visible || view.gameObject.destroyed)throw Error('view_not_visible');root=view.gameObject;}
    } else if(m.viewId!==undefined)throw Error('view_not_visible');
    exploreNodes={};exploreRevision++;exploreAt=Date.now();var rows=[],truncated=false;
    function visit(n,parent,depth){
      if(!n || n.destroyed || n.visible===false)return;
      if(typeof Laya.Scene3D==='function' && n instanceof Laya.Scene3D)return;
      if(depth>24){truncated=true;return;}
      if(rows.length>=1500){truncated=true;return;}
      var id=String(rows.length+1),point=null;
      try{var p=n.localToGlobal(new Laya.Point(0,0));point={x:p.x,y:p.y};}catch(e){}
      var text=typeof n.text==='string' ? n.text.slice(0,500) : typeof n.label==='string' ? n.label.slice(0,500) : '';
      rows.push({id:id,parent:parent,name:String(n.name||''),className:n.constructor ? n.constructor.name : '',text:text,
        x:point ? point.x : null,y:point ? point.y : null,width:n.width||0,height:n.height||0,mouseEnabled:n.mouseEnabled===true,hasClick:typeof n.hasListener==='function' && n.hasListener(Laya.Event.CLICK),disabled:n.disabled===true});
      exploreNodes[id]=n;
      var children=n._children||[];for(var i=0;i<children.length;i++)visit(children[i],id,depth+1);
    }
    visit(root,null,0);
    return {version:1,revision:exploreRevision,at:exploreAt,width:Laya.stage.width,height:Laya.stage.height,truncated:truncated,viewId:m.viewId===undefined ? null : Number(m.viewId),views:views,nodes:rows};
  }
  function exploreEventConfig(id){
    if(!Number.isInteger(id)||id<=0)throw Error('invalid_event_id');
    var c=gameConfig().inst.GetKey(configTable.outevent,id);
    if(!c)throw Error('unknown_event');
    return c;
  }
  function exploreInteractiveType(c){return [1,6,7,13,14,16,17,19,23,29].indexOf(c.type)>=0 && !/方尖碑|聚魂/.test(OutEventModel.inst.GetEventTypeName(c.type)||'');}
  function exploreModal(){
    var result=null,opened=UIMgr.inst._openViews;
    if(opened&&opened.forEach)opened.forEach(function(v,id){
      if(!v||!v.gameObject||!v.gameObject.visible||v.gameObject.destroyed)return;
      var name=v.viewName||(v.viewVo&&v.viewVo.name)||'';
      if(['NotifyMsgView','NotifyLongMsgView','NotifyScoreUpView','DropItemNotifyView','NotifyTaskUpView'].indexOf(name)>=0)return;
      if(typeof UIMgr.inst.GetOpenViewOrder==='function'&&UIMgr.inst.GetOpenViewOrder(v)>=80000)result={id:v.viewVo?v.viewVo.id:Number(id),name:name};
    });
    return result;
  }
  function exploreDistance(a,b){return a&&b?Math.hypot(a.x-b.x,a.z-b.z):null;}
  // The native pollution gauge belongs to the event. Nearby training dummies
  // and objects attached to other points must never be counted or followed.
  function pollutionState(c,heroPos){
    if(c.type!==23)return null;
    var model=OutEventModel.inst,objects=[],total=null,cleared=null;
    if(typeof model.GetTotalSceneObjNum==='function'&&typeof model.GetRotEventSceneObjProgress==='function'){
      total=model.GetTotalSceneObjNum(c.id);
      cleared=model.GetRotEventSceneObjProgress(c.id);
    }
    if(heroPos&&typeof CompEnum!=='undefined'&&CompEnum.GSceneObjects!==undefined){
      var ctx=targetContext(true),world=ctx&&ctx.world;
      var group=world&&world.GetGlobalComp(CompEnum.GSceneObjects);
      var points=group&&group.GetPointMapByInstanceId(c.ins_id);
      if(points&&typeof model.GetAttachAreaEventId==='function')points.forEach(function(ids,point){
        if(model.GetAttachAreaEventId(c.ins_id,point)!==c.id)return;
        ids.forEach(function(id){
          var entity=world.GetEntity(id);
          if(!entity||entity.type!==10||UtilsInterface.EntityUtils.CheckEntityHasDieTypeTag(entity))return;
          var transform=entity.Get(RCompEnum.RTransform),pos=transform&&transform.pos;
          if(pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.z))
            objects.push({id:String(id),position:{x:pos.x,z:pos.z},distance:exploreDistance(heroPos,pos)});
        });
      });
    }
    return {total:total,cleared:cleared,ready:total>0&&cleared===total,objects:objects.sort(function(a,b){return a.distance-b.distance;})};
  }
  function exploreEvent(m){
    var c=exploreEventConfig(m.eventId),model=OutEventModel.inst,wild=WildIdleModel.inst;
    var info=model.GetSimpleEventInfo(c.ins_id,c.id),live=model.GetOutEventInfoByEventId(c.id),status=live?live.status:info?info.status:null;
    var p=model.GetOutEventPosByEventId(c.id),loc=locationSnapshot(),field=wild.GetFieldIdByInsId(c.ins_id),heroPos=loc.ready&&loc.kind==='wild'?loc.heroPos:null;
    var uid=typeof model.GetCurDynShowOutEventUID==='function'?model.GetCurDynShowOutEventUID():null;
    var entity=uid!=null&&typeof OutEventEntityMgr!=='undefined'?OutEventEntityMgr.inst.GetOutEventEntity(uid):null;
    var matched=!!(entity&&entity.outEventCfg&&entity.outEventCfg.id===c.id),hud=matched&&typeof entity.GetHud==='function'?entity.GetHud():null;
    var pollution=pollutionState(c,heroPos),modal=exploreModal(),reason=null,done=!!info&&info.status===types.outevent_status.got;
    if(!exploreInteractiveType(c))reason='event_not_authorized';
    else if(!wild.CheckFieldIsUnlock(field))reason='field_locked';
    else if(done)reason='event_already_done';
    else if(!info&&!live)reason='event_unobserved';
    else if(assist.locked||targeting.locked)reason='account_locked';
    else if(!loc.ready||loc.kind!=='wild')reason='scene_not_ready';
    else if(modal)reason='modal_open';
    else if(!matched)reason='dynamic_target_mismatch';
    else if(exploreDistance(loc.heroPos,p)===null||exploreDistance(loc.heroPos,p)>15)reason='target_out_of_range';
    else if(!hud||typeof hud.TriggerFunc!=='function')reason='native_interaction_unavailable';
    else if(pollution&&!pollution.ready)reason='pollution_objects_pending';
    else if(status===types.outevent_status.unable)reason='prerequisite_unmet';
    else if(typeof WildModel!=='undefined'&&WildModel.inst.CheckWildSyncMemberOperateForbid(false))reason='party_operation_forbidden';
    else if(typeof OutEventGeneralModel!=='undefined'&&OutEventGeneralModel.inst.CheckIsAnyOutEventInteract())reason='interaction_in_progress';
    else if(typeof hud.CheckRangeHasMonster==='function'&&hud.CheckRangeHasMonster())reason='nearby_enemies';
    else {var battle=CombatMgr.inst.GetHightestPriorityBattle();if(battle&&battle.battleData&&battle.battleData.CheckCurHeroIsDead())reason='hero_dead';}
    var route=OutEventSingleRouteModel.inst,barriers=[];
    model.GetOutEventCfgListByInsId(c.ins_id).forEach(function(b){
      if([7,13,23].indexOf(b.type)<0||b.id===c.id)return;
      var info=model.GetSimpleEventInfo(b.ins_id,b.id);if(!info||info.status===types.outevent_status.got)return;
      var bp=model.GetOutEventPosByEventId(b.id);
      barriers.push({eventId:b.id,type:b.type,status:info.status,distanceToHero:exploreDistance(heroPos,bp),position:{x:bp.x,z:bp.z},condition:b.trigger_limit||null});
    });
    return {version:1,at:Date.now(),eventId:c.id,fieldId:field,type:c.type,typeName:model.GetEventTypeName(c.type),
      position:{x:p.x,y:p.y,z:p.z},location:loc,distance:exploreDistance(heroPos,p),observed:!!(info||live),status:status,done:done,
      pollution:pollution,authorized:exploreInteractiveType(c),conditions:{trigger:c.trigger_limit||null,description:c.trigger_limit_desc?L(c.trigger_limit_desc):null},
      route:{active:route.IsInSingleOutEventRouting(),eventId:route.singleOutEventRoutingEventId||null,targetWalkable:heroPos?MapPathMgr.inst.CheckIsMapReachable(p.x,p.z):null,candidateBarriers:barriers},
      interaction:{canInteract:reason===null,reason:reason,dynamicUid:uid,dynamicEventId:entity&&entity.outEventCfg?entity.outEventCfg.id:null,modal:modal}};
  }
  function exploreTeleports(m){
    var area=m.areaId,targetConfig=m.eventId===undefined?null:exploreEventConfig(m.eventId);
    if(targetConfig){var targetArea=WildIdleModel.inst.GetAreaIdByFieldId(WildIdleModel.inst.GetFieldIdByInsId(targetConfig.ins_id));if(area!==undefined&&Number(area)!==targetArea)throw Error('target_area_mismatch');area=targetArea;}
    var map=exploreMap({areaId:area}),target=targetConfig?OutEventModel.inst.GetOutEventPosByEventId(targetConfig.id):map.location.ready&&map.location.kind==='wild'?map.location.heroPos:null;
    if(!target)throw Error('scene_not_ready');
    var nativeCost=typeof MapTool!=='undefined'&&typeof MapTool.CalcNoSqrtPathDistance==='function';
    var rows=[];
    map.fields.forEach(function(f){if(!f.unlocked)return;f.events.forEach(function(e){
      if(e.type!==16||!e.observed||!e.done||!e.position)return;
      var can=typeof OutEventModel.inst.CheckIsCanTransfer==='function'&&OutEventModel.inst.CheckIsCanTransfer(e.eventId);
      var cost=nativeCost?MapTool.CalcNoSqrtPathDistance(new Laya.Vector3(target.x,0,target.z),new Laya.Vector3(e.position.x,0,e.position.z)):Math.pow(exploreDistance(target,e.position),2);
      rows.push({eventId:e.eventId,fieldId:f.fieldId,position:e.position,canTransfer:can,distanceToTarget:exploreDistance(target,e.position),pathCost:Number.isFinite(cost)?cost:null});
    });});
    rows.sort(function(a,b){return Number(b.canTransfer)-Number(a.canTransfer)||(a.pathCost===null?Infinity:a.pathCost)-(b.pathCost===null?Infinity:b.pathCost);});
    return {version:1,areaId:map.areaId,target:{x:target.x,z:target.z},costMetric:nativeCost?'native_path_cost':'euclidean_squared',teleports:rows,nearest:rows.find(function(r){return r.canTransfer;})||null};
  }
  function exploreDispatch(m){
    if(m.op==='exploreMap')return exploreMap(m);
    if(m.op==='exploreUI')return exploreUI(m);
    if(m.op==='exploreState')return exploreState();
    if(m.op==='exploreEvent')return exploreEvent(m);
    if(m.op==='exploreTeleports')return exploreTeleports(m);
    if(m.op==='exploreRender'){
      var stage=Laya.stage,w=Math.ceil(stage.width),h=Math.ceil(stage.height),data=null;
      if(!(w>0&&h>0&&w*h<=5000000))throw Error('render_size_unsupported');
      if(typeof stage.drawToCanvasForConch==='function')data=stage.drawToCanvasForConch(w,h,0,0,null,'jpg',65);
      if(!data)throw Error('render_unavailable');
      if(data.length>850000)throw Error('render_too_large');
      return {at:Date.now(),width:w,height:h,dataURL:data};
    }
    if(assist.locked || targeting.locked)throw Error('account_locked');
    if(m.op==='exploreStop'){OutEventSingleRouteModel.inst.QuitSingleOutEventRouting();OutEventRouteModel.inst.QuitOutEventRouting();OutEventModel.inst.StopWholeMapOutEventFollow();OutEventModel.inst.StopHideMapOutEventFollow();return dispatch({op:'stop'});}
    requireHuntScene(WildIdleModel.inst.GetCurAreaId());
    if(m.op==='exploreInteract'){
      var event=exploreEvent(m);
      if(!event.interaction.canInteract)throw Error(event.interaction.reason);
      // Use the same entity HUD handler as the native magnifier. No packets or status writes.
      var entity=OutEventEntityMgr.inst.GetOutEventEntity(event.interaction.dynamicUid);
      if(!entity||!entity.outEventCfg||entity.outEventCfg.id!==m.eventId)throw Error('dynamic_target_mismatch');
      var accepted=entity.GetHud().TriggerFunc();
      return {requested:accepted!==false,eventId:m.eventId,completed:false};
    }
    if(m.op==='exploreTeleport'){
      var c=exploreEventConfig(m.eventId),model=OutEventModel.inst,field=WildIdleModel.inst.GetFieldIdByInsId(c.ins_id);
      if(c.type!==16)throw Error('teleport_stone_required');
      if(!WildIdleModel.inst.CheckFieldIsUnlock(field))throw Error('field_locked');
      var info=model.GetSimpleEventInfo(c.ins_id,c.id);
      if(!info||info.status!==types.outevent_status.got||!model.CheckIsCanTransfer(c.id))throw Error('teleport_not_activated');
      if(exploreModal())throw Error('modal_open');
      if(typeof MapModel==='undefined'||!MapModel.inst.CheckIsCanTransfer())throw Error('native_teleport_forbidden');
      var p=model.GetOutEventPosByEventId(c.id),pos=new Laya.Vector3(p.x,p.y,p.z),nativePos=MapTool.GetCommonTpPos(pos);
      if(!nativePos||exploreDistance(nativePos,pos)>1)throw Error('native_teleport_target_mismatch');
      model.StopWholeMapOutEventFollow();model.StopHideMapOutEventFollow();
      MapModel.inst.TransferToPos({pos:pos});
      return {requested:true,eventId:c.id,target:{x:pos.x,z:pos.z},completed:false};
    }
    if(m.op==='exploreClick'){
      if(m.revision!==exploreRevision || Date.now()-exploreAt>10000)throw Error('stale_ui_snapshot');
      var n=exploreNodes[String(m.nodeId)];
      if(!n || n.destroyed || !n.mouseEnabled || n.disabled || !n.parent)throw Error('node_not_clickable');
      var parent=n;
      while(parent){if(parent.visible===false || parent.destroyed)throw Error('node_not_visible');parent=parent.parent;}
      if(typeof KButton!=='undefined' && n instanceof KButton){
        if(n.isClickCoolDown)throw Error('button_cooldown');
        var down=new Laya.Event();down.setTo(Laya.Event.MOUSE_DOWN,n,n);n.event(Laya.Event.MOUSE_DOWN,down);
        var up=new Laya.Event();up.setTo(Laya.Event.MOUSE_UP,n,n);n.event(Laya.Event.MOUSE_UP,up);
      } else {
        var ev=new Laya.Event();ev.setTo(Laya.Event.CLICK,n,n);n.event(Laya.Event.CLICK,ev);
      }
      exploreNodes={};exploreRevision++;
      return {requested:true,nodeId:String(m.nodeId)};
    }
    if(m.op==='exploreFollow'){
      var model=OutEventModel.inst,c=gameConfig().inst.GetKey(configTable.outevent,Number(m.eventId));
      if(!c || !exploreAllowed(c.type))throw Error('event_not_authorized');
      var field=WildIdleModel.inst.GetFieldIdByInsId(c.ins_id);
      if(!WildIdleModel.inst.CheckFieldIsUnlock(field))throw Error('field_locked');
      var info=model.GetSimpleEventInfo(c.ins_id,c.id);
      if(info && info.status===types.outevent_status.got)throw Error('event_already_done');
      if(!model.CheckOutEventIsCanShowInMap(c,c.ins_id))throw Error('event_not_visible');
      model.StopWholeMapOutEventFollow();model.StopHideMapOutEventFollow();
      EventFollowMgr.inst.ShowEventFollowByOutEventId(c.id,false,true,true);
      return {requested:true,eventId:c.id,completed:false};
    }
    if(m.op==='exploreMove'){
      var x=Number(m.x),z=Number(m.z);
      if(!isFinite(x)||!isFinite(z)||typeof m.x!=='number'||typeof m.z!=='number')throw Error('invalid_position');
      if(!MapPathMgr.inst.CheckIsMapReachable(x,z))throw Error('position_unreachable');
      var pos=new Laya.Vector3(x,0,z);
      OutEventModel.inst.StopWholeMapOutEventFollow();OutEventModel.inst.StopHideMapOutEventFollow();
      EventFollowMgr.inst.ShowEventFollowByParams({pos:pos,followType:0,isAutoGoTo:true});
      return {requested:true,target:{x:x,z:z},completed:false};
    }
    throw Error('unsupported_operation');
  }

  // Only the real bag and saved server state, independent of selection and preview windows.
  var magicStoneSync=new WeakMap();
  var magicSelection=null,magicSequence=0,magicSavePending=false,magicEffectPending=false;
  var magicWaiters=new Set();
  function observeMagicStoneBag(){
    if(typeof BagVo==='undefined')return;
    var proto=BagVo.prototype,descriptor=Object.getOwnPropertyDescriptor(proto,'RefreshAll');
    if(!descriptor||typeof descriptor.value!=='function')return;
    var original=descriptor.value;
    descriptor.value=function(cells){
      var observe=this && this.bagType==='magic_stone' && Array.isArray(cells),before=observe ? this.cellMap : null;
      var result=original.apply(this,arguments);
      if(observe && this.cellMap instanceof Map && this.cellMap!==before)magicStoneSync.set(this,this.cellMap);
      return result;
    };
    Object.defineProperty(proto,'RefreshAll',descriptor);
  }
  function magicStoneCfg(table,id){
    return configTable[table] ? gameConfig().inst.GetKey(configTable[table],id,false) : null;
  }
  function magicStoneAffix(cfg,id){
    if(!cfg)return {id:id,known:false};
    var range=typeof getPotentialBouneMinMax==='function' ? getPotentialBouneMinMax(cfg) : null;
    return {id:cfg.id,known:true,type:cfg.type,name:L(cfg.name||''),bonusType:cfg.bonus_type,
      description:cfg.desc ? L(cfg.desc) : null,range:range,
      displayRange:typeof formatPotentialBouneRangeText==='function' ? formatPotentialBouneRangeText(cfg,1) : null,
      bonusValues:cfg.boune_value||null,
      activationCondition:cfg.activation_condition||null};
  }
  function magicStoneItem(item,vo){
    if(!item || !Number.isInteger(item.item_id) || item.item_id<=0)throw Error('invalid_magic_stone_item');
    var id=item.item_id,stone=magicStoneCfg('specialization_magicstone',id),cfg=magicStoneCfg('item_common',id);
    var potentials=item.magic_stone_potential;
    if(potentials!=null && !Array.isArray(potentials))throw Error('invalid_magic_stone_potentials');
    return {itemId:id,count:Number.isInteger(item.item_count) ? item.item_count : null,
      name:cfg && typeof ItemHelper!=='undefined' ? ItemHelper.GetItemName(id) : null,
      quality:cfg ? cfg.quality : null,shape:stone ? stone.shape : null,baseAttributes:stone ? stone.attr_bonus||{} : null,
      binds:item.item_bind==null ? null : item.item_bind,
      locked:vo && typeof vo.CheckIsLock==='function' ? vo.CheckIsLock() : item.lock_tag==null ? null : item.lock_tag===types.misc.yes,
      planReferences:item.magic_stone_plan||null,refinePlan:item.magic_stone_refine_plan==null ? null : item.magic_stone_refine_plan,
      potentialListPresent:potentials!=null,potentials:(potentials||[]).map(function(pot){
        if(!pot || !Number.isInteger(pot.id))throw Error('invalid_magic_stone_potential');
        var affix=magicStoneCfg('magic_stone_potential_affix_pool',pot.id);
        var resolved=affix && Number.isFinite(pot.value) && typeof formatPotentialValueDisplay==='function';
        return {id:pot.id,rawValue:Number.isFinite(pot.value) ? pot.value : null,known:!!affix,name:affix ? L(affix.name||'') : null,
          display:resolved ? formatPotentialValueDisplay(affix,pot,1) : null};
      })};
  }
  function magicStoneInventory(){
    if(typeof BagModel==='undefined' || typeof configTable==='undefined')throw Error('magic_stone_inventory_unavailable');
    if(assist.locked||targeting.locked)throw Error('account_locked');
    var model=BagModel.inst;
    if(!model || typeof model.GetBagVoByBagType!=='function' || typeof model.GetBagItemInfoList!=='function')throw Error('magic_stone_inventory_unavailable');
    var bag=model.GetBagVoByBagType('magic_stone');
    if(!bag || !(bag.cellMap instanceof Map))throw Error('magic_stone_bag_not_loaded');
    var synced=magicStoneSync.get(bag)===bag.cellMap,seen=new Set(),count=0;
    var rows=model.GetBagItemInfoList('magic_stone',true).map(function(entry){
      var vo=entry.itemVo,cell=entry.cellIndex;
      if(!Number.isInteger(cell)||cell<0||seen.has(cell)||!vo||vo.GetItemType()!=='moshi')throw Error('invalid_magic_stone_cell');
      seen.add(cell);
      var item=magicStoneItem(vo.item,vo);
      if(item.count===null||item.count<=0||item.count!==vo.itemCount||item.itemId!==vo.itemId)throw Error('invalid_magic_stone_count');
      count+=item.count;
      return {cellIndex:cell,item:item};
    }).sort(function(a,b){return a.cellIndex-b.cellIndex;});
    var spec=typeof VocationSpecializationModel==='undefined' ? null : VocationSpecializationModel.inst;
    var equipped=null,plans=null;
    if(spec && typeof spec.IsRealRoleMagicStoneLoaded==='function' && spec.IsRealRoleMagicStoneLoaded()){
      var role=spec.GetRoleSystemInfo();
      equipped={activeSchemeId:role.curSchemeId,occupation:role.curSchemeOcc,schemes:role.schemeList.map(function(scheme){
        var info=scheme.magicStoneInfo;
        return {schemeId:scheme.schemeId,suitId:info.suitId||0,slots:info.stoneSlotList.map(function(slot){
          return {slotId:slot.slotId,cellIndex:Number.isInteger(slot.cellIndex) && slot.cellIndex>=0 ? slot.cellIndex : null,
            item:slot.stoneItem || slot.stoneId>0 ? magicStoneItem(slot.stoneItem) : null};
        })};
      })};
    }
    if(spec && typeof spec.IsMagicStonePlanOwnerCurrent==='function' && spec.IsMagicStonePlanOwnerCurrent()){
      plans={activePlan:spec.GetUsedMagicStonePlanNo(),entries:spec.GetMagicStonePlans().map(function(plan){
        return {number:plan.no,name:plan.name||'',suitId:plan.suit_id||0,slots:(plan.stones||[]).map(function(slot){
          return {slotId:slot.key,item:slot.value && slot.value.item_id>0 ? magicStoneItem(slot.value) : null};
        })};
      })};
    }
    var revision=null;magicSelection=null;
    if(synced&&equipped&&plans&&plans.activePlan>0){
      try{revision=rememberMagicSelection(magicStoneContext(true),bag);}catch(e){}
    }
    return {version:1,at:Date.now(),scriptIdentity:'__CODEX_SCRIPT_ID__',revision:revision,bag:{sync:synced ? 'synced' : 'unknown',
      observedCount:count,totalCount:synced ? count : null,cells:rows},equipped:equipped,plans:plans};
  }
  function magicStoneCatalog(){
    if(typeof configTable==='undefined')throw Error('magic_stone_catalog_unavailable');
    function table(key){
      if(!configTable[key])throw Error('magic_stone_table_unavailable: '+key);
      return gameConfig().inst.GetCfg(configTable[key]).GetCfgList();
    }
    return {version:1,scriptIdentity:'__CODEX_SCRIPT_ID__',affixes:table('magic_stone_potential_affix_pool').map(function(cfg){return magicStoneAffix(cfg,cfg.id);}),
      stones:table('specialization_magicstone').map(function(cfg){
        var item=magicStoneCfg('item_common',cfg.id);
        return {id:cfg.id,name:item && typeof ItemHelper!=='undefined' ? ItemHelper.GetItemName(cfg.id) : null,
          quality:item ? item.quality : null,nameType:cfg.name_type||null,shape:cfg.shape,schemes:cfg.specialization_id,
          baseAttributes:cfg.attr_bonus||{},refinePlans:cfg.regular_refine_plan||null,oldStoneRefinePlans:cfg.old_magic_stone_process_plan||null};
      }),
      shapes:table('specialization_magicstone_type').map(function(cfg){return {id:cfg.id,name:L(cfg.quelity_des||'')};}),
      specializations:table('specialization_skill').map(function(cfg){return {id:cfg.id,name:L(cfg.name||''),occupation:cfg.occupation};}),
      combinations:table('specialization_magicstone_combine').map(function(cfg){return {id:cfg.id,shapeCounts:cfg.shape,skillIds:cfg.skill_id};}),
      refinePlans:table('magic_stone_refine').map(function(cfg){
        return {id:cfg.id,ownClassWeights:cfg.own_class_random_affix_weight,crossClassWeights:cfg.cross_class_random_affix_weight,
          normalValueRange:cfg.normal_value_random_range_plan,enhancedValueRange:cfg.enhanced_value_random_range_plan};
      }),
      valueRanges:table('refine_potential_value_range').map(function(cfg){return {id:cfg.id,plan:cfg.plan,range:cfg.value_range,weight:cfg.weight};}),
      resonanceQualityWeights:table('magic_stone_resonance_weight').map(function(cfg){return {id:cfg.id,quality:cfg.magic_stone_quality,weight:cfg.weight};})};
  }
  function readMagicStones(m){
    if(m.section!=null && m.section!=='inventory' && m.section!=='catalog')throw Error('invalid_magic_stone_section');
    return m.section==='catalog' ? magicStoneCatalog() : magicStoneInventory();
  }
  function magicStoneSignature(item){
    if(!item)return null;
    return JSON.stringify([item.item_id,(item.magic_stone_potential||[]).map(function(p){return [p.id,p.value];})]);
  }
  function magicStoneSlots(slots){
    if(!Array.isArray(slots)||slots.length!==5)throw Error('magic_stone_slots_not_loaded');
    var sorted=slots.slice().sort(function(a,b){return a.slotId-b.slotId;});
    if(sorted.some(function(s,i){return s.slotId!==i || (s.stoneId>0 && (!s.stoneItem||s.stoneItem.item_id!==s.stoneId));}))throw Error('magic_stone_slots_not_loaded');
    return sorted;
  }
  function magicStoneContext(needsPlan){
    if(assist.locked||targeting.locked)throw Error('account_locked');
    if(typeof VocationSpecializationModel==='undefined'||typeof PlayerModel==='undefined')throw Error('magic_stone_unavailable');
    var spec=VocationSpecializationModel.inst,player=PlayerModel.inst;
    if(!player||!player.role||!player.role.id||!spec||typeof spec.IsRealRoleMagicStoneLoaded!=='function'||!spec.IsRealRoleMagicStoneLoaded())throw Error('magic_stone_role_not_loaded');
    if(typeof spec.IsPreset!=='function'||spec.IsPreset(true))throw Error('magic_stone_preset_open');
    var role=spec.GetRoleSystemInfo(),active=role&&role.schemeList.find(function(s){return s.schemeId===role.curSchemeId;});
    if(!active||!active.magicStoneInfo)throw Error('magic_stone_role_not_loaded');
    var slots=magicStoneSlots(active.magicStoneInfo.stoneSlotList),plan=0;
    if(needsPlan){
      if(typeof spec.SaveUsedMagicStonePlan!=='function'||typeof spec.IsMagicStonePlanOwnerCurrent!=='function'||!spec.IsMagicStonePlanOwnerCurrent())throw Error('magic_stone_active_plan_not_loaded');
      plan=spec.GetUsedMagicStonePlanNo();
      if(!spec.IsValidMagicStonePlanNo(plan))throw Error('magic_stone_active_plan_not_loaded');
      if(magicStoneSlots(spec.GetCurrentRoleMagicStoneSlots()).some(function(s,i){return magicStoneSignature(s.stoneItem)!==magicStoneSignature(slots[i].stoneItem);}))throw Error('magic_stone_plan_unsynced');
    }
    return {spec:spec,player:player,roleId:String(player.role.id),charIdx:player.curCharIdx,schemeId:active.schemeId,
      plan:plan,suitId:active.magicStoneInfo.suitId||0,slots:slots};
  }
  function sameMagicStoneRole(a,b){
    return a.spec===b.spec&&a.player===b.player&&a.roleId===b.roleId&&a.charIdx===b.charIdx&&a.schemeId===b.schemeId&&a.plan===b.plan;
  }
  function rememberMagicSelection(context,bag){
    var cells=new Map();
    bag.cellMap.forEach(function(vo,i){cells.set(i,magicStoneSignature(vo.item));});
    magicSelection={revision:assist.session+':magic:'+(++magicSequence),at:Date.now(),context:context,bag:bag,
      slots:context.slots.map(function(s){return magicStoneSignature(s.stoneItem);}),cells:cells};
    return magicSelection.revision;
  }
  function waitForMagicStoneEvent(event,milliseconds,timeout,send,read){
    return new Promise(function(resolve,reject){
      var target={},timer,done=false;
      function finish(error,value){
        if(done)return;
        done=true;clearTimeout(timer);magicWaiters.delete(cancel);
        // Remove outside native event dispatch, so other game listeners still see the event.
        setTimeout(function(){EventMgr.RemoveEvent(event,target,receive);},0);
        if(error)reject(error);else resolve(value);
      }
      function cancel(){finish(Error('magic_stone_connection_lost'));}
      function receive(a,b){
        if(done)return;
        try{var value=read(a,b);if(value!==undefined)finish(null,value);}catch(e){finish(e);}
      }
      EventMgr.AddEvent(event,target,receive);magicWaiters.add(cancel);
      timer=setTimeout(function(){finish(Error(timeout));},milliseconds);
      try{send();}catch(e){finish(e);}
    });
  }
  function readMagicStoneEffects(){
    if(magicEffectPending||magicSavePending)throw Error('magic_stone_busy');
    var context=magicStoneContext(false),spec=context.spec;
    if(typeof PlayerControl==='undefined'||typeof PlayerEvent==='undefined'||typeof spec.GetMagicStoneAffixDisplayAttrIds!=='function')throw Error('magic_stone_effects_unavailable');
    var ids=spec.GetMagicStoneAffixDisplayAttrIds(0);
    if(!Array.isArray(ids)||!ids.length)throw Error('magic_stone_effects_unavailable');
    var tag='BossMagicStone_'+Date.now()+'_'+(++magicSequence);
    var before=context.slots.map(function(s){return magicStoneSignature(s.stoneItem);});
    magicEffectPending=true;
    return waitForMagicStoneEvent(PlayerEvent.Update_Role_Attrs,4500,'magic_stone_effects_unconfirmed',function(){
      // Same native read as the 镶嵌效果 panel, with a tag to correlate this reply.
      PlayerControl.inst.role_query_sys_attrs_c2s(ids,tag);
    },function(values,responseTag){
      if(responseTag!==tag)return;
      var now=magicStoneContext(false);
      if(!sameMagicStoneRole(context,now)||context.suitId!==now.suitId||now.slots.some(function(s,i){return magicStoneSignature(s.stoneItem)!==before[i];}))throw Error('magic_stone_loadout_changed');
      var rows=ids.map(function(id){
        var cfg=magicStoneCfg('attri_config',id),has=values&&Object.prototype.hasOwnProperty.call(values,id);
        var attrModel=typeof AttrModel==='undefined' ? null : AttrModel.inst;
        // The native decoder emits an own key with undefined when the explicit row contains only zeroes.
        var raw=has && values[id]===undefined ? 0 : has ? values[id] : null;
        var value=Number.isFinite(raw) ? raw : null;
        return {attrId:id,name:attrModel ? L(attrModel.GetAttrName(id)) : cfg ? L(cfg.show_name||'') : null,
          value:value,display:value===null ? null : attrModel ? String(attrModel.GetFormatAttrValue(id,value)) : String(value)};
      });
      return {version:1,source:'server',at:Date.now(),complete:rows.every(function(r){return r.value!==null;}),
        schemeId:now.schemeId,suitId:now.suitId,attributes:rows};
    }).finally(function(){magicEffectPending=false;});
  }
  function setMagicStoneLoadout(m){
    if(magicSavePending||magicEffectPending)throw Error('magic_stone_busy');
    var context=magicStoneContext(true),spec=context.spec,snapshot=magicSelection;
    var loc=locationSnapshot();
    if(!loc.ready||loc.kind!=='wild'||teamFollowing())throw Error('magic_stone_scene_not_ready');
    if(spec._editingMagicStonePlanNo>0||spec.GetEditingMagicStonePlanInfo(false)||
      (spec.tempPreViewMagicStoneInfo&&spec.tempPreViewMagicStoneInfo.size))throw Error('magic_stone_preview_open');
    if(!snapshot||m.revision!==snapshot.revision||Date.now()-snapshot.at>120000||!sameMagicStoneRole(context,snapshot.context)||
      context.slots.some(function(s,i){return magicStoneSignature(s.stoneItem)!==snapshot.slots[i];}))throw Error('stale_magic_stone_inventory');
    var bag=BagModel.inst.GetBagVoByBagType('magic_stone');
    if(bag!==snapshot.bag||magicStoneSync.get(bag)!==bag.cellMap)throw Error('stale_magic_stone_inventory');
    if(!Array.isArray(m.changes)||!m.changes.length||m.changes.length>5)throw Error('invalid_magic_stone_changes');
    var pickType=types.magic_stone_plan.pick_type;
    var target=context.slots.map(function(s){return {item:s.stoneItem,pick:s.stoneItem ? {key:s.slotId,type:pickType.inlay,idx:s.slotId} : null};});
    var changed=new Set();
    m.changes.forEach(function(change){
      if(!change||!Number.isInteger(change.slotId)||change.slotId<0||change.slotId>=5||changed.has(change.slotId)||
        !Number.isSafeInteger(change.index)||change.index<0)throw Error('invalid_magic_stone_change');
      var key=change.slotId,i=change.index,vo,item,pick;
      changed.add(key);
      if(change.from==='equipped'){
        if(i>=5||!(item=context.slots[i].stoneItem))throw Error('magic_stone_source_empty');
        pick={key:key,type:pickType.inlay,idx:i};
      }else if(change.from==='bag'){
        vo=bag.cellMap.get(i);item=vo&&vo.item;
        if(!item||vo.GetItemType()!=='moshi'||!Number.isInteger(item.item_count)||item.item_count<=0||magicStoneSignature(item)!==snapshot.cells.get(i))throw Error('stale_magic_stone_cell');
        if(spec.GetBagItemCurrentInlayIndex(vo)!=null)throw Error('select_current_stone_by_equipped_slot');
        pick=spec.BuildMagicStonePickFromCellIndex(key,i);
        if(!pick||pick.key!==key||pick.type!==pickType.bag||pick.cell_index!==i)throw Error('magic_stone_source_mismatch');
      }else throw Error('invalid_magic_stone_source');
      target[key]={item:item,pick:pick};
    });
    var names=new Set(),sources=new Set();
    target.forEach(function(entry){
      if(!entry.item)return;
      var id=entry.item.item_id,cfg=magicStoneCfg('specialization_magicstone',id),name=spec.GetMagicStoneNameType(id);
      var source=entry.pick.type+':'+(entry.pick.type===pickType.inlay ? entry.pick.idx : entry.pick.cell_index);
      if(!cfg||!Array.isArray(cfg.specialization_id)||cfg.specialization_id.indexOf(context.schemeId)<0)throw Error('magic_stone_wrong_specialization');
      if(!Number.isFinite(name)||names.has(name)||sources.has(source))throw Error('duplicate_magic_stone');
      names.add(name);sources.add(source);
    });
    var expected=target.map(function(t){return magicStoneSignature(t.item);});
    if(expected.every(function(s,i){return s===snapshot.slots[i];}))return {confirmed:true,changed:false,schemeId:context.schemeId,plan:context.plan,suitId:context.suitId};
    var network=typeof NetNodeMgr!=='undefined' && NetNodeMgr.inst;
    var recent=network&&network.msgSendTimeDict&&network.msgSendTimeDict.get('specialization_save_stone_plan_c2s');
    if(Number.isFinite(recent)&&Date.now()-recent<1000)throw Error('magic_stone_native_save_busy');
    magicSavePending=true;magicSelection=null;
    return waitForMagicStoneEvent(VocationSpecializationEvent.UpdateMagicStonePlanInfo,5500,'magic_stone_save_unconfirmed',function(){
      if(spec.SaveUsedMagicStonePlan(function(picks){
        picks.clear();target.forEach(function(t,i){if(t.pick)picks.set(i,t.pick);});
      },false)!==true)throw Error('magic_stone_save_rejected');
    },function(){
      var now=magicStoneContext(true);
      if(!sameMagicStoneRole(context,now))throw Error('magic_stone_role_changed');
      if(now.slots.some(function(s,i){return magicStoneSignature(s.stoneItem)!==expected[i];}))return;
      return {confirmed:true,changed:true,schemeId:now.schemeId,plan:now.plan,suitId:now.suitId,
        slots:now.slots.map(function(s){return {slotId:s.slotId,item:s.stoneItem ? magicStoneItem(s.stoneItem) : null};})};
    }).finally(function(){magicSavePending=false;});
  }
  // Read the same saved plans and selection used by ArtifactPlanView.
  var idleArtifactName='永恒日常挂机',artifactChanging=false;
  function artifactPlans(){
    var model=typeof ArtifactModel!=='undefined' && ArtifactModel.inst;
    if(!model || typeof model.GetAllPlanIdList!=='function' || typeof model.GetCurPlanId!=='function' ||
       typeof model.GetPlanName!=='function' || typeof model.CheckPlanIsUsing!=='function' || typeof model.IsPreset!=='function')
      return {status:'unsupported',text:'当前游戏不支持读取神器方案'};
    if(model.IsPreset())return {status:'preset',text:'正在编辑预设，保留当前神器方案'};
    var current=model.GetCurPlanId(),ids=model.GetAllPlanIdList();
    if(!Array.isArray(ids) || !ids.includes(current) || !model.CheckPlanIsUsing(current))
      return {status:'waiting',text:'等待神器方案加载'};
    var plans=ids.map(function(id){return {id:id,name:model.GetPlanName(id),active:model.CheckPlanIsUsing(id)};});
    var hits=plans.filter(function(plan){return plan.name===idleArtifactName;});
    var state={currentId:current,plans:plans,targetName:idleArtifactName};
    if(hits.length!==1)return Object.assign(state,{status:hits.length?'duplicate':'missing',
      text:hits.length?'挂机神器方案重名，保留当前方案':'未找到「'+idleArtifactName+'」，保留当前方案'});
    state.targetId=hits[0].id;
    return Object.assign(state,hits[0].active ?
      {status:'active',text:'已在使用「'+idleArtifactName+'」'} :
      {status:'available',text:'可切换到「'+idleArtifactName+'」'});
  }
  function useIdleArtifact(m){
    var state=artifactPlans();
    if(state.status!=='available')return state;
    var top=keyboardTopView(),loc=locationSnapshot(),role=PlayerModel.inst.role;
    if(artifactChanging || !role || !role.id || top.view || top.reason || typingText() ||
       assist.locked || targeting.enabled || targeting.locked || loc.kind!=='wild' || !loc.ready ||
       CombatTPMgr.inst.GetIsTPing() || (m.area!=null && WildIdleModel.inst.GetCurAreaId()!==m.area))
      return {status:'waiting',text:'等待野外场景空闲，暂未切换神器'};
    if(typeof ArtifactControl==='undefined' || typeof ArtifactControl.inst.artifact_change_plan_c2s!=='function' ||
       !Number.isSafeInteger(state.targetId) || state.targetId<1 || state.targetId===state.currentId)
      return {status:'unsupported',text:'神器方案切换不可用'};
    // Same native action as the normal Use button. Never copy a preset or
    // change local selection. Only the game's acknowledgement changes it.
    artifactChanging=true;
    var roleId=role.id;
    return new Promise(function(resolve,reject){
      ArtifactControl.inst.artifact_change_plan_c2s({plan_id:state.targetId});
      function verify(left){
        try{
          if(PlayerModel.inst.role && PlayerModel.inst.role.id===roleId){
            var live=artifactPlans();
            if(live.status==='active' && live.currentId===state.targetId)
              return resolve(Object.assign(live,{status:'changed',text:'已切换并确认「'+idleArtifactName+'」'}));
            if(left>0 && live.status==='available' && live.targetId===state.targetId && live.currentId===state.currentId)
              return setTimeout(function(){verify(left-1);},200);
          }
          resolve({status:'unconfirmed',text:'神器切换未确认，本轮不重复申请'});
        }catch(e){reject(e);}
      }
      verify(20);
    }).finally(function(){artifactChanging=false;});
  }
  // Raid automation. No persistent "done" flag: restarting the game loses background combat.
  var raidSession=null;
  // Only the two native close-only controls from a raid started by this hunt.
  // Never use a generic confirm or ESC fallback on another dialog.
  function raidReturn(p,state,v,ui,now){
    if(p.heldId && !state.holding){
      if(!p.resultUntil)p.resultUntil=now+30;
      if(now>p.resultUntil)p.heldId=null;
    }
    if(!v || !keyboardVisible(v.gameObject))return '';
    if(p.heldId && !state.holding && v===ui.GetView(1197) &&
       typeof RaidHandUpResultView!=='undefined' && v instanceof RaidHandUpResultView){
      var d=v.data,btn=v.lingquBtn,handler=v.OnlingquBtnClick;
      if(!d || !(d.begin_instance>=p.heldId && d.reward_instance>=d.begin_instance) ||
         d.reward_instance!==WildModel.inst.GetCurRaidInstanceId() ||
         !keyboardVisible(btn) || btn.disabled || btn.mouseEnabled===false || (btn.label||btn.text)!=='确定' ||
         handler!==RaidHandUpResultView.prototype.OnlingquBtnClick || typeof handler!=='function' ||
         typeof BaseView==='undefined' || v.Close!==BaseView.prototype.Close ||
         !/^OnlingquBtnClick\s*\(\s*\)\s*\{\s*this\.Close\(\s*\)\s*;?\s*\}$/.test(Function.prototype.toString.call(handler)))return '';
      p.heldId=null;
      v.OnlingquBtnClick();
      return '普通突袭 · 已确认通关结算';
    }
    if(p.portalUntil && now<=p.portalUntil && v===p.portalPage && v===ui.GetView(1077) &&
       typeof WildInstanceView!=='undefined' && v instanceof WildInstanceView){
      var tab=v.dataList && v.instanceScrollView && v.dataList[v.instanceScrollView.selectedIndex];
      if(!tab)return '';
      p.portalUntil=0;p.portalPage=null;
      if((tab.id===625 || tab.id===612) && keyboardDirectBack(v)){
        v.OncloseBtnClick();
        return '突袭 · 已返回野外';
      }
    }
    return '';
  }
  function raidStatus(){
    var w=WildModel.inst,idle=WildIdleModel.inst;
    function progress(hard){
      var cfg=hard?w.GetNextHardRaidInstanceCfg():w.GetNextRaidInstanceCfg();
      var limit=idle.GetTodayMaxOpenLevel(hard),next=cfg && cfg.inst;
      var finished=hard ? w.hardRaidAdventureId && cfg && w.hardRaidAdventureId>=cfg.id :
        w.GetRaidIsLastInstance(w.GetCurRaidInstanceId());
      var eligible=!!(cfg && next>0 && limit>=next && !finished &&
        !(hard?w.NextHardRaidIsLock(cfg.id):w.NextRaidIsLock(cfg.id)));
      return {next:next||null,limit:limit||null,eligible:eligible,id:cfg && cfg.id};
    }
    return {normal:progress(false),hard:progress(true),holding:!!CombatProcessMgr.inst.IsHoldingRaid(),
      scene:SceneMgr.inst.GetCurSceneType(),phase:raidSession && raidSession.active?raidSession.active.phase:'idle'};
  }
  function raidTick(m){
    var now=Time.GetServerTime(),role=String(PlayerModel.inst.role.id);
    // Server reset at 05:00 China time. Always re-read game locks and limits, including after reconnect.
    var day=Math.floor((now+3*3600)/86400);
    if(!raidSession || raidSession.role!==role || raidSession.run!==m.run)
      raidSession={role:role,run:m.run,day:day,retry:{}};
    var p=raidSession,a=p.active;
    if(p.day!==day){p.day=day;p.retry={};p.heldId=null;}
    if(p.portalUntil && now>p.portalUntil){p.portalPage=null;p.portalUntil=0;}
    var state=raidStatus(),scene=state.scene,ui=UIMgr.inst,sc=Scene.SceneType;
    function label(x){return (x.next||'?')+'/'+(x.limit||'?');}
    var summary='普通下一关 '+label(state.normal)+(state.holding?' · 挂起中':'')+' · 困难下一关 '+label(state.hard);
    p.progress=state.holding && state.normal.next && state.normal.limit ?
      (state.normal.next<=state.normal.limit?'普通突袭挂起中 '+label(state.normal):'普通突袭结算中'):'';
    function result(hold,text,event){return {hold:hold,text:text||summary,event:event||''};}
    function finish(reason,delay){
      p.retry[a.kind]={id:a.id,until:now+delay};p.active=null;
      return result(!!(delay<60 && (state.hard.eligible || (!state.holding && state.normal.eligible))),summary,reason);
    }
    var top=keyboardTopView(),v=top.view,tm=TeamModel.inst;
    if(top.reason || assist.locked || targeting.locked || targeting.enabled || typingText() ||
       tm.MyTeamInfo || tm.IsInTeam || WildModel.inst.CheckIsWildSync() || CrossTeamModel.inst.CheckIsInCrossTeam() ||
       (party && (party.active || party.pending || party.returnHome)))return result(false);
    if(!a && scene===sc.Wild && now && (p.heldId || p.portalUntil>=now) &&
       locationSnapshot().ready && !CombatTPMgr.inst.GetIsTPing() && WildIdleModel.inst.GetCurAreaId()===m.area){
      var returned=raidReturn(p,state,v,ui,now);
      if(returned)return result(true,returned,returned);
    }
    if(!a && !state.holding && party && (party.baseline || party.hostRetry>Date.now()/1000))return result(false);
    if(!a){
      if(scene!==sc.Wild || v || !locationSnapshot().ready || CombatTPMgr.inst.GetIsTPing() ||
         WildIdleModel.inst.GetCurAreaId()!==m.area || !CampModel.inst.GetMyCampId() ||
         !now || !role || role==='undefined')return result(false);
      var kind=['normal','hard'].find(function(k){
        var r=p.retry[k],x=state[k];
        return x.eligible && (k!=='normal'||!state.holding) && (!r || r.id!==x.id || now>=r.until);
      });
      if(!kind)return result(false);
      var hard=kind==='hard',target=state[kind];
      suspendHunt();
      p.reviewParty=true;
      a=p.active={kind:kind,hard:hard,phase:'lineup',start:now,id:target.id,
        name:(hard?'困难突袭':'普通突袭')+'第'+target.next+'关'};
      // Same native formation screens used by the trial portal.
      if(hard)ui.OpenView(1340,{autoEnter:false,fromNextLevel:false});
      else ui.OpenView(1224,true);
      return result(true,a.name+' · 等待阵容',a.name+' · 打开阵容');
    }
    var name=a.name,elapsed=now-a.start;
    if(a.phase==='lineup'){
      var view=ui.GetView(a.hard?1340:1224);
      if(elapsed>20)return finish(name+' · 阵容未就绪，稍后重试',300);
      if(!view || view!==v || !keyboardVisible(view.gameObject))return result(true,name+' · 等待阵容');
      if(scene!==sc.Wild || WildIdleModel.inst.GetCurAreaId()!==m.area ||
         !state[a.kind].eligible || state[a.kind].id!==a.id || (!a.hard && state.holding) ||
         (a.hard ? !(view instanceof HardRaidPartnerLineUpView) || view.autoEnter || view.fromNextLevel :
          !(view instanceof RaidPartnerLineUpView) || !view.isNormalRaid || view.isEditorMode))
        return finish(name+' · 场景或阵容变化',60);
      if(a.view && a.view!==view)return finish(name+' · 阵容窗口变化',300);
      a.view=view;
      if(!view.isLineUpInfoPrepared || !view.isAgentInfoPrepared || view.isPreparingLineUp)
        return result(true,name+' · 等待成员数据');
      if(PartnerModel.inst.IsHasCanLineUpMember()){
        // This button switches to "remove all" when full. Never click twice.
        if(!a.filled && keyboardVisible(view.quickLineUpBtn) && !view.quickLineUpBtn.disabled &&
           keyboardVisible(view.quickLineUpBlueImg) && !keyboardVisible(view.quickLineUpRedImg)){
          a.filled=true;view.OnquickLineUpBtnClick();
          return result(true,name+' · 一键上阵',name+' · 一键上阵');
        }
        return result(true,name+' · 等待上阵完成');
      }
      if(!keyboardVisible(view.enterBtn) || view.enterBtn.disabled || !(PartnerModel.inst.GetUpNum()>0))
        return result(true,name+' · 核对阵容');
      a.phase='starting';a.entered=now;view.OnenterBtnClick();
      return result(true,name+' · 等待战斗',name+' · 请求挑战');
    }
    if(!a.hard && state.holding){
      if(scene===sc.Wild && locationSnapshot().ready){
        if(a.confirmed){p.heldId=a.id;p.resultUntil=0;}
        return finish(name+' · 已确认挂起',15);
      }
      if(elapsed<90)return result(true,name+' · 等待返回野外');
    }
    if(scene===(a.hard?sc.HardRaid:sc.Raid)){
      a.battle=true;
      if(!a.hard && elapsed<100 && !a.confirmed){
        var fight=ui.GetView(1170),sub=fight && fight.mainMenuSubView && fight.mainMenuSubView.mainRaidBtnSubView;
        var battle=CombatMgr.inst.GetBattleBySceneType(sc.Raid);
        if(a.prompt && v && v===ui.GetView(1004) && v instanceof NotifySureView &&
           v.args && v.args.content===L('wild_adventure_45') && now-a.prompt<=6 &&
           v.OnrightBtnClick===NotifySureView.prototype.OnrightBtnClick &&
           keyboardVisible(v.rightBtn) && !v.rightBtn.disabled){
          a.confirmed=true;v.OnrightBtnClick();
          return result(true,name+' · 等待挂起回执',name+' · 确认挂起');
        }
        if(!a.prompt && !v && sub && sub instanceof MainRaidBtnSubView && battle && battle.fighting &&
           keyboardVisible(sub.handupBtn) && !sub.handupBtn.disabled &&
           battle.battleData.GetBattleInfo().dungeon_id>=sub.openHandUpBtnInsId){
          a.prompt=now;a.phase='holding';sub.OnhandupBtnClick();
          return result(true,name+' · 正在挂起',name+' · 请求挂起');
        }
      }
      if(elapsed<180)return result(true,name+' · 战斗中');
    }
    if(scene===sc.Wild && a.battle && locationSnapshot().ready){
      var advanced=state[a.kind].id!==a.id;
      if(a.hard && advanced){
        // The game reopens the trial portal on return. Keep polling briefly
        // before party selection, even when ordinary raids are still held.
        p.portalPage=ui.GetView(1077);
        p.portalUntil=p.portalPage ? now+10 : 0;
        var done=finish(name+' · 进度已更新',3);
        done.hold=true;
        return done;
      }
      return finish(name+(advanced?' · 进度已更新':' · 未推进，稍后重试'),advanced?3:300);
    }
    if(elapsed>180 || (!a.battle && now-a.entered>25))return finish(name+' · 未确认完成',300);
    return result(true,name+' · 等待场景同步');
  }
  /* PARTY_MODULE */
  function dispatch(m) {
    if(['activityState','activityStep','activityEnter','activityRefresh'].includes(m.op))return activityDispatch(m);
    if(m.op==='artifactPlans')return artifactPlans();
    if(m.op==='useIdleArtifact')return useIdleArtifact(m);
    if(m.op==='raidStatus')return raidStatus();
    if(m.op==='raidTick')return raidTick(m);
    if(m.op==='partyStatus' || m.op==='partyAction')return partyDiagnostic(m);
    if(m.op==='partyReturnProbe')return partyReturnProbe(m);
    if(m.op==='partyTick' || m.op==='partySyncProbe')return partyTick(m);
    if(m.op==='partyReset'){partyReset();return {reset:true};}
    if(m.op==='readMagicStones')return readMagicStones(m);
    if(m.op==='readMagicStoneEffects')return readMagicStoneEffects();
    if(m.op==='setMagicStoneLoadout')return setMagicStoneLoadout(m);
    if(['exploreMap','exploreUI','exploreState','exploreRender','exploreClick','exploreFollow','exploreMove','exploreStop','exploreEvent','exploreTeleports','exploreTeleport','exploreInteract'].indexOf(m.op)>=0)return exploreDispatch(m);
    if(['targetMode','targetTick','targetSelect'].indexOf(m.op)>=0)return targetDispatch(m);
    if(m.op==='assistStatus')return Object.assign(assistStatus(),{equipmentDrops:equipmentDrops()});
    if(m.op==='assistRun')return assistRun(m);
    if(m.op==='keyboardMode') {
      cancelKeyboardSkill();escapeHeld=false;spaceHeld=false;actionHeld={};
      if(m.enabled===true)installKeyboard();
      clearArrowKeys();keyboard.enabled=m.enabled===true;
      if(keyboard.enabled && m.preserveNavigation!==true){navigation=null;EventFollowMgr.inst.ClearEventFollow();}
      return keyboardStatus();
    }
    if(m.op==='keyboardKeys') {
      if(!keyboard.enabled)throw Error('keyboard_disabled');
      var keys=Array.isArray(m.keys)?m.keys:[];
      var escapeDown=keys.indexOf(27)>=0,spaceDown=keys.indexOf(32)>=0;
      if(escapeDown && !escapeHeld){
        try{keyboard.lastEscape=escapeBack();}catch(e){keyboard.lastEscape={closed:false,reason:'unavailable'};}
        keyboard.lastEscape.at=Date.now();
      }else if(spaceDown && !spaceHeld && !escapeDown){
        try{keyboard.lastAction=keyboardConfirmDungeonExit();}catch(e){keyboard.lastAction={requested:false,reason:'unavailable'};}
        keyboard.lastAction.code=32;keyboard.lastAction.at=Date.now();
      }
      escapeHeld=escapeDown;spaceHeld=spaceDown;
      keyboardActions(keys);
      clearArrowKeys();keyboard.lastNativeAt=Date.now();
      if(!typingText())(Array.isArray(m.keys)?m.keys:[]).forEach(function(code){if([37,38,39,40].indexOf(code)>=0)keyboard.pressed[code]=true;});
      keyboard.eventCount++;keyboard.lastEvent={keys:Object.keys(keyboard.pressed).map(Number),time:Date.now(),source:'native'};
      return keyboardStatus();
    }
    if (m.op === 'list') return snapshot();
    if (m.op === 'location') return locationSnapshot();
    if (m.op === 'suspendHunt') return suspendHunt();
    if (m.op === 'attackMode') {
      requireHuntScene(m.areaId);
      var bd=CombatMgr.inst.GetHightestPriorityBattle();
      if(!bd) throw Error('game_not_ready');
      priorAuto=bd.battleData.IsHeroAutoUseSkill();
      changeOwnedAuto(true);
      return {previousAuto:priorAuto};
    }
    if (m.op === 'refresh') {
      if(!WildIdleModel.inst.GetCurAreaId())throw Error('game_not_ready');
      MapModel.inst.RequestBossReviveInfo(WildIdleModel.inst.GetCurAreaId());
      if(typeof AreaBossControl!=='undefined')AreaBossControl.inst.area_boss_boss_info_c2s({});
      return {requested:true};
    }
    if (m.op === 'goto') {
      requireHuntScene(m.areaId);
      var rows = snapshot().rows;
      var b = rows.find(function (b) { return b.bossId === m.bossId && b.insId === m.insId && b.pointId === m.pointId; });
      if (!b || b.status !== 'ready') throw Error('target_not_confirmed_ready');
      if(b.kind==='areaBoss' && !(b.keyCount>0))throw Error('area_boss_no_key');
      if (WildModel.inst.CheckIsWildSync() && !WildModel.inst.IsWildSyncLeader()) throw Error('not_team_leader');
      if (CombatTPMgr.inst.GetIsTPing()) throw Error('teleport_in_progress');
      if (!MapModel.inst.CheckIsCanTransfer()) throw Error('cannot_transfer');
      var pos = new Laya.Vector3();
      WildMapMgr.inst.GetMapPointByTypeAndId1(b.mapId, 'wild_mon', b.pointId, pos);
      pos.scale(.01, pos);
      var params={pos:pos, iconPath:MapBossIcon[b.kind==='areaBoss' ? 3 : 2], isReachEnd:true, followType:2, uid:b.uid, isAutoGoTo:true};
      var tp=MapTool.GetCommonTpPos(pos.clone());
      if(!tp) throw Error('no_teleport_destination');
      clearOwnedPath();
      navigation={areaId:WildIdleModel.inst.GetCurAreaId(),bossId:b.bossId,insId:b.insId,pointId:b.pointId,phase:'teleport',target:{x:pos.x,y:pos.y,z:pos.z}};
      if(b.kind==='areaBoss')targetedAreaBosses[b.insId+':'+b.pointId]={areaId:WildIdleModel.inst.GetCurAreaId(),at:Date.now()};
      var route=navigation;
      WildIdleModel.inst.HandleWildTPInfo(tp,1,function(){
        if(navigation!==route) return;
        try{requireHuntScene(route.areaId);}catch(e){suspendHunt();return;}
        params.pos=pos;
        beginBossRoute(route,params);
      });
      return {requested:true,target:b};
    }
    if (m.op === 'stop') {
      assist.networkRetry=null;
      if(m.endParty)raidSession=null;
      if(m.endParty && typeof partyReset==='function')partyReset();
      targetedAreaBosses={};
      var inWild=locationSnapshot().kind==='wild';
      suspendHunt();if(inWild)changeOwnedAuto(false);
      return {stopped:true};
    }
    throw Error('unsupported_operation');
  }
  function connect() {
    if (stopped) return;
    try {
      var peer = socket = new WebSocket('__CODEX_WS_URL__');
      peer.onopen=function(){peer.send(JSON.stringify({hello:'yzlm-native-boss-v2',token:'__CODEX_TOKEN__'}));};
      peer.onmessage=function(e){
        var m;
        function fail(err){if(peer.readyState===1)peer.send(JSON.stringify({id:m&&m.id,error:String(err&&err.message||err)}));}
        function reply(result){if(peer.readyState===1)peer.send(JSON.stringify({id:m.id,result:result}));}
        try {
          m=JSON.parse(e.data);var result=dispatch(m);
          if(result&&typeof result.then==='function')result.then(reply).catch(fail);else reply(result);
        }catch(err){fail(err);}
      };
      peer.onclose=function(){
        assist.networkRetry=null;
        if(typeof partyReset==="function")partyReset();
        magicSelection=null;magicWaiters.forEach(function(cancel){cancel();});
        try{targetRelease();}catch(e){}targeting.enabled=false;targeting.autoHighest=false;
        assist.redPacketsEnabled=false;assist.fastEnabled=false;
        keyboard.enabled=false;cancelKeyboardSkill();clearArrowKeys();
        if(priorAuto!==null){try{var inWild=locationSnapshot().kind==='wild';suspendHunt();if(inWild)changeOwnedAuto(false);}catch(e){}priorAuto=null;}
        if(!stopped)setTimeout(connect,3000);
      };
      peer.onerror=function(){};
    } catch(e) { setTimeout(connect,3000); }
  }
  // Some older game scripts lack this model. They keep their existing bridge behavior.
  try{observeMagicStoneBag();}catch(e){}
  setTimeout(connect,1000);
  return true;
})()
