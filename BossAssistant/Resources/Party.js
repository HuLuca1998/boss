// Included inside Runtime's closure. Only the native hunt loop can issue a tick.
// No timer drives actions. Team identity is scoped to one game connection and hunt.
var party=null;
function partyReset(){
  partyDebug=null;
  if(party && party.listen)EventMgr.RemoveEvent(TeamEvent.OnTeamCreateSucc,party,party.createdHandler);
  if(party && party.unwatch)party.unwatch();
  party=null;
}
function partySession(role){
  partyReset();
  var p=party={role:role,bans:new Map(),scores:new Map(),live:[],next:0,failures:0,joins:0,kills:0};
  return p;
}
function partyInfo(){
  try {
    var m=TeamModel.inst;
    return {version:1,batch:true,inTeam:!!m.IsInTeam,leader:!!m.ImLeader,following:!!teamFollowing(),
      compatible:typeof TeamControl.inst.SendRecruit==='function' && typeof m.LeaveTeam==='function' &&
      typeof OutEventModel.inst.UpdateOutEventInfoMap==='function' && typeof WildModel.inst.GetWildSyncLeaderId==='function' &&
      typeof BadWordFilter.CheckOrFilterWords==='function' && TeamDefine.FreeTeamInstType===0 &&
      types.chat.channel.team_recruit===1001 && types.chat.data_type.team_recruit===2};
  } catch(_){return {version:1,compatible:false};}
}
function partyReceive(x){
  if(!party || !x || x.channel_id!==1001 || x.type!==2 || !x.sender)return;
  if(party.live.length>=40)party.live.shift();
  party.live.push({sender:{id:x.sender.id},timestamp:x.timestamp,order:x.order,type:x.type,message:x.message});
}
function partyCandidate(p,c,now){
  var sessions=ChatModel.inst._chatDataMap && ChatModel.inst._chatDataMap.get(types.chat.channel.team_recruit),ads=new Map();
  var me=PlayerModel.inst,level=Number(me.role.level),server=Time.GetServerTime();
  if(!(level>0))return null;
  p.bans.forEach(function(until,key){if(until<=now)p.bans.delete(key);});
  function scan(list){
    if(!Array.isArray(list))return;
    list.slice(-100).forEach(function(x){
      if(!x || (x.channel_id!=null && x.channel_id!==1001) || x.type!==types.chat.data_type.team_recruit || !x.sender || me.IsMySelf(x.sender.id))return;
      var age=server-Number(x.timestamp),parts=String(x.message).split('#'),id=parts[0];
      if(!(age>=0 && age<=c.age) || Number(x.timestamp)<=(p.after||0) || !id || parts.length<7 || parts[1]!==String(TeamDefine.FreeTeamInstType))return;
      var old=ads.get(id);
      if(old && (old.age<age || (old.age===age && old.order>(Number(x.order)||0))))return;
      ads.set(id,{id:id,leader:String(x.sender.id),age:age,stamp:Number(x.timestamp),order:Number(x.order)||0,min:+parts[2],max:+parts[3],count:+parts[4],cap:+parts[5],text:parts.slice(7).join('#')});
    });
  }
  if(sessions)sessions.forEach(scan);
  scan(p.live);
  var choices=[];
  function matches(words,text){return words.split(/[,，、\s]+/).some(function(w){return w && text.indexOf(w)>=0;});}
  ads.forEach(function(ad){
    if(!(ad.min<=level && level<=ad.max && ad.count>=c.members && ad.cap-ad.count>=c.slots))return;
    if(p.bans.has('t'+ad.id)||p.bans.has('l'+ad.leader)||matches(c.exclude,ad.text))return;
    var m=TeamModel.inst,t=m.GetTeamInfoById(ad.id);
    // Recruitment cache entries may be placeholders while the roster loads.
    // Skip only that listing and reconsider it on the next scan.
    if(t && (!t.team_setting || !Array.isArray(t.agent_list) ||
      (t.npc_list!=null && !Array.isArray(t.npc_list))))return;
    if((m._applyTeamList && m.HasApplyThisTeam(ad.id)) || (t && (t.team_setting.need_apply || t.team_setting.instance_type!==TeamDefine.FreeTeamInstType ||
      t.agent_list.length+(t.npc_list||[]).length+c.slots>ad.cap || String(t.leader_id)!==ad.leader)))return;
    if(c.verifiedOnly && !t)return;
    ad.preferred=matches(c.include,ad.text);
    if(c.requireWord && !ad.preferred)return;
    ad.score=c.rank ? p.scores.get(ad.leader)||0 : 0;
    choices.push(ad);
  });
  choices.sort(function(a,b){return a.age-b.age || b.order-a.order || b.preferred-a.preferred || b.score-a.score;});
  if(choices.length)choices[0].ages=choices.map(function(ad){return ad.age;});
  return choices[0];
}
function partySync(t){
  var w=WildModel.inst,m=TeamModel.inst;
  return !!(t && !m.ImLeader && m.MyStatus===types.team.agent_status.follow && teamFollowing() &&
    String(w.GetWildSyncLeaderId())===String(t.leader_id));
}
// Observe the origin on the native update, before the merged map loses agent_id.
function partyWatch(p){
  var model=OutEventModel.inst,old=model.UpdateOutEventInfoMap;
  function watch(data,owner){
    var value=old.apply(this,arguments);
    try {
      var a=p.active,t=TeamModel.inst.MyTeamInfo;
      if(p===party && a && !a.host && t && String(t.team_id)===a.id && String(owner)===a.leader && partySync(t)){
        (data.events||[]).forEach(function(e){a.events.set(e.event_id,e.status);});
      }
    }catch(_){}
    return value;
  }
  model.UpdateOutEventInfoMap=watch;
  p.unwatch=function(){if(model.UpdateOutEventInfoMap===watch)model.UpdateOutEventInfoMap=old;};
}
function partyPollution(a,c,s,selected){
  if(c.pollution===0)return 'off';
  if(!OutEventGeneralModel.inst.CheckIsTeamTypeOutEvent(23))return 'unknown';
  var unknown=false,bad=false,st=types.outevent_status;
  WildIdleModel.inst.GetInsIdsInArea(s.areaId).forEach(function(ins){
    if(c.pollution===2 && ins!==WildIdleModel.inst.GetInsIdByFieldId(s.fieldId))return;
    OutEventModel.inst.GetOutEventCfgListByInsId(ins).forEach(function(e){
      if(e.type!==23)return;
      if(c.pollution===3){
        var point=OutEventBattleModel.inst.GetRotOutEventMonPoint(ins,e.id);
        if(point==null){unknown=true;return;}
        if(selected.indexOf(ins+'-'+point)<0)return;
      }
      var status=a.events.get(e.id);
      if(status==null){unknown=true;return;}
      if(status===st.got)return;
      if(status===st.enable || status===st.unable || (c.strict && status===st.interactive))bad=true;
      else if(status!==st.interactive)unknown=true;
    });
  });
  return bad?'dirty':unknown?'unknown':'clean';
}
function partyFollowDialog(view){
  if(!view || typeof NotifySureView==='undefined' || !(view instanceof NotifySureView) ||
    UIMgr.inst.GetView(1004)!==view || view.OnrightBtnClick!==NotifySureView.prototype.OnrightBtnClick)return false;
  var a=view.args;
  return !!(a && a.content===L('team_061') && a.confirmText===L('team_066') && a.cancelText===L('team_065') &&
    typeof a.confirmFun==='function' && typeof a.cancelFun==='function' && keyboardVisible(view.rightBtn) &&
    !view.rightBtn.disabled && keyboardVisible(view.leftBtn));
}
// The foreground can look like an ordinary wild map while normal raid
// combat is running in the background. Check the game, even for manual raids.
function partyRaidBusy(){
  if(typeof raidSession!=='undefined' && raidSession && raidSession.active)return true;
  if(typeof CombatProcessMgr!=='undefined' && CombatProcessMgr.inst.IsHoldingRaid())return true;
  if(typeof SceneMgr==='undefined' || typeof Scene==='undefined')return false;
  var scene=SceneMgr.inst.GetCurSceneType(),sc=Scene.SceneType;
  return scene===sc.Raid || scene===sc.HardRaid;
}
function partyRecruit(p,a,c,now){
  if(partyRaidBusy())return;
  var m=TeamModel.inst,t=m.MyTeamInfo,limit=m.GetMemberLimitByInstType(TeamDefine.FreeTeamInstType)[1];
  if(!c.publish || !c.host || a.sent>=c.posts || now<a.nextPost || t.agent_list.length+(t.npc_list||[]).length>=limit)return;
  var text=c.ad.trim();
  if(!text || /[#\r\n]/.test(text) || text.length>30){a.note='招募文案无效';return;}
  if(a.checked!==text){
    if(a.checking===text)return;
    a.checking=text;a.checkStarted=now;a.note='检查招募文案';
    // Asynchronous filter only records the verdict. Sending requires a new authorized tick.
    BadWordFilter.CheckOrFilterWords(text,function(blocked){
      if(party!==p || p.active!==a || a.checking!==text)return;
      if(blocked){a.note='招募文案未通过';return;}
      a.checked=text;
    },'2',false);
    return;
  }
  if(m.lastRecruitTime && Time.GetMSTime()-m.lastRecruitTime<gameConfig().inst.GetMisc('team_recruit_time')*1000)return;
  t.team_setting.recruit={msg:text,need_ai:false};
  a.sent++;a.nextPost=now+c.postGap;
  a.note=TeamControl.inst.SendRecruit([types.chat.channel.team_recruit])?'已请求招募':'未发出招募';
}
function partyProgress(a,s,rows,now){
  var pos=s.location.heroPos || s.heroPos;
  if(pos && (!a.pos || a.field!==s.fieldId || Math.hypot(pos.x-a.pos.x,pos.z-a.pos.z)>1)){
    a.pos=pos;a.field=s.fieldId;a.motion=now;
  }
  var ctx=targetContext(true),hp=new Map();
  if(ctx)targetRows(ctx).forEach(function(r){
    if(!rows.some(function(b){return b.bossId===r.cfgId;}))return;
    hp.set(r.eid,r.hp);
    if(a.hp && a.hp.get(r.eid)>r.hp){a.motion=now;a.fight=now;}
  });
  a.hp=hp;
  var gains=0,server=s.serverTime || Time.GetServerTime();
  // Sync-map refreshes can briefly show a previously defeated point as
  // ready. Do not credit it twice or extend the wait for another fight.
  if(!a.cooldownUntil)a.cooldownUntil={};
  // A sync update can mix a fresh normal boss timer with near-expired
  // timers from the same field. Inspect the whole batch before mutating
  // ready, so the result doesn't depend on point order.
  var freshFields=new Set(),shortLimit=60;
  if(!a.shortTimers)a.shortTimers=new Map();
  a.heldShort=a.newShort=0;
  rows.forEach(function(b){
    var key=b.insId+'-'+b.pointId;
    if(b.status==='cooldown' && Number.isFinite(b.cdSeconds) && b.cdSeconds>=4*shortLimit &&
       a.ready.get(key)>=(a.cooldownUntil[key]||0))freshFields.add(b.insId);
  });
  rows.forEach(function(b){
    var key=b.insId+'-'+b.pointId;
    if(b.status==='ready'){
      if(server>=a.shortTimers.get(key))a.shortTimers.delete(key);
      a.ready.set(key,server);return;
    }
    if(b.status!=='cooldown')return;
    var seenAt=a.ready.get(key);
    if(seenAt>=(a.cooldownUntil[key]||0) &&
       Number.isFinite(b.cdSeconds) && b.cdSeconds>0 && b.cdSeconds<=shortLimit &&
       (a.shortTimers.has(key) || freshFields.has(b.insId))){
      if(!a.shortTimers.has(key)){
        a.shortTimers.set(key,server+b.cdSeconds);a.newShort++;
      }
      // Retain the ready observation. The real timer may replace the short
      // one directly without an intervening ready snapshot.
      a.heldShort++;return;
    }
    a.shortTimers.delete(key);
    var changed=a.ready.delete(key);
    if(changed && seenAt<a.cooldownUntil[key]){
      a.repeated=(a.repeated||0)+1;changed=false;
    }
    if(server<a.cooldownUntil[key])return;
    if(Number.isFinite(b.cdSeconds) && b.cdSeconds>0)a.cooldownUntil[key]=server+b.cdSeconds;
    if(changed){gains++;a.completed=a.motion=a.lastKill=now;}
  });
  a.gains+=gains;
  return gains;
}
// A map refresh may show several cooldowns ahead of their actual battles.
// The personal drop ticker and the party loop poll independently. Pair either
// order once, keeping the point count separate from the idle timer.
function partyRewardProgress(a,now,repeated,gained){
  if(gained){a.repeatAt=a.followDropAt=null;return false;}
  if(repeated)a.repeatAt=now;
  var cd=a.repeatAt,drop=a.followDropAt;
  if(!a.gains || !cd || !drop || Math.min(cd,drop)<=Math.max(a.loaded,a.completed||0) ||
     Math.max(cd,drop)>now || now-Math.min(cd,drop)>2)return false;
  a.completed=a.lastKill=Math.max(cd,drop);
  a.motion=Math.max(a.motion,a.completed);
  a.repeatAt=a.followDropAt=null;
  return true;
}
// Refresh replaces each native per-instance record. A delay alone cannot establish freshness.
function partyBaseline(){
  return new Map(WildModel.inst.insId2WildReviveInfoMap||[]);
}
function partyFresh(baseline,rows){
  var current=WildModel.inst.insId2WildReviveInfoMap;
  return !!current && rows.every(function(b){return current.has(b.insId) && current.get(b.insId)!==baseline.get(b.insId);});
}
// This probe must work even when snapshot() throws game_not_ready. Only the
// current hunt may repair its own abandoned sync scene after a leave request.
function partyReturnProbe(m){
  var p=party,a=p && p.active,tm=TeamModel.inst,now=Date.now()/1000;
  var top=keyboardTopView(),sc=Scene.SceneType;
  if(!a || !a.leaving || p.run!==m.run || p.role!==String(PlayerModel.inst.role.id) ||
     tm.MyTeamInfo || tm.IsInTeam!==false || p.pending ||
     SceneMgr.inst.GetCurSceneType()!==sc.WildSync || CrossTeamModel.inst.CheckIsInCrossTeam() ||
     top.reason || top.view || typingText() || assist.locked || targeting.locked || targeting.enabled){
    if(a)a.orphanSince=null;
    return {waiting:false};
  }
  // Do not infer membership from a missing world/hero. Require repeated
  // positive observations of an empty team and a stranded sync scene.
  if(!a.orphanSince || now-a.probeAt>3 || now<a.probeAt)a.orphanSince=now;
  a.probeAt=now;
  var elapsed=Math.floor(now-a.orphanSince),event='';
  if(elapsed>=5 && !a.orphanLogged){
    a.orphanLogged=true;
    event='空队仍在队长场景 · '+(partyRaidBusy()?'突袭中':'无突袭');
  }
  if(elapsed>=5 && !a.returnAttempt && !WildModel.inst.CheckIsWildSync()){
    var own=CombatMgr.inst.GetBattleBySceneType(sc.Wild);
    if(own && own.fighting && own.battleData && own.battleData.world &&
       typeof own.battleData.CheckCurHeroCreated==='function' && own.battleData.CheckCurHeroCreated() &&
       typeof CombatProcess_WildMgr!=='undefined' &&
       typeof CombatProcess_WildMgr.inst.ReturnToWild==='function'){
      a.returnAttempt=true;
      try{
        CombatProcess_WildMgr.inst.ReturnToWild();
        event+=(event?' · ':'')+'请求返回本人地图';
      }catch(_){event='返回本人地图未成功 · 等待重新核验';}
    }
  }
  return {waiting:true,elapsed:elapsed,event:event,restart:elapsed>=20 && !event};
}
// The game can award a regional boss box just after returning from a followed
// team. Keep this receipt separate from goto ownership and consume it once.
function partyReturnBox(view,popup,area){
  var p=party,r=p && p.returnBox,d=view && view.data;
  if(!r || !d || !popup || popup.view!==view || p.active || p.pending || p.returnHome ||
     r.area!==area || p.role!==String(PlayerModel.inst.role.id) ||
     popup.openedAt<r.at || Date.now()-r.at>30000 || Date.now()<r.at ||
     TeamModel.inst.MyTeamInfo || TeamModel.inst.IsInTeam || WildModel.inst.CheckIsWildSync() ||
     CrossTeamModel.inst.CheckIsInCrossTeam() || partyRaidBusy() || typingText() ||
     keyboardTopView().view!==view || WildIdleModel.inst.GetCurFieldId()!==r.field ||
     WildIdleModel.inst.GetInsIdByFieldId(r.field)!==d.ins_id ||
     !r.points.includes(d.ins_id+'-'+d.mon_point))return false;
  return true;
}
function awaitingPartySync(a){
  return !!(a && !a.host && a.clicked && !a.synced && !a.leaving);
}
function partyTick(m){
  var c=m.config,now=Date.now()/1000,tm=TeamModel.inst,t=tm.MyTeamInfo,role=String(PlayerModel.inst.role.id);
  var probe=m.op==='partySyncProbe';
  // A probe must never adopt or reset a session, even after a reconnect.
  if(probe && (!party || party.role!==role || party.run!==m.run || party.pending ||
     !awaitingPartySync(party.active)))return {};
  if(!party || party.role!==role || party.run!==m.run)partySession(role).run=m.run;
  var polling=false,p=party,a=p.active,q=p.pending,top=keyboardTopView(),view=top.view;
  if(probe){
    // No full snapshot here. Only the same managed free team can be left.
    // Recheck the current scene in case it finished loading during the RPC.
    var scene=SceneMgr.inst.GetCurSceneType(),sc=Scene.SceneType;
    if(!c.enabled || c.observe || !partyInfo().compatible || !t || tm.IsInTeam!==true ||
       a.id!==String(t.team_id) || !t.team_setting || t.team_setting.instance_type!==TeamDefine.FreeTeamInstType ||
       (scene!==sc.Wild && scene!==sc.WildSync) || top.reason || typingText() ||
       assist.locked || targeting.locked || targeting.enabled || CrossTeamModel.inst.CheckIsInCrossTeam() || partyRaidBusy()){
      a.syncSince=null;
      var notice=now-(a.lost||a.start)>=c.load && !a.syncBlocked;
      if(notice)a.syncBlocked=true;
      return result('等待跟随 · 场景或队伍暂不可操作',true,notice?'跟随切图待核验 · 场景 '+scene+' · 队伍或操作受限':'');
    }
    if(hasNewLeader() || a.transfer){
      a.transfer=true;
      if(view)return result('队长已切换 · 等待窗口关闭',true);
      return exitOnTransfer();
    }
    if(tm.ImLeader || a.leader!==String(t.leader_id))return result('等待队长身份同步',true);
    var loc=locationSnapshot(),tp=CombatTPMgr.inst.GetIsTPing();
    if(loc.ready && !tp && WildIdleModel.inst.GetCurAreaId()){
      a.syncSince=null;
      return result('等待核验队长地图',true);
    }
    if(a.syncSince==null || now<a.syncAt || now-a.syncAt>3)a.syncSince=now;
    a.syncAt=now;
    var elapsed=Math.floor(now-a.syncSince);
    if(elapsed>=c.load)return leave('跟随切图超时 · '+elapsed+' 秒 · '+(tp?'传送中':'地图未就绪'),c.failedBan,false);
    return result('等待跟随切图 · '+elapsed+' 秒',true);
  }
  if(a)a.syncSince=null;
  if(p.blockingBox!==view)p.blockingBox=null;
  if(p.returnBox){
    if(t || a || q || !c.enabled || c.observe || m.exit || now*1000-p.returnBox.at>30000)p.returnBox=null;
    else p.returnBox.points=p.returnBox.points.filter(function(id){return m.selected.includes(id);});
  }
  function result(text,hold,event){
    var active=p.active;
    var resume=active?JSON.stringify({role:role,run:m.run,area:m.area,id:active.id,leader:active.leader,
      host:active.host,start:active.start,home:active.home,clicked:active.clicked,
      gains:active.gains,completed:active.completed,fight:active.fight,sent:active.sent,cooldownUntil:active.cooldownUntil,
      nextPost:active.nextPost,transfer:active.transfer,leaving:active.leaving,
      joins:p.joins,kills:p.kills}):null;
    return {text:text,hold:!!hold,managed:!!active || !!p.returnHome,event:event||'',joins:p.joins,kills:p.kills,
      leaving:!!(active && active.leaving),awaitingSync:awaitingPartySync(active),
      polling:polling,manual:!!t && !active && !p.pending && !c.observe,resume:resume};
  }
  // A join may disappear before the first team snapshot. The native dialog
  // can outlive membership and then block every later create/join.
  var prior=p.orphanPrompt;
  p.orphanPrompt=null;
  if(!c.enabled || !partyInfo().compatible || assist.locked || targeting.locked || targeting.enabled ||
    CrossTeamModel.inst.CheckIsInCrossTeam() || typingText())return result('组队暂停 · 操作受限',true);
  var s=snapshot(),here=s.areaId===m.area,free=TeamDefine.FreeTeamInstType;
  if(!s.location.ready || s.location.kind!=='wild' || s.isTeleporting)return result('组队等待场景稳定',true);
  var rows=s.rows.filter(function(b){return m.selected.indexOf(b.insId+'-'+b.pointId)>=0;});
  if(c.threshold===0)rows=rows.filter(function(b){return b.status!=='blocked' && (b.kind!=='areaBoss'||b.keyCount>0);});
  var ready=rows.filter(function(b){return b.status==='ready' && (b.kind!=='areaBoss'||b.keyCount>0);});
  var normal=rows.filter(function(b){return b.kind==='normal';});
  var done=normal.length>0 && normal.every(function(b){return b.status==='cooldown';}) &&
    !ready.length && !rows.some(function(b){return b.status==='unknown';});
  if(c.observe){
    var ad=!t && c.join && done ? partyCandidate(p,c,now):null;
    return result('仅观察 · '+(t?(tm.ImLeader?'队长':partySync(t)?'已跟随':'未跟随'):ready.length?'可打 '+ready.length+' 个':ad?'有匹配自由队':'等待匹配'),!!t && !tm.ImLeader);
  }
  // The assistant retains this receipt in memory only during one hunt.
  // Never adopt a team just because the game says we are following.
  if(!p.checkedResume && !a && !q && m.resume){
    var saved=null;
    try{saved=JSON.parse(m.resume);}catch(ignore){}
    // A restart can finish an already requested departure. Check the
    // personal cooldowns before allowing any new join or raid.
    if(saved && saved.leaving && saved.role===role && saved.run===m.run && saved.area===m.area &&
       !t && !tm.IsInTeam && !WildModel.inst.CheckIsWildSync()){
      p.checkedResume=true;p.joins=saved.joins;p.kills=saved.kills;
      p.after=Time.GetServerTime();p.next=now+c.gap;p.returnAt=now;p.baseline=partyBaseline();
      if(!here && !saved.host && saved.clicked)p.returnHome={start:now,next:now,attempts:0};
      else MapModel.inst.RequestBossReviveInfo(m.area);
      return result('重连后复核本人冷却',true,'重连后已确认离队 · 刷新本人地图');
    }
    if(saved && saved.role===role && saved.run===m.run && saved.area===m.area &&
       t && saved.id===String(t.team_id) && t.team_setting && t.team_setting.instance_type===free){
      a=p.active=Object.assign(saved,{events:new Map(),ready:new Map(),motion:now,lastKill:now,lost:now});
      p.joins=saved.joins;p.kills=saved.kills;
      if(!a.host){a.clicked=partySync(t) || (a.clicked && !partyFollowDialog(view));partyWatch(p);}
      if(!hasNewLeader() && !a.transfer && !a.leaving)
        return result('已核对原队伍 · 重新同步',true,'重连后已恢复原队伍');
    }
  }
  p.checkedResume=true;
  if(q){
    if(t){
      p.pending=null;
      if(now>q.deadline || !t.team_setting || t.team_setting.instance_type!==free ||
        (q.host ? q.created!==String(t.team_id) : String(t.team_id)!==q.id))
        return result('队伍变更 · 保留手动队伍',true);
      p.failures=0;p.hostFailures=0;p.hostRetry=0;
      a=p.active={id:String(t.team_id),leader:q.host?role:q.leader,host:q.host,start:now,motion:now,lastKill:now,
        events:new Map(),ready:new Map(),gains:0,sent:0,nextPost:0,note:'',home:q.home};
      if(!a.host){p.joins++;partyWatch(p);}
      if(hasNewLeader())return exitOnTransfer();
      return result(a.host?'已创建自由队':'已入队 · 等待跟随',true,a.host?'创建自由队':'加入自由队');
    }
    if(now<q.deadline)return result(q.host?'等待建队确认':'等待入队确认',true);
    p.pending=null;
    if(q.host){
      p.hostFailures=(p.hostFailures||0)+1;
      var delay=Math.min(60,5*Math.pow(2,Math.min(4,p.hostFailures-1)));
      p.hostRetry=now+delay;
      return result('建队未确认 · 等待重试',true,'建队未确认 · '+delay+' 秒后复核开队');
    }
    else {p.after=Time.GetServerTime();p.bans.set('t'+q.id,now+c.failedBan*60);p.failures++;p.next=now+(p.failures>=c.failures?c.rest:c.gap);}
    return result('组队未确认 · 重新检查',true,'组队未确认');
  }
  if(!t && !a && ('IsInTeam' in tm) && !tm.IsInTeam && !WildModel.inst.CheckIsWildSync() &&
     partyFollowDialog(view) && !view.leftBtn.disabled && !tm.CheckIsForbidTeamOpt() &&
     typeof view.OnleftBtnClick==='function' && view.OnleftBtnClick===NotifySureView.prototype.OnleftBtnClick){
    var stale=p.orphanPrompt=prior && prior.view===view && prior.args===view.args &&
      prior.cancel===view.args.cancelFun && now>=prior.last && now-prior.last<=3 ?
      prior : {view:view,args:view.args,cancel:view.args.cancelFun,since:now,attempts:0};
    stale.last=now;
    if(stale.attempts>=2)return result('跟随提示未关闭 · 请手动关闭',true);
    if(now-stale.since<3)return result('空队 · 核对跟随提示',true);
    stale.since=now;stale.attempts++;
    view.OnleftBtnClick();
    p.after=Time.GetServerTime();p.doneAt=0;p.checkedAt=0;
    return result('空队 · 等待提示关闭',true,'空队持续 3 秒 · 请求关闭失效跟随提示');
  }
  // Only a confirmed departure from our own followed team can arm a return.
  if(t)p.returnHome=null;
  if(p.returnHome){
    var back=p.returnHome;
    if(here){
      p.returnHome=null;p.returnAt=now;p.baseline=partyBaseline();
      MapModel.inst.RequestBossReviveInfo(m.area);
      return result('已返回目标区域 · 刷新本人地图',true,'已返回目标区域');
    }
    if(now-back.start>45 || back.attempts>=3 && now>=back.next)
      return result('自动返回未成功 · 请手动返回目标区域',true);
    if(view || WildModel.inst.CheckIsWildSync() || tm.IsInTeam || now<back.next)
      return result('等待返回目标区域',true);
    back.next=now+5;
    try{
      var stone=exploreTeleports({areaId:m.area}).nearest;
      if(!stone || !stone.canTransfer)return result('等待目标区域可用传送石',true);
      exploreDispatch({op:'exploreTeleport',eventId:stone.eventId});
      back.attempts++;back.next=now+12;
      return result('正在返回目标区域',true,'跨区退队后请求返回目标区域');
    }catch(e){return result('等待原生传送可用 · '+e.message,true);}
  }
  if(a && !t){
    if(tm.IsInTeam || WildModel.inst.CheckIsWildSync() || (typeof Scene!=='undefined' && s.location.sceneType===Scene.SceneType.WildSync))return result('等待返回本人地图',true);
    if(p.unwatch){p.unwatch();p.unwatch=null;}
    p.after=Time.GetServerTime();p.active=null;p.next=now+c.gap;p.doneAt=0;p.returnAt=now;p.baseline=partyBaseline();
    if(!here && !a.host && a.clicked){
      p.returnHome={start:now,next:now,attempts:0};
      return result('已离队 · 准备返回目标区域',true,'已确认离队 · 跨区');
    }
    if(here && !a.host && a.clicked && a.synced && a.leaving && !m.exit && !view && s.fieldId){
      var points=rows.filter(function(b){return b.kind==='areaBoss' && b.keyCount>0 && b.status!=='blocked';})
        .map(function(b){return b.insId+'-'+b.pointId;});
      if(points.length)p.returnBox={area:s.areaId,field:s.fieldId,at:Date.now(),points:points};
    }
    MapModel.inst.RequestBossReviveInfo(s.areaId);
    return result('已离队 · 刷新本人地图',true,'已确认离队');
  }
  // Keep the original leader for the entire managed membership. Role and
  // team settings may arrive on different ticks during a transfer.
  function hasNewLeader(){
    var id=t && t.leader_id;
    return !!(a && t && a.id===String(t.team_id) && id!=null && String(id)!=='' &&
      String(id)!=='0' && a.leader!==String(id));
  }
  function exitOnTransfer(){
    a.transfer=true;
    // A join can complete during the transfer. Resolve only the verified
    // native follow prompt so that it cannot permanently block leaving.
    if(!a.host && !a.dismissed && partyFollowDialog(view) && !tm.CheckIsForbidTeamOpt() &&
       typeof view.OnleftBtnClick==='function' && view.OnleftBtnClick===NotifySureView.prototype.OnleftBtnClick){
      a.dismissed=true;view.OnleftBtnClick();
      return result('队长已切换 · 等待退队',true,'入队时队长已切换');
    }
    return leave('队长切换'+(String(t.leader_id)===role?' · 本人接任队长':''),c.doneBan,false);
  }
  if(t && (!a || a.id!==String(t.team_id) ||
    (t.team_setting && t.team_setting.instance_type!=null && t.team_setting.instance_type!==free))){
    if(a)partyReset();
    p.active=null;
    return result('当前队伍未由助手接管 · 离队后自动继续',true);
  }
  if(a && a.leaving)return result(now-a.leaving>10?'退队未确认 · 请检查队伍':'等待退队确认',true);
  if(t && a){
    if(hasNewLeader())a.transfer=true;
    if(!t.team_setting || t.team_setting.instance_type==null)return result('等待队伍信息同步',true);
    if(a.transfer)return exitOnTransfer();
    if(a.leader!==String(t.leader_id) || a.host!==!!tm.ImLeader)return result('等待队长身份同步',true);
  }
  function leave(reason,ban,leader){
    if(view || tm.CheckIsForbidTeamOpt()){
      var blocker=view?'窗口 '+(view.viewVo && view.viewVo.id || '未知'):'游戏暂不允许组队操作';
      var changed=a.leaveBlocker!==blocker;
      a.leaveBlocker=blocker;
      return result('等待可退队 · '+reason,true,changed?'等待可退队 · '+reason+' · '+blocker:'');
    }
    if(tm.MyTeamInfo!==t || !a || a.id!==String(t.team_id))return result('队伍变化',true);
    p.bans.set('t'+a.id,now+ban*60);
    if(leader)p.bans.set('l'+a.leader,now+ban*60);
    if(!a.host)p.scores.set(a.leader,a.gains*60/Math.max(60,now-a.start));
    a.leaving=now;tm.LeaveTeam();
    return result('正在退出 · '+reason,true,'请求退队 · '+reason);
  }
  if(a && m.exit && !partyFollowDialog(view))return leave('手动退出',c.doneBan,false);
  if(a && !a.host){
    if(a.clicked && !here)return leave('队长不在目标区域',c.failedBan,false);
    var elapsed=now-a.start,remaining=Math.ceil(c.minutes*60-elapsed);
    var fighting=now-(a.fight||0)<5 && a.hp && a.hp.size;
    if(remaining<=0 && !(c.grace && fighting && remaining> -c.extra))return leave('跟队到时',c.doneBan,false);
    if(!a.clicked && partyFollowDialog(view)){
      if(tm.CheckIsForbidTeamOpt())return result('等待允许跟随',true);
      a.clicked=true;view.OnrightBtnClick();
      return result('已点跟随 · 等待队长地图',true,'已点跟随');
    }
    if(!a.clicked || !partySync(t)){
      if(a.synced){a.events.clear();a.ready.clear();a.repeatAt=a.followDropAt=null;a.synced=false;a.lost=now;}
      if(now-(a.lost||a.start)>=c.load)return leave('跟随未生效',c.failedBan,false);
      return result('等待跟随和地图同步',true);
    }
    if(!a.synced){
      a.shortTimers=new Map();
      a.baseline=partyBaseline();a.synced=true;a.motion=a.lastKill=a.loaded=now;a.refresh=now;a.finished=0;
      MapModel.inst.RequestBossReviveInfo(s.areaId);
      return result('已跟随 · 核验队长地图',true,'已确认跟随');
    }
    if(now-a.refresh>=6){a.refresh=now;MapModel.inst.RequestBossReviveInfo(s.areaId);}
    var pollution=partyPollution(a,c,s,m.selected);
    if(pollution==='dirty')return leave('队长地图有污染',c.dirtyBan,true);
    if(pollution==='unknown' && now-a.loaded>=c.load && c.unknown)return leave('污染数据不全',c.failedBan,false);
    if(!partyFresh(a.baseline,normal)){
      if(now-a.loaded>=c.load)return leave('首领状态未同步',c.failedBan,false);
      return result('等待首领状态',true);
    }
    var previousFight=a.fight,previousEnd=a.completed,oldGains=a.gains,repeated=a.repeated||0;
    p.kills+=partyProgress(a,s,normal,now);
    var battleEvent='';
    if(a.fight!==previousFight && (!previousFight || previousFight<(previousEnd||0))){
      battleEvent=(oldGains?'下一只':'首战')+'首次观察到掉血 · 等待 '+Math.round(now-(previousEnd||a.start))+' 秒';
    }
    if(a.gains>oldGains)battleEvent+=(battleEvent?' · ':'')+'本队首领冷却 '+a.gains+' 个';
    if(a.newShort)battleEvent+=(battleEvent?' · ':'')+'暂不计入短冷却 '+a.newShort+' 个';
    if(a.repeated>repeated)battleEvent+=(battleEvent?' · ':'')+'忽略未到期重复冷却 '+(a.repeated-repeated)+' 个';
    if(partyRewardProgress(a,now,a.repeated>repeated,a.gains>oldGains))
      battleEvent+=(battleEvent?' · ':'')+'重复冷却同时收到跟队装备 · 重新计时';
    // Neither movement nor an uncorroborated sync refresh resets the clock.
    var since=Math.max(a.start,a.completed||0,a.fight||0);
    var limit=a.gains && c.nextFightSeconds || c.firstFightSeconds;
    var gapLeft=Math.ceil(limit-(now-since));
    fighting=!!(a.fight && now-a.fight<5 && a.hp && a.hp.size);
    if(limit && gapLeft<=0)
      return leave((a.gains?'首领间隔 ':a.fight?'战斗停滞 ':'入队 ')+limit+' 秒未开打',c.idleBan,true);
    var waitingText=fighting?'首领战斗中':(a.gains?'等待下一只 ':'等待开打 ')+gapLeft+'秒';
    if(a.home && now>=a.home)waitingText+=' · 本人预计可打，等本队结束';
    if(c.idle && now-a.motion>=c.idleSeconds)return leave('队长停滞',c.idleBan,true);
    if(c.slow && now-a.lastKill>=c.slowMinutes*60)return leave('长时间无首领冷却',c.idleBan,true);
    if(!done || a.heldShort)a.finished=0;
    else if(!a.finished){a.finished=now;a.check=partyBaseline();MapModel.inst.RequestBossReviveInfo(s.areaId);}
    else if(c.finish && now-a.finished>=3 && partyFresh(a.check,normal))return leave('所选首领已冷却',c.doneBan,false);
    return result('跟随中 · '+(c.firstFightSeconds?waitingText+' · ':'')+(pollution==='unknown'?'污染待核验':pollution==='clean'?'无污染':'忽略污染')+
      ' · 本队冷却 '+a.gains+' · 剩余 '+Math.floor(Math.max(0,remaining)/60)+'分'+Math.max(0,remaining)%60+'秒',true,battleEvent);
  }
  if(!here || (!t && WildModel.inst.CheckIsWildSync()))return result('等待本人区域',true);
  polling=!t && !view && !tm.IsInTeam;
  if(!a && !t && partyRaidBusy()){
    var first=!p.raidWait;
    p.raidWait=true;p.doneAt=0;
    var progress=typeof raidSession!=='undefined' && raidSession && raidSession.run===m.run &&
      raidSession.role===role && raidSession.progress;
    return result((progress||'突袭进行中')+' · 结束后复核首领',true,first?'突袭进行中 · 暂停组队':'');
  }
  // Foreground raids hold the hunt loop, so it may not have ticked at all.
  var raid=typeof raidSession!=='undefined' && raidSession;
  if(!a && !t && (p.raidWait || (raid && raid.run===m.run && raid.role===role && raid.reviewParty))){
    if(raid)raid.reviewParty=false;
    p.raidWait=false;p.after=Time.GetServerTime();p.returnAt=now;p.baseline=partyBaseline();
    MapModel.inst.RequestBossReviveInfo(s.areaId);
    return result('突袭结束 · 复核本人首领',true,'突袭结束 · 复核本人首领');
  }
  if(p.baseline){
    if(!partyFresh(p.baseline,normal)){
      if(now-p.returnAt>=6){p.returnAt=now;MapModel.inst.RequestBossReviveInfo(s.areaId);}
      return result('等待本人首领数据',true);
    }
    p.baseline=null;
  }
  // Only personal map data may set the batch deadline. Never use the leader's cooldowns.
  var batch=c.threshold===0;
  var eligible=rows;
  var need=batch?Math.max(1,Math.ceil(eligible.length/2)):c.threshold;
  var waiting=batch && !a && !p.soloBatch && ready.length<need;
  var label=waiting?'本人可打 '+ready.length+'/'+eligible.length+' · 满 '+need+' 个开打 · ':'';
  if(batch && !a && !p.soloBatch && (!eligible.length || eligible.some(function(b){return b.status==='unknown';}))){
    if(!p.checkedAt || now-p.checkedAt>=10){p.checkedAt=now;MapModel.inst.RequestBossReviveInfo(s.areaId);}
    return result(eligible.length?'等待本人首领状态':'没有可参与的首领',true);
  }
  if(waiting && (!p.checkedAt || now-p.checkedAt>=15)){
    p.checkedAt=now;MapModel.inst.RequestBossReviveInfo(s.areaId);
  }
  if(ready.length && !waiting){
    p.doneAt=0;
    if(a){
      var sentBefore=a.sent;
      if(!a.sent && c.publish && c.host && ready.length>=need && now-a.start<12 &&
         view && view.viewVo && view.viewVo.id===1277 && view.viewVo.name==='AreaBossRebornView')
        return result('等待复活后招募',true);
      if(!view && !tm.CheckIsForbidTeamOpt()){
        if(ready.length>=need)partyRecruit(p,a,c,now);
        if(a.checking && !a.checked && a.note==='检查招募文案' && now-a.checkStarted<3)return result(a.note,true);
      }
      return result('带队中 · '+(a.note||'自由队'),false,a.sent>sentBefore?a.note+' · 可打 '+ready.length+' 个':'');
    }
    if(c.host && ready.length>=need && now<p.hostRetry)
      return result('本人可打 '+ready.length+'/'+eligible.length+' · '+Math.ceil(p.hostRetry-now)+' 秒后重试建队',true);
    if(c.host && ready.length>=need && (view || tm.IsInTeam || tm.CheckIsForbidTeamOpt())){
      if(view && view.viewVo && view.viewVo.id===1276){
        var firstBox=p.blockingBox!==view;
        p.blockingBox=view;
        return result('区域首领宝箱待处理 · 暂缓建队',true,firstBox?'区域首领宝箱待处理 · 暂缓建队':'');
      }
      return result('等待允许创建自由队',true);
    }
    if(c.host && ready.length>=need){
      if(!p.listen){
        p.createdHandler=function(){
          if(party===p && p.pending && p.pending.host && tm.MyTeamInfo)p.pending.created=String(tm.MyTeamInfo.team_id);
        };
        EventMgr.AddEvent(TeamEvent.OnTeamCreateSucc,p,p.createdHandler);
        p.listen=true;
      }
      var setting=Object.assign({},tm.defaultTeamSetting,{need_apply:false,instance_type:free});
      p.pending={host:true,deadline:now+c.create};
      TeamControl.inst.team_create_team_c2s(setting,false,false);
      return result('创建自由队',true,'本人可打 '+ready.length+'/'+eligible.length+' · 达到 '+need+' 个 · 请求建队');
    }
    if(batch)p.soloBatch=true;
    return result('个人攻略',false);
  }
  if(batch && !ready.length && rows.length && rows.every(function(b){return b.status==='cooldown';}))done=true;
  if(!done && !waiting){p.doneAt=0;return result('等待确认冷却',batch);}
  p.soloBatch=false;
  p.hostFailures=0;p.hostRetry=0;
  if(!p.doneAt){p.doneAt=now;p.check=partyBaseline();MapModel.inst.RequestBossReviveInfo(s.areaId);return result('复核个人冷却',true);}
  if(now-p.doneAt<3)return result('复核个人冷却',true);
  if(!partyFresh(p.check,normal)){
    if(now-p.doneAt>=6){p.doneAt=now;MapModel.inst.RequestBossReviveInfo(s.areaId);}
    return result('等待个人冷却回执',true);
  }
  if(a)return c.disband?leave('带队完成',c.doneBan,false):result('保留自由队',false);
  if(!c.join || now<p.next || view)return result(label+'等待个人刷新或换队',waiting);
  var cd=Math.min.apply(null,rows.filter(function(b){return b.status==='cooldown' && b.cdSeconds>0;}).map(function(b){return b.cdSeconds;}));
  if(waiting){
    var timers=eligible.filter(function(b){return b.status==='cooldown' && b.cdSeconds>0;})
      .map(function(b){return b.cdSeconds;}).sort(function(x,y){return x-y;});
    cd=timers[need-ready.length-1];
    if(!Number.isFinite(cd))return result(label+'等待刷新时间',true);
  }
  if(cd<=c.reserve)return result(label+'本人首领即将刷新',waiting);
  var candidate=partyCandidate(p,c,now);
  if(!candidate || tm.CheckIsForbidTeamOpt())return result(label+'等待自由招募',waiting);
  p.after=Time.GetServerTime();
  suspendHunt();
  p.pending={host:false,id:candidate.id,leader:candidate.leader,deadline:now+c.joinWait,home:Number.isFinite(cd)?now+cd:null};
  TeamControl.inst.team_join_team_c2s(candidate.id);
  return result('请求加入自由队',true,'匹配自由招募 · 选中 '+candidate.age+' 秒前 · 候选 '+candidate.ages.length+' 条 · 最近 5 条秒数 '+candidate.ages.slice(0,5).join('/'));
}

// One explicit diagnostic operation per call. Never acquire a pre-existing team.
var partyDebug=null;
function partyDiagnostic(m){
  var tm=TeamModel.inst,t=tm.MyTeamInfo,c=m.config,info=partyInfo(),now=Date.now()/1000;
  var role=String(PlayerModel.inst.role.id),view=keyboardTopView().view;
  var candidate=info.compatible ? partyCandidate(party && party.role===role ? party : {bans:new Map(),scores:new Map()},c,now):null;
  var id=t?String(t.team_id):null,leader=t?String(t.leader_id):null;
  var d=partyDebug;
  var owned=!!(d && d.role===role && id && d.id===id && d.leader===leader && t.team_setting &&
    t.team_setting.instance_type===TeamDefine.FreeTeamInstType && !!tm.ImLeader===d.host);
  if(m.op==='partyStatus'){
    var active=party && party.active;
    return Object.assign(info,{teamId:id,leaderId:leader,synced:!!(t && partySync(t)),
      blockedBy:view?(view.viewName||'modal'):null,followDialog:partyFollowDialog(view),debugOwned:owned,managed:!!(active && active.id===id),
      raidBusy:partyRaidBusy(),returnPending:!!(active && active.leaving && !t),leaveAge:active && active.leaving?Math.floor(now-active.leaving):null,
      observedEvents:active?active.events.size:0,teamCooldowns:active?active.gains:0,
      candidate:candidate?{teamId:candidate.id,leaderId:candidate.leader,age:candidate.age,
        members:candidate.count,capacity:candidate.cap,preferred:candidate.preferred}:null});
  }
  if(m.action!=='leave' && partyRaidBusy())throw Error('party_raid_busy');
  var loc=locationSnapshot();
  if(!info.compatible || !loc.ready || loc.kind!=='wild' || CombatTPMgr.inst.GetIsTPing() ||
    assist.locked || targeting.locked || targeting.enabled || typingText() || CrossTeamModel.inst.CheckIsInCrossTeam() ||
    tm.CheckIsForbidTeamOpt() || (view && m.action!=='follow'))throw Error('party_operation_unavailable');
  if(m.action==='create' || m.action==='join'){
    if(t || WildModel.inst.CheckIsWildSync() || (d && now<d.deadline))throw Error('party_busy');
    if(m.action==='create'){
      var pending=partyDebug={host:true,role:role,leader:role,deadline:now+c.create};
      EventMgr.AddOnceEvent(TeamEvent.OnTeamCreateSucc,pending,function(){
        if(pending===partyDebug && Date.now()/1000<=pending.deadline && tm.ImLeader){pending.id=String(tm.MyTeamInfo.team_id);pending.confirmed=true;}
      });
      TeamControl.inst.team_create_team_c2s(Object.assign({},tm.defaultTeamSetting,{need_apply:false}),false,false);
    }else{
      if(!candidate || m.teamId!==candidate.id)throw Error('party_candidate_changed');
      partyDebug={role:role,host:false,id:candidate.id,leader:candidate.leader,deadline:now+c.joinWait};
      TeamControl.inst.team_join_team_c2s(candidate.id);
    }
  }else{
    if(!owned || id!==m.teamId || d.left || (!d.confirmed && now>d.deadline))throw Error('party_not_debug_owned');
    d.confirmed=true;
    if(m.action==='follow' && !d.host && !d.clicked && partyFollowDialog(view)){
      d.clicked=true;view.OnrightBtnClick();
    }else if(m.action==='leave'){
      d.left=true;tm.LeaveTeam();
    }else if(m.action==='recruit' && d.host && !d.sent && m.text===c.ad && c.ad.trim()===c.ad &&
      c.ad.length>0 && c.ad.length<=30 && !/[#\r\n]/.test(c.ad)){
      d.sent=true;
      return new Promise(function(resolve,reject){
        var expired=false;
        setTimeout(function(){expired=true;reject(Error('party_filter_timeout'));},4000);
        BadWordFilter.CheckOrFilterWords(c.ad,function(blocked){
          if(expired)return;
          expired=true;
          if(blocked || partyRaidBusy() || d!==partyDebug || d.left || assist.locked || targeting.locked || !tm.ImLeader ||
            tm.MyTeamInfo!==t || String(t.team_id)!==id || t.team_setting.instance_type!==TeamDefine.FreeTeamInstType ||
            tm.CheckIsForbidTeamOpt() || keyboardTopView().view)return reject(Error('party_recruit_cancelled'));
          t.team_setting.recruit={msg:c.ad,need_ai:false};
          resolve({requested:TeamControl.inst.SendRecruit([types.chat.channel.team_recruit])===true});
        },'2',false);
      });
    }else throw Error('party_action_mismatch');
  }
  return {requested:true,action:m.action};
}
