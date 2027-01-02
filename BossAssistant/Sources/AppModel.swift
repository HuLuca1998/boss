import Foundation
import SwiftUI
import AppKit
import CoreGraphics

@MainActor final class AppModel:ObservableObject {
    static let shared=AppModel()
    @Published var partySettings=PartySettings.saved() {
        didSet {UserDefaults.standard.set(try? JSONEncoder().encode(partySettings),forKey:"partySettings1")}
    }
    @Published var autoIdleArtifact=UserDefaults.standard.object(forKey:"autoIdleArtifact") as? Bool ?? true {
        didSet {UserDefaults.standard.set(autoIdleArtifact,forKey:"autoIdleArtifact")}
    }
    @Published private(set) var artifactStatus="开始自动攻略时检查神器方案"
    private var artifactCheckPending=false
    private var artifactWaitStart:TimeInterval?
    private struct ArtifactReport:Decodable {let status:String,text:String}

    // Run before both raids and party selection, once per hunt. Only retry
    // preflight waits, never an issued request or an uncertain response.
    private func checkStartupArtifact(area:Int,run:Int)async throws -> Bool {
        guard artifactCheckPending,connected,continuity.canResume(now:ProcessInfo.processInfo.systemUptime) else{return false}
        if artifactWaitStart==nil {artifactWaitStart=ProcessInfo.processInfo.systemUptime}
        do {
            let data=try await bridge.request("useIdleArtifact",fields:["area":area])
            guard isHunting(run) else{throw CancellationError()}
            let result=try JSONDecoder().decode(ArtifactReport.self,from:data)
            artifactStatus=result.text
            if result.status=="waiting",let start=artifactWaitStart {
                if ProcessInfo.processInfo.systemUptime-start<8 {
                    message=result.text
                    return true
                }
                artifactStatus="未等到神器方案可用，保留当前方案"
            }
        } catch {
            guard isHunting(run) else{throw CancellationError()}
            artifactStatus="神器检查未确认，继续攻略 · "+error.localizedDescription
        }
        artifactCheckPending=false
        log("挂机神器 · "+artifactStatus)
        return false
    }
    @Published var autoRaid=UserDefaults.standard.object(forKey:"autoRaid") as? Bool ?? true {
        didSet {UserDefaults.standard.set(autoRaid,forKey:"autoRaid")}
    }
    @Published var raidStatus="开启自动攻略后检查突袭"
    private var raidBusy=false
    private var nextRaidCheck:TimeInterval=0
    private struct RaidReport:Decodable {let hold:Bool,text:String,event:String}
    private func checkRaid(area:Int,run:Int)async throws -> Bool {
        let now=ProcessInfo.processInfo.systemUptime
        guard autoRaid,!partyManaged,connected,!working,!recoveryLocked,!selectionStopPending,
              !targetingEnabled,continuity.canResume(now:now),now>=nextRaidCheck else{return false}
        do {
            let data=try await bridge.request("raidTick",fields:["run":run,"area":area])
            guard isHunting(run) else{throw CancellationError()}
            let report=try JSONDecoder().decode(RaidReport.self,from:data)
            if !report.event.isEmpty {log("自动突袭 · "+report.event)}
            raidBusy=report.hold
            raidStatus=report.text
            nextRaidCheck=report.hold ? 0 : now+5
            if report.hold {
                currentTarget=nil;currentHuntBoss=nil;huntArmed=false
                message=report.text;partyStatus="自动突袭中 · 完成后继续首领巡检"
            }
            return report.hold
        } catch {
            guard isHunting(run) else{throw CancellationError()}
            raidBusy=false;nextRaidCheck=now+30
            raidStatus="突袭检查暂不可用，30 秒后重试"
            log("自动突袭 · "+error.localizedDescription)
            return false
        }
    }
    @Published var partyStatus="等待组队检查"
    @Published var partyManaged=false
    @Published var partyExit=false
    @Published var manualPartyHold=false
    private var partyResume:String?
    private var partyLeaving=false
    private var partyAwaitingSync=false
    private var partyRecoveryPending=false
    private var lastPartyRestart:TimeInterval = -.infinity
    private struct PartyReturnReport:Decodable {
        let waiting:Bool, elapsed:Int?, restart:Bool?, event:String?
    }

    // The old sync world may already have been destroyed. Probe membership
    // independently of readSnapshot, which needs a live world and hero.
    private func checkPartyReturn(run:Int)async -> Bool {
        func permitted()->Bool {
            isHunting(run) && partyManaged && partyLeaving && connected && !working &&
            !recoveryLocked && !targetingEnabled && !selectionStopPending &&
            continuity.canResume(now:ProcessInfo.processInfo.systemUptime)
        }
        guard permitted(),
              let data=try? await bridge.request("partyReturnProbe",fields:["run":run]),
              let report=try? JSONDecoder().decode(PartyReturnReport.self,from:data),
              permitted(),report.waiting else{return false}
        if let event=report.event,!event.isEmpty {log("自动组队 · "+event)}
        message="已离队 · 等待本人地图恢复 \(report.elapsed ?? 0) 秒"
        guard report.restart==true else{return true}
        let now=ProcessInfo.processInfo.systemUptime
        guard now-lastPartyRestart>=300 else{
            message="本人地图仍未恢复 · \(Int(ceil(300-(now-lastPartyRestart)))) 秒后重试重启"
            return true
        }
        lastPartyRestart=now
        await restartGame(recoveringParty:run)
        return true
    }

    // A follow click may leave the world without a hero, so a normal tick
    // cannot enforce the configured sync timeout. Never join or create a team here.
    private func probePartySync(area:Int,run:Int) async {
        guard partyAwaitingSync,partyManaged,!partyLeaving,!manualPartyHold,
              partySettings.enabled,!partySettings.observe,isHunting(run),connected,
              !working,!selectionStopPending,!targetingEnabled,!recoveryLocked,serverNotice==nil,
              continuity.canResume(now:ProcessInfo.processInfo.systemUptime),
              let config=try? JSONSerialization.jsonObject(with:JSONEncoder().encode(partySettings)),
              let response=try? await bridge.request("partySyncProbe",fields:["config":config,"run":run,"area":area]),
              isHunting(run),let report=try? JSONDecoder().decode(PartyReport.self,from:response) else{return}
        if !report.event.isEmpty {log("自动组队 · "+report.event)}
        partyStatus=report.text
        if report.leaving==true {
            partyResume=report.resume
            partyLeaving=true
            partyAwaitingSync=false
        }
    }

    private func checkParty(_ current:Snapshot,area:Int,run:Int) async throws -> Bool {
        guard partySettings.enabled else{return false}
        guard current.party?.compatible==true, partySettings.threshold != 0 || current.party?.batch==true else {
            partyStatus="组队接口不可用，请重新注入或检查游戏版本"
            return true
        }
        let selected=current.rows.filter{allowsBoss($0,area:area) && (!$0.isAreaBoss || areaBossEnabled)}.map(\.id)
        guard !selected.isEmpty || partyManaged else{partyStatus="没有选中首领";return true}
        let config=try JSONSerialization.jsonObject(with:JSONEncoder().encode(partySettings))
        var fields:[String:Any]=["config":config,"run":run,"area":area,"selected":selected,"exit":partyExit]
        if let partyResume {fields["resume"]=partyResume}
        let response=try await bridge.request("partyTick",fields:fields)
        guard isHunting(run) else{throw CancellationError()}
        let report=try JSONDecoder().decode(PartyReport.self,from:response)
        partyStatus="\(report.text) · 已跟队 \(report.joins) 次 / 冷却 \(report.kills) 个"
        if !report.event.isEmpty {log("自动组队 · "+report.event)}
        partyResume=report.resume
        partyLeaving=report.leaving == true
        partyAwaitingSync=report.awaitingSync == true
        manualPartyHold=report.manual == true
        if report.polling == true && report.hold && !report.managed && !manualPartyHold &&
            current.areaId==area && current.party?.inTeam==false && !working && !recoveryLocked &&
            !targetingEnabled && !selectionStopPending && continuity.canResume(now:ProcessInfo.processInfo.systemUptime) {
            if huntPaused {log("已恢复自动巡检 · "+report.text)}
            continuity.resumed();huntPaused=false
        }
        partyManaged=report.managed
        if !report.managed {partyExit=false}
        return report.hold
    }
    @Published private var recoveryPolicy:RecoveryPolicy = {
        guard let data=UserDefaults.standard.data(forKey:"recoveryPolicy"),let state=try? JSONDecoder().decode(RecoveryPolicy.self,from:data) else{return RecoveryPolicy()}
        return state
    }()
    var recoveryLocked:Bool {recoveryPolicy.locked}
    @Published private(set) var serverNotice:String?
    private var networkRecovery=NetworkRecovery()
    private var restartAdaptUntil:TimeInterval=0
    @Published var autoReconnect=UserDefaults.standard.object(forKey:"autoReconnect") as? Bool ?? true {didSet{UserDefaults.standard.set(autoReconnect,forKey:"autoReconnect")}}
    @Published private(set) var redPacketDelayRange: ClosedRange<Int> = {
        let saved = UserDefaults.standard.array(forKey: "redPacketDelayRange") as? [Int]
        if let saved, saved.count == 2, saved[0] >= 0, saved[0] <= saved[1], saved[1] <= Int(Int32.max) {
            return saved[0]...saved[1]
        }
        return 200...3000
    }()

    func setRedPacketDelay(min: Int, max: Int) {
        guard min >= 0, min <= max, max <= Int(Int32.max) else { return }
        redPacketDelayRange = min...max
        UserDefaults.standard.set([min, max], forKey: "redPacketDelayRange")
    }

    @Published var redPacketEnabled=UserDefaults.standard.object(forKey:"redPacketEnabled") as? Bool ?? true {didSet{UserDefaults.standard.set(redPacketEnabled,forKey:"redPacketEnabled");Task{[weak self] in guard let self,self.connected,!self.working else{return};await self.pollAssistance()}}}
    private(set) var replacementVisible=false
    @Published var replacementMode=ReplacementMode.saved() {
        didSet {
            if replacementMode == .hourly && oldValue != .hourly && replacementVisible && !recoveryLocked {
                recoveryPolicy.beginProtection(now:Date().timeIntervalSince1970)
                saveRecoveryPolicy();updateRecoveryDeadline()
                log("当前异地登录提示已进入 1 小时保护",category:"账号保护")
            }
            UserDefaults.standard.set(replacementMode.rawValue,forKey:"replacementMode")
            UserDefaults.standard.set(replacementMode == .immediate,forKey:"replacedConfirmEnabled")
        }
    }
    private var allowReplacementRetry:Bool {replacementMode.permitsRetry(running:running)}
    @Published var areaBossEnabled=UserDefaults.standard.object(forKey:"areaBossEnabled") as? Bool ?? true {didSet{UserDefaults.standard.set(areaBossEnabled,forKey:"areaBossEnabled")}}
    @Published var areaBossBoxEnabled=UserDefaults.standard.object(forKey:"areaBossBoxEnabled") as? Bool ?? true {didSet{UserDefaults.standard.set(areaBossBoxEnabled,forKey:"areaBossBoxEnabled")}}
    private var lastAreaBossKey:AreaBossKey?
    @Published var blankCloseEnabled=(UserDefaults.standard.object(forKey:"blankCloseEnabled") as? Bool ?? UserDefaults.standard.object(forKey:"rewardNoticeEnabled") as? Bool) ?? true {didSet{UserDefaults.standard.set(blankCloseEnabled,forKey:"blankCloseEnabled")}}
    @Published var idleRewardEnabled=UserDefaults.standard.object(forKey:"idleRewardEnabled") as? Bool ?? true {didSet{UserDefaults.standard.set(idleRewardEnabled,forKey:"idleRewardEnabled")}}
    @Published var popupOnlyWhileHunting=UserDefaults.standard.object(forKey:"popupOnlyWhileHunting") as? Bool ?? true {didSet{UserDefaults.standard.set(popupOnlyWhileHunting,forKey:"popupOnlyWhileHunting")}}
    @Published private(set) var popupHandlingAvailable=false
    @Published var assistMessage="连接恢复与红包监控等待游戏连接"
    private var assistTask:Task<Void,Never>?
    private var assistClaimed:[String:Int]=[:]
    private var assistConfirmed:[String:Int]=[:]
    private var assistNoKeyExits:[String:Int]=[:]
    @Published private(set) var packetLedger=RedPacketLedger()
    @Published private(set) var eventHistory:[EventRecord]=[]
    @Published private(set) var popupHistory:[PopupRecord]=[]
    @Published private(set) var popupRecordingActive=false
    private var popupAcks:[String:Int]=[:]
    private var popupSeen=Set<String>()
    private var assistUnsupportedLogged=false
    @Published private(set) var targetAutoHighest=false
    @Published private(set) var targetingEnabled=false
    @Published private(set) var targetBusy=false
    @Published private(set) var nearbyTargets:NearbyTargetStatus?
    @Published private(set) var targetMessage="开启后显示当前范围内的怪物"
    private var targetTask:Task<Void,Never>?
    private var targetGeneration=0
    @Published var connected=false
    @Published var working=false
    @Published private var continuity=HuntContinuity()
    var running:Bool {continuity.requested}
    @Published var restartIntervalMinutes:Int = {
        let saved=UserDefaults.standard.integer(forKey:"restartIntervalMinutes")
        return [1,5,15,30,60,120,240,360].contains(saved) ? saved : 120
    }() {didSet{
        guard oldValue != restartIntervalMinutes else{return}
        UserDefaults.standard.set(restartIntervalMinutes,forKey:"restartIntervalMinutes")
        if running {
            restartSchedule.start(now:Date(),interval:TimeInterval(restartIntervalMinutes*60))
            saveRestartDeadline();restartRemaining=restartSchedule.remaining(now:Date())
        }
        log("游戏定时重启间隔设为\(restartIntervalMinutes)分钟，重新开始计时")
    }}
    @Published private(set) var restartRemaining=7200
    @Published private(set) var scheduledRestartInProgress=false
    private var restartTask:Task<Void,Never>?
    private var restartSchedule=HuntRestartSchedule()
    @Published private var restartRaidGuard=RestartRaidGuard()
    var restartDescription:String {
        if scheduledRestartInProgress {return "正在重启游戏 · 保留攻略任务"}
        if restartRemaining==0 && serverNotice != nil {return "等待登录恢复"}
        if restartRemaining==0 && partyManaged {return "重启已到时 · 等待离队确认"}
        if restartRemaining==0 && (raidBusy || restartRaidGuard.waiting) {return "重启已到时 · 等待突袭结算"}
        if restartRemaining==0 {return "重启已到时 · 等待保护、维护或手动操作结束"}
        return String(format:"游戏重启倒计时 %02d:%02d:%02d",restartRemaining/3600,(restartRemaining%3600)/60,restartRemaining%60)
    }
    private var progress=HuntProgress()
    @Published var huntPaused=false
    private var huntArmed=false
    @Published var snapshot:Snapshot?
    @Published var regions:[Region]=[]
    @Published var selectedArea:Int?
    @Published var activities:[Activity]=[]
    @Published var message="正在启动本地连接服务…"
    @Published var errorText:String?
    @Published private var bossSelection:BossSelection = {
        guard let data=UserDefaults.standard.data(forKey:"bossSelection"),let value=try? JSONDecoder().decode(BossSelection.self,from:data) else{return BossSelection()}
        return value
    }()
    private var bossDrops:[String:BossDropInfo]=[:]
    @Published private(set) var equipmentParts:[EquipmentPart]=[]
    func isCurrentTarget(_ boss:Boss)->Bool {isCurrentArea && currentTarget != nil && currentHuntBoss?.id==boss.id}
    private var currentHuntBoss:Boss?
    private var selectionStopPending=false
    private var selectionStopBusy=false
    @Published var currentTarget:String?
    @Published var verified=0
    @Published var injected=false
    @Published private(set) var cacheMessage="正在识别游戏版本…"
    @Published var keyboardReleaseDelay=MovementContinuity.delay(UserDefaults.standard.object(forKey:"keyboardReleaseDelay") as? Int ?? 80) {
        didSet {
            UserDefaults.standard.set(MovementContinuity.delay(keyboardReleaseDelay),forKey:"keyboardReleaseDelay")
            keyboardController?.releaseDelayMilliseconds=MovementContinuity.delay(keyboardReleaseDelay)
        }
    }
    @Published var keyboardEnabled=false
    @Published private var keyboardActive=false
    @Published var keyboardWorking=false
    @Published var keyboardInputAllowed=false
    @Published var lastDetected:Date?
    let bridge:Bridge
    let injector:Injector
    let support:URL
    var catalog:[CatalogBoss]=[]
    private var recoveryWait:Task<Void,Never>?
    private var huntTask:Task<Void,Never>?
    private var dummyMoving = false
    private var manualKeyGeneration = 0
    private var keyboardSendTask:Task<Void,Never>?
    private var pendingKeyboardKeys:[Int]?
    private var backgroundActivity:NSObjectProtocol?
    private var monitor:Task<Void,Never>?
    private var generation=0
    private var stopPending=false
    private var refreshTime=Date.distantPast
    private var keyboardController:KeyboardController?
    private var lastEscapeAt:Double=0
    private var lastKeyboardActionAt:Double=0
    private var keyboardPreferred=UserDefaults.standard.object(forKey:"keyboardPreferred") as? Bool ?? true
    private var connectionGeneration=0
    private var savedHuntArea=UserDefaults.standard.object(forKey:"continuousHuntArea") as? Int
    init(){
        support=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/HeroBossAssistant")
        try? FileManager.default.createDirectory(at:support,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        let settings=support.appendingPathComponent("Connection.json")
        let saved=(try? Data(contentsOf:settings)).flatMap{try? JSONSerialization.jsonObject(with:$0) as? [String:Any]}
        let token=saved?["token"] as? String ?? UUID().uuidString+UUID().uuidString
        bridge=Bridge(token:token);injector=Injector(support:support)
        if let data=try? Data(contentsOf:support.appendingPathComponent("红包记录.json")),let saved=try? JSONDecoder().decode(RedPacketLedger.self,from:data){packetLedger=saved}
        if !FileManager.default.fileExists(atPath:support.appendingPathComponent("红包记录.txt").path){try? packetLedger.readable().write(to:support.appendingPathComponent("红包记录.txt"),atomically:true,encoding:.utf8)}
        if let raw=try? String(contentsOf:support.appendingPathComponent("弹窗历史.jsonl"),encoding:.utf8){
            popupHistory=raw.split(separator:"\n").suffix(2000).compactMap{try? JSONDecoder().decode(PopupRecord.self,from:Data($0.utf8))}.reversed()
            popupSeen=Set(popupHistory.map(\.eventId))
        }
        if let raw=UserDefaults.standard.dictionary(forKey:"popupAcks") as? [String:Int]{popupAcks=raw}
        let eventFile=support.appendingPathComponent("Events.jsonl")
        if let raw=try? String(contentsOf:eventFile,encoding:.utf8) {
            eventHistory=raw.split(separator:"\n").suffix(3000).compactMap{try? JSONDecoder().decode(EventRecord.self,from:Data($0.utf8))}.reversed()
        } else if let raw=try? String(contentsOf:support.appendingPathComponent("Activity.log"),encoding:.utf8) {
            let formatter=ISO8601DateFormatter()
            eventHistory=raw.split(separator:"\n").suffix(500).compactMap { line in
                guard let split=line.firstIndex(of:" "),let date=formatter.date(from:String(line[..<split])) else{return nil}
                let text=String(line[line.index(after:split)...])
                return EventRecord(time:date,category:EventRecord.category(for:text),title:text,data:["来源":"旧版运行记录"])
            }.reversed()
            let lines=eventHistory.reversed().compactMap{try? JSONEncoder().encode($0)}.map{String(decoding:$0,as:UTF8.self)}.joined(separator:"\n")+"\n"
            try? lines.write(to:eventFile,atomically:true,encoding:.utf8)
        }
        if let data=try? Data(contentsOf:support.appendingPathComponent("BOSS钥匙记录.json")){lastAreaBossKey=try? JSONDecoder().decode(AreaBossKey.self,from:data)}
        keyboardEnabled=keyboardPreferred
        if let url=Bundle.main.url(forResource:"Catalog",withExtension:"json"),let data=try? Data(contentsOf:url){catalog=(try? JSONDecoder().decode([CatalogBoss].self,from:data)) ?? []}
        if let url=Bundle.main.url(forResource:"Regions",withExtension:"json"),let data=try? Data(contentsOf:url){regions=(try? JSONDecoder().decode([Region].self,from:data)) ?? []}
        if let url=Bundle.main.url(forResource:"BossDrops",withExtension:"json"),let data=try? Data(contentsOf:url){bossDrops=(try? JSONDecoder().decode([String:BossDropInfo].self,from:data)) ?? [:]}
        if let url=Bundle.main.url(forResource:"EquipmentParts",withExtension:"json"),let data=try? Data(contentsOf:url){equipmentParts=(try? JSONDecoder().decode([EquipmentPart].self,from:data)) ?? []}
        bridge.externalRequest={ [weak self] op,fields in
            guard let self else {throw BridgeFailure(message:"助手已退出")}
            if op=="partySettings" || op=="partyConfigure" {
                if op=="partyConfigure" {
                    guard !self.running,!self.working,!self.recoveryLocked,
                          let patch=fields["patch"] as? [String:Any] else{throw BridgeFailure(message:"请停止攻略后提交设置")}
                    self.partySettings=try self.partySettings.applying(patch)
                }
                return try JSONEncoder().encode(self.partySettings)
            }
            if op=="partyAction" || op=="partyStatus" {
                if op=="partyAction" {
                    guard !self.running,!self.working,!self.recoveryLocked,!self.targetingEnabled,!self.dummyMoving else{
                        throw BridgeFailure(message:"攻略、集火、木桩、保护或维护中，不能单步组队")
                    }
                }
                var request=fields
                request["config"]=try JSONSerialization.jsonObject(with:JSONEncoder().encode(self.partySettings))
                return try await self.bridge.request(op,fields:request)
            }
            if ["activityStep","activityEnter","activityRefresh"].contains(op) {
                guard !self.working,!self.recoveryLocked,!self.targetingEnabled,!self.dummyMoving,
                      !self.running || (self.huntPaused && self.continuity.reason == .away && !self.continuity.movementHeld)
                else {throw BridgeFailure(message:"活动操作与当前任务冲突")}
                var request=fields
                request["requireDungeon"]=self.running
                return try await self.bridge.request(op,fields:request)
            }
            let mutation=["exploreClick","exploreFollow","exploreMove","exploreStop","exploreTeleport","exploreInteract"].contains(op)
            let loadoutChange=op=="setMagicStoneLoadout" || op=="useIdleArtifact"
            if op == "dummySample" { return try JSONEncoder().encode(await self.dummySample()) }
            if mutation || loadoutChange || op == "dummyAmbush" {
                guard !self.dummyMoving else {throw BridgeFailure(message:"木桩移动中")}
                guard !self.recoveryLocked,!self.working else {throw BridgeFailure(message:"账号保护或维护中，操作暂停")}
                guard !self.running,!self.targetingEnabled else {throw BridgeFailure(message:"请先停止首领攻略和附近集火")}
            }
            if op == "dummyAmbush" { return try await self.dummyAmbush() }
            let data=try await self.bridge.request(op,fields:fields)
            if mutation {self.log("探索 API：\(op) 已交给游戏执行，完成状态以地图刷新为准")}
            return data
        }
        bridge.onReady={ [weak self] port in
            guard let self else{return}
            let data=try? JSONSerialization.data(withJSONObject:["token":token,"port":Int(port)])
            try? data?.write(to:settings,options:.atomic);try? FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:settings.path)
            self.message="请注入脚本，或等待游戏重新连接"
        }
        bridge.onChange={ [weak self] state in
            guard let self else{return};self.connected=state
            self.serverNotice=nil;self.replacementVisible=false
            _=self.networkRecovery.observe(nil,allowed:false,now:ProcessInfo.processInfo.systemUptime)
            if state {self.restartAdaptUntil=0}
            self.nextRaidCheck=0;self.raidBusy=false
            self.connectionGeneration+=1
            let connection=self.connectionGeneration
            if state {
                self.adaptation.cancel()
                self.injected=true
                self.log("游戏已连接");self.message="等待游戏角色就绪…"
                Task {
                    for _ in 0..<25 {
                        guard self.connected,self.connectionGeneration==connection else{return}
                        do {try await self.readSnapshot();if self.stopPending && !self.running{_=try await self.bridge.request("stop");self.stopPending=false};await self.detect();return}
                        catch {try? await Task.sleep(nanoseconds:1_000_000_000)}
                    }
                    self.message="已连接，请进入角色后点击重新检测"
                }
            }
            else {
                self.keyboardActive=false
                self.keyboardController?.enabled=false
                self.targetAutoHighest=false
                self.nearbyTargets=nil
                self.targetGeneration+=1
                self.targetMessage="等待游戏连接"
                self.snapshot=nil
                self.lastDetected=nil
                self.popupHandlingAvailable=false
                self.popupRecordingActive=false
                self.pendingKeyboardKeys=nil
                self.assistMessage="游戏未连接 · 自动重连、红包与弹窗处理等待连接"
                self.cacheMessage=self.compatibility
                self.message="游戏连接已断开"
                if self.running {self.continuity.manualInput(pressed:false,now:ProcessInfo.processInfo.systemUptime);self.continuity.pause(.connection,now:ProcessInfo.processInfo.systemUptime);self.huntPaused=true;self.huntArmed=false;self.currentTarget=nil;self.message="游戏连接中断，任务保持；每3秒检测，60秒后尝试恢复";self.log(self.message)}
            }
        }
        bridge.onError={ [weak self] text in self?.message="本地连接服务异常";self?.errorText=text }
        let preferred=UInt16(saved?["port"] as? Int ?? 56783)
        do{try bridge.start(port:preferred)}catch{message="本地服务启动失败";errorText=error.localizedDescription}
        keyboardController=KeyboardController{[weak self] keys in self?.queueKeyboard(keys)}
        keyboardController?.releaseDelayMilliseconds=keyboardReleaseDelay
        keyboardController?.onAccessChange={ [weak self] allowed in self?.keyboardInputAllowed=allowed }
        assistTask=Task { [weak self] in
            while !Task.isCancelled {
                guard let self else{return}
                self.updateRecoveryDeadline()
                if self.connected && !self.working {await self.pollAssistance()}
                try? await Task.sleep(nanoseconds:500_000_000)
            }
        }
        targetTask=Task { [weak self] in
            while !Task.isCancelled {
                guard let self else{return}
                if self.targetingEnabled && self.connected && !self.working && !self.targetBusy {await self.pollNearbyTargets()}
                try? await Task.sleep(nanoseconds:500_000_000)
            }
        }
        monitor=Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds:3_000_000_000)
                guard let self else{return}
                await self.monitorCache()
                if self.connected && !self.working && !self.running {
                    do {
                        let needsDetection=self.snapshot == nil
                        try await self.readSnapshot()
                        if needsDetection {await self.detect()}
                    } catch {}
                }
            }
        }
    }
    private func updateNearbyTargets(_ status:NearbyTargetStatus){
        nearbyTargets=status;targetAutoHighest=status.autoHighest
        NearbyTargetPanel.fit(count:status.rows.count)
        targetMessage=status.locked ? "账号保护中 · 集火操作暂停" : !status.ready ? "等待角色或场景就绪" : status.autoHighest ? "自动集火 · \(status.rows.count) 个怪物，按当前血量排序" : "手动选择 · \(status.rows.count) 个怪物，按当前血量排序"
    }
    private func pollNearbyTargets()async {
        let connection=connectionGeneration,request=targetGeneration
        do {
            // Automatic selection runs only when explicitly enabled; disconnect clears it.
            let data=try await bridge.request("targetMode",fields:["enabled":true,"autoHighest":targetAutoHighest,"locked":recoveryLocked])
            guard connected,targetingEnabled,connectionGeneration==connection,targetGeneration==request else{return}
            updateNearbyTargets(try JSONDecoder().decode(NearbyTargetStatus.self,from:data))
        } catch {
            guard connectionGeneration==connection,targetGeneration==request else{return}
            nearbyTargets=nil;targetMessage=error.localizedDescription=="unsupported_operation" ? "请重新注入脚本以启用附近怪物列表" : "列表更新失败：\(error.localizedDescription)"
        }
    }
    func closeNearbyTargets(){
        targetingEnabled=false;targetAutoHighest=false;nearbyTargets=nil;targetGeneration+=1
        targetMessage="附近怪物列表已关闭"
        Task{if connected {_ = try? await bridge.request("targetMode",fields:["enabled":false])}}
    }
    func setTargetEnabled(_ enabled:Bool)async {
        if !enabled {closeNearbyTargets();return}
        guard !targetBusy else{return}
        targetBusy=true;defer{targetBusy=false};targetGeneration+=1
        targetingEnabled=enabled;targetAutoHighest=false;nearbyTargets=nil
        if enabled, running {await pauseHunt(.manual,text:"附近怪物选择已开启 · 首领巡检暂停，关闭后恢复")}
        if connected {
            do {
                let data=try await bridge.request("targetMode",fields:["enabled":enabled,"autoHighest":false,"locked":recoveryLocked])
                if enabled {updateNearbyTargets(try JSONDecoder().decode(NearbyTargetStatus.self,from:data))}
            } catch {targetMessage="操作未完成：\(error.localizedDescription)";return}
        }
        if !enabled {targetMessage="附近怪物列表已关闭"}
        else if !connected {targetMessage="等待游戏连接"}
    }
    func setTargetAuto(_ enabled:Bool)async {
        guard targetingEnabled,connected,!targetBusy,(!enabled || !recoveryLocked) else{return}
        targetBusy=true;defer{targetBusy=false};targetGeneration+=1;targetAutoHighest=enabled
        let connection=connectionGeneration,request=targetGeneration
        do {
            let data=try await bridge.request("targetMode",fields:["enabled":true,"autoHighest":enabled,"locked":recoveryLocked])
            guard connected,targetingEnabled,connectionGeneration==connection,targetGeneration==request else{return}
            updateNearbyTargets(try JSONDecoder().decode(NearbyTargetStatus.self,from:data))
        } catch {targetAutoHighest=false;targetMessage="自动集火设置失败：\(error.localizedDescription)"}
    }
    func selectNearbyMonster(_ monster:NearbyMonster)async {
        guard targetingEnabled,connected,!targetBusy,!recoveryLocked,let status=nearbyTargets,status.ready else{return}
        targetBusy=true;defer{targetBusy=false};targetGeneration+=1
        let connection=connectionGeneration,request=targetGeneration
        do {
            let data=try await bridge.request("targetSelect",fields:["scope":status.scope,"eid":monster.eid])
            guard connected,targetingEnabled,connectionGeneration==connection,targetGeneration==request else{return}
            updateNearbyTargets(try JSONDecoder().decode(NearbyTargetStatus.self,from:data))
            log("已请求集火：\(monster.name) #\(monster.eid)",category:"战斗")
        } catch {targetMessage=error.localizedDescription}
    }
    private func saveRecoveryPolicy(){if let data=try? JSONEncoder().encode(recoveryPolicy){UserDefaults.standard.set(data,forKey:"recoveryPolicy")}}
    private func recordReplacement(token:String,time:TimeInterval,source:String){
        guard !recoveryPolicy.seen.contains(token) else{return}
        let alreadyWaiting=recoveryLocked
        recoveryPolicy.observe(token:token,now:time,waitOnFirst:replacementMode == .hourly);saveRecoveryPolicy()
        guard !alreadyWaiting else{return}
        log("检测到异地登录 · 60秒内第\(recoveryPolicy.hits.count)次",category:"账号保护",data:["错误码":"200104","来源":source,"时间窗口":"60秒","窗口内次数":String(recoveryPolicy.hits.count),"是否锁定":recoveryLocked ? "是" : "否"])
    }
    @Published private(set) var flashSummary="等待掉落记录"
    private var flashStart=Date()
    private var flashCount=0, plainOrange=0, unknownDrops=0
    private func recordEquipment(_ status:AssistStatus) {
        guard running, !recoveryLocked, let drops=status.equipmentDrops else{return}
        for drop in drops where drop.at >= flashStart.timeIntervalSince1970*1000 {
            if var data=try? JSONEncoder().encode(drop) {
                data.append(10)
                appendLog(data,to:support.appendingPathComponent("EquipmentDrops.jsonl"))
            }
            if drop.isFlashOrange {
                flashCount+=drop.count
                let mode=drop.mode=="follow" ? "跟队" : drop.mode=="host" ? "带队" : "其他"
                log("闪橙 · \(mode) · \(drop.name) × \(drop.count)",category:"攻略")
            } else if drop.quality==5 && drop.flash==0 {plainOrange+=drop.count}
            else if drop.quality<0 || (drop.quality==5 && !(0...2).contains(drop.flash)) {unknownDrops+=drop.count}
        }
        let seconds=Date().timeIntervalSince(flashStart)
        let rate=seconds>=60 ? String(format:"%.2f 件/小时",Double(flashCount)*3600/seconds) : "满 1 分钟后估算"
        let text="本轮闪橙 \(flashCount) 件 · \(rate) · 普通橙 \(plainOrange) 件 · 待确认 \(unknownDrops) 件"
        if text != flashSummary {flashSummary=text}
    }
    private func recordPopups(_ status:AssistStatus){
        popupRecordingActive=status.popupEvents != nil
        guard let session=status.popupSession,let events=status.popupEvents else{return}
        for record in events {
            if !popupSeen.contains(record.eventId) {
                guard var encoded=try? JSONEncoder().encode(record) else{continue}
                encoded.append(10)
                let url=support.appendingPathComponent("弹窗历史.jsonl")
                do {
                    if !FileManager.default.fileExists(atPath:url.path){FileManager.default.createFile(atPath:url.path,contents:nil,attributes:[.posixPermissions:0o600])}
                    let file=try FileHandle(forWritingTo:url);defer{try? file.close()}
                    _ = try file.seekToEnd();try file.write(contentsOf:encoded);try file.synchronize()
                } catch {assistMessage="弹窗记录写入失败，将继续重试";break}
                popupSeen.insert(record.eventId);popupHistory.insert(record,at:0)
                if popupHistory.count>2000{popupHistory.removeLast(popupHistory.count-2000)}
                log("弹窗\(record.phaseName)：\(record.title) [\(record.viewId)]",category:"弹窗",data:["组件编号":String(record.viewId),"组件名称":record.viewName,"阶段":record.phaseName,"标题":record.title,"正文":record.body,"弹窗实例":record.occurrenceId,"历史事件ID":record.eventId,"数据文件":"弹窗历史.jsonl"])
            }
            popupAcks[session]=max(popupAcks[session] ?? 0,record.sequence)
        }
        if popupAcks.count>8{popupAcks=[session:popupAcks[session] ?? 0]}
        UserDefaults.standard.set(popupAcks,forKey:"popupAcks")
    }
    private var networkRecoveryAllowed:Bool {
        running && autoReconnect && !working && !recoveryLocked && !targetingEnabled &&
        !continuity.movementHeld && continuity.reason != .manual && !selectionStopPending &&
        !UpdateController.shared.installing
    }
    private func pollAssistance()async {
        let connection=connectionGeneration
        do {
            let data=try await bridge.request("assistStatus")
            guard connected,!working,connectionGeneration==connection else{return}
            let status=try JSONDecoder().decode(AssistStatus.self,from:data)
            recordPopups(status)
            recordEquipment(status)
            popupHandlingAvailable=(status.popupHandlingVersion ?? 0)>=2
            let wasLocked=recoveryLocked
            for event in status.replacedEvents {
                let now=Date().timeIntervalSince1970
                if abs(now-event.time/1000)<120 {recordReplacement(token:event.token,time:event.time/1000,source:"游戏登录事件")}
            }
            if let dialog=status.dialog,dialog.kind=="replaced" {
                recordReplacement(token:dialog.token,time:Date().timeIntervalSince1970,source:"异地登录提示")
            }
            saveRecoveryPolicy()
            let network=status.dialog?.kind=="network" && status.dialog.map{[1137,1183].contains($0.id)}==true
            let notice:String?
            replacementVisible=status.dialog?.kind=="replaced"
            if replacementVisible {
                if recoveryLocked {notice="异地登录 · 账号保护中"}
                else if !allowReplacementRetry {notice="异地登录 · 等待手动登录"}
                else if status.dialog?.canConfirm==true {notice="异地登录 · 等待游戏重试登录"}
                else {notice="异地登录 · 请检查游戏内登录提示"}
            } else if status.networkLoading==true && networkRecoveryAllowed {
                notice="服务器重试后仍在加载 · 等待角色恢复"
            } else {
                notice = !network || recoveryLocked ? nil :
                !autoReconnect ? "服务器连接失败 · 自动重连已关闭，请在游戏内确认" :
                status.dialog?.canConfirm==true ? "服务器连接失败 · 等待游戏重连" : "服务器连接失败 · 请在游戏内检查登录提示"
            }
            if serverNotice != notice {
                if let notice {log(notice,category:"连接")}
                serverNotice=notice
            }
            if !wasLocked && recoveryLocked {
                recoveryRemaining=recoveryPolicy.remaining(now:Date().timeIntervalSince1970)
                let reason=replacementMode == .hourly ? "异地登录" : "60 秒内第 2 次异地登录"
                log(reason+" · 暂停攻略和自动重连 1 小时",category:"账号保护")
            }
            var fields:[String:Any]=["locked":recoveryLocked,"redPackets":redPacketEnabled,"fastRedPackets":true,"redPacketDelayMinMs":redPacketDelayRange.lowerBound,"redPacketDelayMaxMs":redPacketDelayRange.upperBound,"idleReward":idleRewardEnabled && (!popupOnlyWhileHunting || running),"blankClose":blankCloseEnabled && (!popupOnlyWhileHunting || running),"areaBossBox":areaBossBoxEnabled && running && !huntPaused,"huntArea":continuity.area ?? 0,"avoidNoKeyBoss":running && continuity.reason != .manual && continuity.reason != .away]
            if let session=status.popupSession {fields["popupAck"]=popupAcks[session] ?? 0}
            fields["watchNetworkRetry"]=networkRecoveryAllowed
            if !recoveryLocked,let dialog=status.dialog,dialog.canConfirm,((dialog.kind=="network" && autoReconnect) || (dialog.kind=="replaced" && allowReplacementRetry)){fields["confirmToken"]=dialog.token}
            // A locked idle assistant must remain read-only, including with older injected runtimes.
            let result = recoveryLocked && wasLocked && status.locked ? data : try await bridge.request("assistRun",fields:fields)
            guard connected,connectionGeneration==connection else{return}
            let updated=try JSONDecoder().decode(AssistStatus.self,from:result)
            recordPopups(updated)
            let loading=status.networkLoading==true && updated.networkLoading==true && status.dialog==nil
            let mayRestart=networkRecoveryAllowed && (loading || (network && updated.dialog?.token==status.dialog?.token))
            if networkRecovery.observe(updated.dialog,allowed:mayRestart,now:ProcessInfo.processInfo.systemUptime,loading:loading) {
                await restartGame(networkRun:generation,networkLoading:loading)
                return
            }
            if let exits=updated.noKeyBossExits,exits>(assistNoKeyExits[updated.session] ?? 0) {log("区域BOSS钥匙已用完，已关闭区域战斗并返回普通首领区域",category:"攻略",data:["钥匙数量":"0","攻略任务":"保留","后续":"继续普通首领巡检"])}
            if let exits=updated.noKeyBossExits {assistNoKeyExits=[updated.session:exits]}
            let changes=packetLedger.merge(updated.packets ?? [])
            if !changes.isEmpty {
                if let data=try? JSONEncoder().encode(packetLedger){try? data.write(to:support.appendingPathComponent("红包记录.json"),options:.atomic)}
                try? packetLedger.readable().write(to:support.appendingPathComponent("红包记录.txt"),atomically:true,encoding:.utf8)
                for packet in changes {
                    let amount=packet.confirmed ? " · 本角色领到 \(packet.myAmount ?? 0) \(packet.moneyName)" : ""
                    log("红包记录：\(packet.channelName) · \(packet.name ?? "聊天红包") · \(packet.result)\(amount)",category:"红包",data:["红包ID":packet.id,"频道":packet.channelName,"类型":packet.name ?? "聊天红包","处理状态":packet.result,"已发出领取请求":packet.attempted ? "是" : "否","服务器已核验":packet.confirmed ? "是" : "否","本角色领取金额":packet.myAmount.map{String($0)} ?? "待核验","货币":packet.moneyName,"红包总额":packet.totalMoney.map{String($0)} ?? "未知","总份数":packet.totalNum.map{String($0)} ?? "未知","剩余份数":packet.remainingNum.map{String($0)} ?? "未知","发现到请求毫秒":packet.requestDelayMs.map{String(Int($0))} ?? "尚未请求"])
                }
            }
            let priorConfirmed=assistConfirmed[updated.session] ?? 0
            if updated.confirmations>priorConfirmed {log(status.dialog?.kind=="replaced" ? "异地登录 · 已触发游戏重试，等待角色恢复" : "已通过游戏原有确认按钮触发登录重试",category:"连接",data:["本次会话自动确认次数":String(updated.confirmations),"动作":"调用原有确认按钮","结果":"已触发重试，等待连接与角色恢复"])}
            assistConfirmed[updated.session]=updated.confirmations
            let previous=assistClaimed[updated.session] ?? 0
            if updated.claimed>previous {log("已核验领取聊天红包 \(updated.claimed-previous) 个（世界/联盟）")}
            assistClaimed[updated.session]=updated.claimed
            if assistClaimed.count>10 {assistClaimed=[updated.session:updated.claimed]}
            if recoveryLocked {
                assistMessage="账号保护中 · 自动重连、红包领取与攻击已暂停"
                await pauseHunt(.account,text:assistMessage)
            } else {
                assistMessage="\(autoReconnect ? "自动重连已开启" : "自动重连已关闭") · \(redPacketEnabled ? "世界/联盟红包监控中 · 待核验 \(updated.queued) 个" : "红包监控已关闭")"
            }
            assistUnsupportedLogged=false
        } catch {
            guard connected,connectionGeneration==connection else{return}
            if error.localizedDescription=="unsupported_operation" {
                assistMessage="当前游戏脚本需更新，重连确认与红包监控尚未启用"
                if !assistUnsupportedLogged {log(assistMessage);assistUnsupportedLogged=true}
            } else {assistMessage=recoveryLocked ? "异地登录保护保持，等待游戏响应" : "连接恢复与红包监控等待游戏响应"}
        }
    }
    @Published private(set) var recoveryRemaining=0
    private func updateRecoveryDeadline(){
        guard recoveryLocked else{recoveryRemaining=0;return}
        let previous=recoveryPolicy.retryAt
        let resumed=recoveryPolicy.retryIfDue(now:Date().timeIntervalSince1970)
        recoveryRemaining=recoveryPolicy.remaining(now:Date().timeIntervalSince1970)
        if resumed || previous != recoveryPolicy.retryAt {saveRecoveryPolicy()}
        if resumed {
            assistMessage=allowReplacementRetry ? "账号保护已满 1 小时，正在核对登录提示" : "账号保护已到期 · 不自动确认异地登录"
            log(assistMessage);recoveryWait?.cancel()
        }
    }
    func unlockRecovery(){
        recoveryPolicy.unlock();saveRecoveryPolicy()
        assistMessage="已手动解除异地登录保护，正在重新检测"
        log(assistMessage);recoveryWait?.cancel()
        Task{await pollAssistance()}
    }
    var areaName:String {snapshot?.areaName ?? regions.first{$0.id==snapshot?.areaId}?.name ?? "等待检测"}
    var keyboardDescription:String {
        if !keyboardEnabled{return "键盘控制已关闭"}
        if !connected{return "方向键 / WASD / 123 / JKL / Q / ESC 等待游戏连接"}
        if !keyboardInputAllowed{return "键盘控制等待输入监控授权"}
        return keyboardActive ? "方向键 / WASD / 123 / JKL / Q / ESC 已开启" : "键盘控制等待游戏就绪"
    }
    var assistanceDescription:String {
        if recoveryLocked {
            let remaining=String(format:"%02d:%02d:%02d",recoveryRemaining/3600,(recoveryRemaining%3600)/60,recoveryRemaining%60)
            return "账号保护中 · "+remaining+(allowReplacementRetry ? " 后重试登录" : " 后解除保护 · 手动登录")
        }
        return connected ? assistMessage : "游戏未连接 · 自动重连、红包与弹窗处理等待连接"
    }
    var hasFreshSnapshot:Bool {connected && lastDetected.map{Date().timeIntervalSince($0)<10} == true}
    var unfilteredRows:[Boss] {
        let area=selectedArea ?? snapshot?.areaId
        if area==snapshot?.areaId && hasFreshSnapshot {return snapshot?.rows ?? []}
        return catalog.filter{$0.area_id==area && [2,3].contains($0.point_type)}.map(\.boss)
    }
    var displayedArea:Int? {selectedArea ?? snapshot?.areaId}
    var rows:[Boss] {unfilteredRows.filter{bossSelection.matches(parts:dropInfo($0)?.parts)}}
    var checkedRowCount:Int {guard let area=displayedArea else{return 0};return rows.filter{bossSelection.checked($0.id,area:area)}.count}
    func bossIsChecked(_ boss:Boss)->Bool {displayedArea.map{bossSelection.checked(boss.id,area:$0)} ?? false}
    func dropInfo(_ boss:Boss)->BossDropInfo? {BossDropInfo.resolved(bossDrops[boss.id],allEquipment:boss.isAreaBoss)}
    func wantsPart(_ id:Int)->Bool {bossSelection.desiredParts.contains(id)}
    var hasPartFilter:Bool {!bossSelection.desiredParts.isEmpty}
    private func knownBossIDs(area:Int)->Set<String> {
        var ids=Set(catalog.filter{$0.area_id==area}.map{"\($0.instance_id)-\($0.point_id)"})
        if snapshot?.areaId==area {ids.formUnion(snapshot?.rows.map(\.id) ?? [])}
        return ids
    }
    private func allowsBoss(_ boss:Boss,area:Int)->Bool {bossSelection.permits(boss.id,area:area,parts:dropInfo(boss)?.parts)}
    private func hasHuntSelection(area:Int)->Bool {
        if snapshot?.areaId==area {return snapshot?.rows.contains{allowsBoss($0,area:area)} == true}
        return catalog.filter{$0.area_id==area}.contains{allowsBoss($0.boss,area:area)}
    }
    private func saveBossSelection(){
        if let data=try? JSONEncoder().encode(bossSelection){UserDefaults.standard.set(data,forKey:"bossSelection")}
        if running,let area=continuity.area,
           (currentHuntBoss.map{!allowsBoss($0,area:area)} == true || !hasHuntSelection(area:area)) {
            selectionStopPending=true;huntArmed=false;currentTarget=nil;currentHuntBoss=nil
            Task{await cancelUnselectedBoss()}
        }
    }
    private func cancelUnselectedBoss()async {
        guard selectionStopPending,!selectionStopBusy,connected else{return}
        selectionStopBusy=true;defer{selectionStopBusy=false}
        do {_ = try await bridge.request("stop");selectionStopPending=false;log("已停止未勾选或不符合部位筛选的目标，保留攻略任务")}
        catch{message="选择已保存，等待游戏确认停止原目标"}
    }
    func setBossChecked(_ boss:Boss,_ selected:Bool){
        guard let area=displayedArea else{return}
        bossSelection.set(boss.id,area:area,selected:selected,knownIDs:knownBossIDs(area:area));saveBossSelection()
    }
    func setVisibleBossesChecked(_ selected:Bool){
        guard let area=displayedArea else{return}
        bossSelection.setVisible(Set(rows.map(\.id)),area:area,selected:selected,knownIDs:knownBossIDs(area:area));saveBossSelection()
    }
    func setWantedPart(_ id:Int,_ selected:Bool){
        if selected {bossSelection.desiredParts.insert(id)} else{bossSelection.desiredParts.remove(id)}
        saveBossSelection()
    }
    func clearPartFilter(){bossSelection.desiredParts=[];saveBossSelection()}
    var isCurrentArea:Bool {selectedArea==nil || selectedArea==snapshot?.areaId}
    var canStart:Bool {checkedRowCount>0 && !selectionStopPending && !targetingEnabled && connected && !working && !running && isCurrentArea && (snapshot?.areaId ?? 0)>0 && snapshot?.location != nil && (snapshot?.runtimeVersion ?? 0)>=3}
    var locationDescription:String {
        if !hasFreshSnapshot {return "角色未就绪或数据已过期 · 列表等待重新检测"}
        guard let location=snapshot?.location else{return connected ? "需重新注入以启用当前位置检测" : "等待游戏连接"}
        let coordinate=location.heroPos.map{String(format:" · 坐标 %.0f, %.0f",$0.x,$0.z)} ?? ""
        return "当前位置：\(location.name)" + (location.kind == "dungeon" ? " · 副本中" : "") + coordinate
    }
    func fieldName(_ boss:Boss)->String {catalog.first{$0.instance_id==boss.insId && $0.point_id==boss.pointId}?.field_name ?? "地图 \(boss.insId)"}
    func log(_ text:String,category:String?=nil,data:[String:String]=[:]) {
        activities.insert(Activity(text:text),at:0);if activities.count>150{activities.removeLast()}
        let event=EventRecord(time:Date(),category:category ?? EventRecord.category(for:text),title:text,data:data)
        eventHistory.insert(event,at:0);if eventHistory.count>3000{eventHistory.removeLast(eventHistory.count-3000)}
        let formatter=ISO8601DateFormatter();formatter.timeZone=TimeZone.current
        let line="\(formatter.string(from:event.time)) \(text)\n"
        appendLog(Data(line.utf8),to:support.appendingPathComponent("Activity.log"))
        if var encoded=try? JSONEncoder().encode(event){encoded.append(10);appendLog(encoded,to:support.appendingPathComponent("Events.jsonl"))}
    }
    private func appendLog(_ data:Data,to url:URL){
        if !FileManager.default.fileExists(atPath:url.path){FileManager.default.createFile(atPath:url.path,contents:nil,attributes:[.posixPermissions:0o600])}
        if let file=try? FileHandle(forWritingTo:url){_ = try? file.seekToEnd();try? file.write(contentsOf:data);try? file.close()}
    }
    func readSnapshot()async throws {
        let connection=connectionGeneration
        let data=try await bridge.request("list");let value=try JSONDecoder().decode(Snapshot.self,from:data)
        guard connected,connectionGeneration==connection else{throw BridgeFailure(message:"游戏连接已更新，等待重新检测")}
        keyboardActive=value.keyboard?.enabled ?? false
        keyboardController?.enabled=keyboardActive && keyboardPreferred
        if FileManager.default.fileExists(atPath:support.appendingPathComponent("KeyboardProbe.enabled").path) {
            try? data.write(to:support.appendingPathComponent("KeyboardProbe.json"),options:.atomic)
        }
        progress.observe(value,now:ProcessInfo.processInfo.systemUptime)
        if let key=value.areaBossKey,key != lastAreaBossKey {
            log("区域BOSS钥匙：\(key.count) / \(key.limit.map{String($0)} ?? "—")",category:"攻略",data:["钥匙物品编号":String(key.itemId),"当前数量":String(key.count),"此前数量":lastAreaBossKey.map{String($0.count)} ?? "首次检测"])
            if let encoded=try? JSONEncoder().encode(key){try? encoded.write(to:support.appendingPathComponent("BOSS钥匙记录.json"),options:.atomic)}
            lastAreaBossKey=key
        }
        snapshot=value
        if let script=value.scriptIdentity {cacheMessage="游戏已连接 · \(script)"}
        if let values=value.areas {regions=values}
        if selectedArea==nil {selectedArea=value.areaId}
        lastDetected=Date()
        if !running,let area=savedHuntArea {savedHuntArea=nil;beginHunt(area:area)}
        if keyboardPreferred && !keyboardActive && !keyboardWorking {
            await setKeyboard(true,remember:false)
        }
    }
    func setKeyboard(_ enabled:Bool,remember:Bool=true)async {
        guard connected,!keyboardWorking else{return}
        keyboardWorking=true;defer{keyboardWorking=false}
        do {
            if !enabled {continuity.manualInput(pressed:false,now:ProcessInfo.processInfo.systemUptime)}
            let data=try await bridge.request("keyboardMode",fields:["enabled":enabled,"preserveNavigation":true])
            let state=try JSONDecoder().decode(KeyboardStatus.self,from:data)
            if remember {keyboardPreferred=enabled;keyboardEnabled=enabled;UserDefaults.standard.set(enabled,forKey:"keyboardPreferred")}
            keyboardActive=state.enabled
            keyboardController?.enabled=state.enabled && keyboardPreferred
            message=state.enabled ? "方向键 / WASD 已开启，请切回游戏窗口" : "方向键 / WASD 已关闭"
            log(message)
        }catch{errorText="方向键设置失败：\(error.localizedDescription)。旧版脚本需要重新注入。"}
    }
    func detect()async {
        guard connected,!working else{return};working=true;defer{working=false}
        do{
            _=try await bridge.request("refresh");try await Task.sleep(nanoseconds:600_000_000)
            try await readSnapshot();selectedArea=snapshot?.areaId;refreshTime=Date()
            message="已检测 \(areaName) · \(snapshot?.rows.count ?? 0) 个首领"
            log(message)
        }catch{errorText=error.localizedDescription;message="检测未完成"}
    }
    private struct CacheStamp:Equatable {
        let candidate:GameCachePolicy.Candidate
        let modified:Date?
        let size:Int?
    }
    @Published var autoAdapt=UserDefaults.standard.object(forKey:"autoAdapt") as? Bool ?? true {
        didSet {UserDefaults.standard.set(autoAdapt,forKey:"autoAdapt");adaptation.cancel()}
    }
    @Published private(set) var compatibility="正在检查游戏兼容性…"
    private var lastScan:CacheStamp?
    private var adaptation=AutoAdaptSchedule()
    private var retryInspectionAfter:Date?
    private var canAutoAdapt:Bool {
        autoAdapt && !connected && !recoveryLocked && !targetingEnabled &&
        (!running || (huntPaused && !continuity.movementHeld && continuity.reason != .manual &&
                      ProcessInfo.processInfo.systemUptime<restartAdaptUntil)) &&
        bridge.port != 0 && injector.gameRunning && !UpdateController.shared.installing
    }
    private func monitorCache()async {
        guard !working else{adaptation.cancel();return}
        if let retryInspectionAfter,retryInspectionAfter>Date(){return}
        do {
            let item=try injector.current()
            let info=try item.target.resourceValues(forKeys:[.contentModificationDateKey,.fileSizeKey])
            let stamp=CacheStamp(candidate:item,modified:info.contentModificationDate,size:info.fileSize)
            if stamp != lastScan {
                adaptation.cancel()
                compatibility="正在检查 \(item.script)…"
                let checked=try await injector.inspect(item)
                guard !working,try injector.current()==item else{return}
                lastScan=stamp
                injected=checked.installed
                let kind=checked.selection.profile.resource == nil ? "本机接口检查通过" : "内置适配"
                compatibility="勇者联盟 1.16.3 · \(item.script) · \(kind) · \(injected ? "已注入" : "未注入")"
            }
            guard !connected else{adaptation.cancel();return}
            cacheMessage=compatibility
            let handled=UserDefaults.standard.bool(forKey:"adapted."+item.id)
            guard let seconds=adaptation.remaining(id:item.id,eligible:!injected && canAutoAdapt,
                                                    handled:handled,now:ProcessInfo.processInfo.systemUptime) else {
                if !injected && handled {cacheMessage+=" · 如需再次使用，请手动注入"}
                return
            }
            if seconds>0 {
                cacheMessage="\(item.script) 兼容 · \(seconds) 秒后自动备份、注入并重启游戏，可在设置关闭"
                return
            }
            adaptation.cancel()
            await inject(automatic:item)
        } catch {
            adaptation.cancel()
            lastScan=nil
            retryInspectionAfter=Date().addingTimeInterval(15)
            compatibility="适配已暂停 · "+error.localizedDescription
            if !connected {cacheMessage=compatibility;injected=false}
        }
    }
    func inject(automatic:GameCachePolicy.Candidate?=nil)async {
        guard !working,bridge.port != 0 else{return};working=true;defer{working=false}
        if running {await pauseHunt(.maintenance,text:"正在更新脚本，任务保持，完成后自动恢复")}
        defer{lastScan=nil;retryInspectionAfter=nil;adaptation.cancel()}
        do {
            if let item=automatic {
                guard canAutoAdapt else{return}
                // Persist before shutdown so an unsuccessful restart cannot loop.
                UserDefaults.standard.set(true,forKey:"adapted."+item.id)
            }
            message="正在识别当前版本并备份注入…"
            try await injector.inject(port:bridge.port,token:bridge.token,automatic:automatic,canRestart:{self.canAutoAdapt})
            injected=true
            message="脚本已写入，等待游戏连接验证"
            log("当前版本脚本已写入，原始缓存已分版本备份；游戏已重启，等待连接验证")
        } catch {message="注入未完成";errorText=error.localizedDescription}
    }
    func restore()async {
        guard !working else{return};working=true;defer{working=false};if running {await pauseHunt(.maintenance,text:"正在还原脚本，任务保持，等待可用连接")}
        defer{lastScan=nil;retryInspectionAfter=nil;adaptation.cancel()}
        do {
            let id=try await injector.restore()
            UserDefaults.standard.set(true,forKey:"adapted."+id)
            injected=false
            message="已还原原始脚本"
            log("原始缓存已还原，游戏已重启")
        }
        catch{errorText=error.localizedDescription}
    }
    private func dummySample() async throws -> DummySample {
        let state = try await bridge.request("exploreState")
        let ui = try await bridge.request("exploreUI")
        return try DummySample(state: state, ui: ui)
    }

    // Send only the game's existing forward action. Never generate system key events.
    private func dummyAmbush() async throws -> Data {
        dummyMoving = true
        defer { dummyMoving = false }
        let connection = connectionGeneration, manual = manualKeyGeneration
        let initial = try await dummySample()
        guard initial.canStart else { throw BridgeFailure(message: "需在木桩旁开启自动，等待伏击就绪并关闭弹窗") }
        let clock = ContinuousClock()
        let start = clock.now
        var last = initial, sent = false
        func release() async throws {
            if sent && connected && connectionGeneration == connection && manualKeyGeneration == manual {
                _ = try await bridge.request("keyboardKeys", fields: ["keys": [Int]()])
            }
        }
        do {
            while last.phase == "ready" && last.distance < 12 && start.duration(to: clock.now) < .milliseconds(2350) {
                guard connected, connectionGeneration == connection, manualKeyGeneration == manual,
                      keyboardActive, keyboardPreferred, !keyboardWorking, keyboardSendTask == nil,
                      !working, !running, !targetingEnabled, !recoveryLocked,
                      last.movementAllowed, last.eid == initial.eid else {
                    throw BridgeFailure(message: "移动中断，请核对木桩、键盘与游戏状态")
                }
                sent = true
                let data = try await bridge.request("keyboardKeys", fields: ["keys": [38]])
                let status = try JSONDecoder().decode(KeyboardStatus.self, from: data)
                guard status.pressed == [38] else { throw BridgeFailure(message: "游戏未接受前进") }
                try await Task.sleep(nanoseconds: 85_000_000)
                last = try await dummySample()
            }
        } catch {
            try? await release()
            throw error
        }
        try await release()
        guard connectionGeneration == connection, manualKeyGeneration == manual, last.eid == initial.eid else {
            throw BridgeFailure(message: "木桩或控制状态已更改")
        }
        return try JSONEncoder().encode(last)
    }

    private func queueKeyboard(_ keys:[Int]) {
        guard connected,keyboardActive,keyboardPreferred else{return}
        manualKeyGeneration += 1
        pendingKeyboardKeys=keys
        guard keyboardSendTask==nil else{return}
        let connection=connectionGeneration
        keyboardSendTask=Task { [weak self] in
            guard let self else{return}
            defer{self.keyboardSendTask=nil}
            while let keys=self.pendingKeyboardKeys {
                self.pendingKeyboardKeys=nil
                guard self.connected,self.connectionGeneration==connection,self.keyboardActive,self.keyboardPreferred else{return}
                do {
                    let data=try await self.bridge.request("keyboardKeys",fields:["keys":keys])
                    guard self.connectionGeneration==connection else{return}
                    let status=try JSONDecoder().decode(KeyboardStatus.self,from:data)
                    if let result=status.escape,result.at != self.lastEscapeAt {
                        self.lastEscapeAt=result.at
                        if result.action == "dungeonExit" {self.log("ESC：已触发副本退出按钮",category:"键盘")}
                        else {self.log(result.closed ? "ESC：已触发页面返回（\(result.viewId ?? 0)）" : "ESC：未执行返回（\(result.reason ?? "未知")，页面\(result.viewId ?? 0)）")}
                    }
                    if let result=status.action,result.at != self.lastKeyboardActionAt {
                        self.lastKeyboardActionAt=result.at
                        if result.code != 32 || result.requested {
                            let label=result.code==32 ? "空格确认退出副本" : result.code==81 ? "Q 自动战斗" : "宠物技能 \(result.code-48)"
                            self.log(result.requested ? "\(label)：已交给游戏原生按钮处理" : "\(label)：未执行（\(result.reason ?? "未知")）",category:"键盘")
                        }
                    }
                    let pressed = !(status.pressed ?? []).isEmpty
                    let wasHeld=self.continuity.movementHeld
                    if self.running,(!pressed && wasHeld) || ([1,5].contains(status.sceneType ?? -1) && self.snapshot?.areaId==self.continuity.area) {
                        self.continuity.manualInput(pressed:pressed,now:ProcessInfo.processInfo.systemUptime)
                        if pressed || wasHeld {
                            await self.pauseHunt(.manual,text:"手动移动中；松键60秒后自动恢复攻略",restartDelay:false)
                        }
                    }
                }catch{
                    guard self.connectionGeneration==connection else{return}
                    self.keyboardActive=false;self.keyboardController?.enabled=false
                    self.continuity.manualInput(pressed:false,now:ProcessInfo.processInfo.systemUptime)
                    self.log("按键连接暂不可用，保留开启设置，检测恢复后自动重试")
                }
            }
        }
    }
    private func pauseHunt(_ reason:HuntContinuity.PauseReason,text:String,restartDelay:Bool=false)async {
        guard running else{return}
        let wasArmed=huntArmed
        let changed=continuity.reason != reason || !huntPaused
        continuity.pause(reason,now:ProcessInfo.processInfo.systemUptime,restartDelay:restartDelay)
        huntPaused=true;huntArmed=false;currentTarget=nil;message=text
        if changed {log(text)}
        if wasArmed && connected {
            _ = try? await bridge.request("suspendHunt")
        }
    }
    var canResumeHunt:Bool {running && huntPaused && !working && !targetingEnabled && continuity.area.map{hasHuntSelection(area:$0)} == true}
    func resumeHunt(){
        guard canResumeHunt else{return}
        if recoveryLocked {unlockRecovery()}
        guard continuity.requestResume() else{message="请先松开方向键 / WASD，再点立即继续";return}
        message="正在重新检测场景并继续攻略…"
        log("手动立即继续：跳过恢复倒计时，重新核对场景")
        recoveryWait?.cancel()
    }
    private func waitForRecovery()async {
        let wait=Task<Void,Never> {try? await Task.sleep(nanoseconds:3_000_000_000)}
        recoveryWait=wait
        await wait.value
        recoveryWait=nil
    }
    func prepareForExit()async {
        restartTask?.cancel()
        targetTask?.cancel()
        if connected {_ = try? await bridge.request("targetMode",fields:["enabled":false])}
        assistTask?.cancel()
        // Keep the saved task for permission-driven relaunch and app updates.
        generation+=1;huntTask?.cancel();recoveryWait?.cancel()
        if connected {_ = try? await bridge.request("suspendHunt")}
    }
    private func isHunting(_ run:Int)->Bool {running && run==generation && !Task.isCancelled}
    private func waitForHuntArea(_ area:Int,run:Int)async throws {
        var transfer=PartyExitTransfer()
        while isHunting(run) {
            if selectionStopPending {
                await cancelUnselectedBoss();await waitForRecovery();continue
            }
            if working {
                await waitForRecovery();continue
            }
            if targetingEnabled {
                await pauseHunt(.manual,text:"附近怪物选择已开启 · 首领巡检暂停，关闭后恢复")
                await waitForRecovery();continue
            }
            if recoveryLocked {
                await pauseHunt(.account,text:"异地登录保护中 · 任务保留")
                await waitForRecovery();continue
            }
            if serverNotice != nil {
                try await Task.sleep(nanoseconds:500_000_000)
                continue
            }
            if artifactCheckPending {
                if try await checkStartupArtifact(area:area,run:run) {
                    try await Task.sleep(nanoseconds:500_000_000)
                    continue
                }
                guard isHunting(run),!working,!selectionStopPending,!targetingEnabled,!recoveryLocked else{continue}
            }
            if await checkPartyReturn(run:run) {
                try await Task.sleep(nanoseconds:700_000_000)
                continue
            }
            try Task.checkCancellation()
            // During raid scene transitions a full wild snapshot may be unavailable.
            if try await checkRaid(area:area,run:run) {
                try await Task.sleep(nanoseconds:800_000_000)
                continue
            }
            do {try await readSnapshot()}
            catch where connected && partyManaged && partyAwaitingSync && error.localizedDescription=="game_not_ready" {
                await probePartySync(area:area,run:run)
                message=partyLeaving ? "等待退队确认" : "队伍切图中 · 等待同步"
                try await Task.sleep(nanoseconds:500_000_000)
                continue
            }
            catch where connected && error.localizedDescription=="game_not_ready" &&
                transfer.pending(now:ProcessInfo.processInfo.systemUptime) {
                try await Task.sleep(nanoseconds:500_000_000)
                continue
            }
            try Task.checkCancellation()
            guard isHunting(run),let current=snapshot else{throw CancellationError()}
            if partyRecoveryPending,current.location?.kind=="wild",current.location?.ready==true,
               current.isTeleporting != true,!working {
                partyRecoveryPending=false
                if current.party?.inTeam==false,!targetingEnabled,!recoveryLocked,!selectionStopPending,
                   [.maintenance,.connection,.unavailable].contains(continuity.reason) {
                    continuity.requestResume()
                }
            }
            if HuntLocationGate.partyLoading(current,managed:partyManaged) {
                await probePartySync(area:area,run:run)
                message=partyLeaving ? "等待退队确认" : "队伍切图中 · 等待同步"
                try await Task.sleep(nanoseconds:500_000_000)
                continue
            }
            if transfer.loading(current,area:area,now:ProcessInfo.processInfo.systemUptime) {
                message="已离队 · 等待返回普通首领区域"
                try await Task.sleep(nanoseconds:500_000_000)
                continue
            }
            if partySettings.enabled && continuity.canResume(now:ProcessInfo.processInfo.systemUptime)
                && !working && !targetingEnabled && !recoveryLocked && !selectionStopPending
                && current.location?.kind=="wild" && current.location?.ready==true && current.isTeleporting != true {
                let confirmingExit=partyManaged && partyLeaving
                if try await checkParty(current,area:area,run:run) {
                    if confirmingExit && !partyManaged && !manualPartyHold {
                        transfer.leftTeam(current,area:area,now:ProcessInfo.processInfo.systemUptime)
                    } else if partyManaged {transfer=PartyExitTransfer()}
                    currentTarget=nil;currentHuntBoss=nil;huntArmed=false
                    if partyManaged {continuity.resumed();huntPaused=false}
                    message=manualPartyHold ? "当前队伍未接管 · 请在游戏中离队，随后自动继续" : "自动组队 · 巡检中"
                    try await Task.sleep(nanoseconds:1_000_000_000)
                    continue
                }
                guard isHunting(run),!working,!targetingEnabled,!recoveryLocked,!selectionStopPending,
                      continuity.canResume(now:ProcessInfo.processInfo.systemUptime) else{continue}
            }
            switch HuntLocationGate.evaluate(current,area:area) {
            case .unsupported:
                throw BridgeFailure(message:"等待支持副本检测的脚本连接")
            case .away:
                let name=regions.first{$0.id==area}?.name ?? "原区域"
                await pauseHunt(.away,text:"\(current.location?.name ?? "其他场景")中 · 任务保持，等待返回\(name)")
            case .transition:
                await pauseHunt(.unavailable,text:"场景加载中 · 任务保持，每3秒检测，60秒后尝试恢复")
            case .ready:
                if !hasHuntSelection(area:area){
                    huntPaused=true;huntArmed=false;message="没有勾选符合部位筛选的首领 · 任务保留，等待选择"
                    await waitForRecovery();continue
                }
                if progress.stalled(now:ProcessInfo.processInfo.systemUptime) {
                    await pauseHunt(.stalled,text:"游戏画面暂未推进 · 任务保持，每3秒检测，等待恢复后继续")
                } else if continuity.canResume(now:ProcessInfo.processInfo.systemUptime) {
                    if !huntArmed {
                        _=try await bridge.request("refresh")
                        try await Task.sleep(nanoseconds:600_000_000)
                        try await readSnapshot();try Task.checkCancellation()
                        guard isHunting(run),let latest=snapshot else{throw CancellationError()}
                        guard !selectionStopPending,!targetingEnabled,!working,!recoveryLocked,hasHuntSelection(area:area),continuity.canResume(now:ProcessInfo.processInfo.systemUptime),HuntLocationGate.evaluate(latest,area:area) == .ready else{continue}
                        do {_=try await bridge.request("attackMode",fields:["areaId":area])}
                        catch {if error.localizedDescription == "hunt_scene_unavailable" {continue};throw error}
                        guard isHunting(run) else{throw CancellationError()}
                        guard !selectionStopPending,!targetingEnabled,!working,!recoveryLocked,hasHuntSelection(area:area),continuity.canResume(now:ProcessInfo.processInfo.systemUptime) else{continue}
                        huntArmed=true;refreshTime=Date()
                        if huntPaused {log("角色与场景已就绪，重新检测并自动继续\(areaName)攻略")}
                        continuity.resumed();huntPaused=false;message="自动攻略中"
                    }
                    return
                } else {
                    let remaining=continuity.remaining(now:ProcessInfo.processInfo.systemUptime)
                    message=continuity.movementHeld ? "手动移动中 · 任务保持，松键60秒后自动继续" : "任务保持 · 每3秒检测，\(remaining)秒后尝试恢复攻略"
                }
            }
            await waitForRecovery()
        }
        throw CancellationError()
    }
    private func startBackgroundActivity(){
        if backgroundActivity==nil {
            backgroundActivity=ProcessInfo.processInfo.beginActivity(options:[.userInitiated,.automaticTerminationDisabled],reason:"用户正在自动攻略首领，保持后台运行")
        }
    }

    func startAttack(){
        guard canStart,let area=snapshot?.areaId else{return}
        beginHunt(area:area)
    }
    private func beginHunt(area:Int){
        guard !running,area>0 else{return}
        UserDefaults.standard.set(area,forKey:"continuousHuntArea")
        flashStart=Date();flashCount=0;plainOrange=0;unknownDrops=0;flashSummary="等待掉落记录"
        manualPartyHold=false;partyResume=nil;partyLeaving=false;partyAwaitingSync=false;partyRecoveryPending=false;partyManaged=false;partyExit=false;partyStatus="等待组队检查"
        artifactCheckPending=autoIdleArtifact;artifactWaitStart=nil
        artifactStatus=autoIdleArtifact ? "等待检查神器方案" : "保留当前神器方案"
        nextRaidCheck=0;raidBusy=false
        generation+=1;let run=generation;continuity.start(area:area);huntPaused=false;huntArmed=false;stopPending=false;verified=0;currentTarget=nil
        startRestartSchedule()
        startBackgroundActivity()
        message="自动攻略中";log("启动持续巡检：每3秒检测，异常60秒重试，仅手动停止结束任务")
        huntTask=Task { [weak self] in
            guard let self else{return}
            var retry=HuntRetryPolicy()
            var lastError="";var lastErrorTime=Date.distantPast
            while self.isHunting(run) {
                do{
                    try await self.waitForHuntArea(area,run:run)
                    if Date().timeIntervalSince(self.refreshTime)>15 {
                        _=try await self.bridge.request("refresh");self.refreshTime=Date()
                        try await Task.sleep(nanoseconds:500_000_000)
                        try await self.readSnapshot()
                    }
                    guard self.isHunting(run) else{break}
                    guard let current=self.snapshot else{throw BridgeFailure(message:"等待场景数据恢复")}
                    guard HuntLocationGate.evaluate(current,area:area) == .ready else{continue}
                    guard !self.selectionStopPending,!self.targetingEnabled,!self.working,!self.recoveryLocked,self.continuity.canResume(now:ProcessInfo.processInfo.systemUptime),self.huntArmed else{continue}
                    let ready=current.rows.filter{self.allowsBoss($0,area:area) && $0.status=="ready" && (!$0.isAreaBoss || (self.areaBossEnabled && ($0.keyCount ?? 0)>0))}
                    let candidates=ready.filter{retry.eligible($0.id,now:ProcessInfo.processInfo.systemUptime)}
                    let target=candidates.first{$0.isAreaBoss} ?? candidates.first{$0.insId==10000+current.fieldId} ?? candidates.first
                    guard let target else{
                        self.currentTarget=nil;self.message=ready.isEmpty ? (current.areaBossKey?.count==0 ? "区域BOSS钥匙已用完 · 等待普通首领刷新" : "等待首领刷新…") : "保持巡检，等待暂缓目标重试…"
                        try await Task.sleep(nanoseconds:3_000_000_000);continue
                    }
                    self.currentHuntBoss=target;self.currentTarget=target.name;self.message="正在前往 \(target.name)"
                    do {_=try await self.bridge.request("goto",fields:["areaId":area,"bossId":target.bossId,"insId":target.insId,"pointId":target.pointId])}
                    catch {if error.localizedDescription == "hunt_scene_unavailable" {continue};throw error}
                    self.log("前往 \(self.fieldName(target)) · \(target.name)")
                    let budget:TimeInterval=target.isAreaBoss ? 600 : 75
                    var remaining=budget;var passed=false;var interrupted=false
                    var recovery=PartyRouteRecovery()
                    var previousGameTime=current.location?.gameTime
                    while remaining>0 && self.isHunting(run) {
                        let started=ProcessInfo.processInfo.systemUptime
                        try await Task.sleep(nanoseconds:2_000_000_000);try Task.checkCancellation();try await self.readSnapshot()
                        guard self.isHunting(run),let value=self.snapshot else{break}
                        if !self.allowsBoss(target,area:area) {self.selectionStopPending=true;await self.cancelUnselectedBoss();interrupted=true;break}
                        if self.targetingEnabled {interrupted=true;break}
                        if self.partyManaged && (self.partyExit || value.party?.leader == false) {interrupted=true;break}
                        if target.isAreaBoss,value.areaBossKey?.count==0 {
                            self.log("区域BOSS钥匙已用完，取消当前区域BOSS目标，继续普通首领巡检")
                            _=try await self.bridge.request("assistRun",fields:["avoidNoKeyBoss":true,"huntArea":area,"locked":self.recoveryLocked])
                            interrupted=true;self.currentTarget=nil;break
                        }
                        if let route=value.navigation,route.bossId==target.bossId {
                            if route.phase=="blocked" {throw BridgeFailure(message:route.error ?? "游戏未接受寻路")}
                            if route.phase=="attacking" {self.message="已到达 \(target.name) · 自动攻击中"}
                            else if route.phase=="moving" {self.message="正在前往 \(target.name)"}
                        }
                        let gate=HuntLocationGate.evaluate(value,area:area)
                        if self.working || !self.huntArmed || self.continuity.reason != nil || gate == .away {interrupted=true;break}
                        if gate == .transition {
                            recovery.resetPosition()
                            previousGameTime=value.location?.gameTime;continue
                        }
                        guard gate == .ready else{throw BridgeFailure(message:"当前脚本不支持位置检测，请重新注入")}
                        if let row=value.rows.first(where:{$0.id==target.id}),row.status=="cooldown",(row.cdSeconds ?? 0)>0 {
                            passed=true;retry.succeeded(target.id);self.verified+=1;self.log("已核验冷却：\(target.name)");break
                        }
                        if self.partyManaged, value.party?.leader == true, !self.partyExit, !self.recoveryLocked,
                           !self.selectionStopPending, recovery.shouldRefresh(target,elapsed:budget-remaining) {
                            if (try? await self.bridge.request("refresh")) != nil {
                                self.refreshTime=Date()
                                self.log("带队等待超过 15 秒，复核首领冷却 · "+target.name)
                            }
                            // Use the next snapshot before deciding whether to move.
                        } else if self.partyManaged, value.party?.leader == true,
                                  value.navigation?.phase != "attacking",
                                  let live=value.rows.first(where:{$0.id==target.id}),
                                  PartyRouteRecovery.allowsRetry(live,fieldId:value.fieldId),
                                  recovery.shouldProbe(value.location,regional:live.isAreaBoss) {
                            let data=try? await self.bridge.request("exploreState")
                            let probe=data.flatMap{try? JSONDecoder().decode(PartyRouteProbe.self,from:$0)}
                            guard self.isHunting(run), self.partyManaged, !self.partyExit, !self.working,
                                  !self.targetingEnabled, !self.selectionStopPending, self.continuity.reason == nil,
                                  self.huntArmed, !self.recoveryLocked, self.allowsBoss(target,area:area) else {
                                interrupted=true;break
                            }
                            if let probe, probe.canRetry(live,at:value.location) {
                                recovery.markRetried()
                                let reason=probe.idle ? "带队原地停留且无寻路或附近敌人" : "带队切图后仅剩当前首领标记，角色未移动"
                                self.log(reason+"，补发一次前往 "+target.name)
                                _=try await self.bridge.request("goto",fields:["areaId":area,"bossId":target.bossId,"insId":target.insId,"pointId":target.pointId])
                                continue
                            }
                            self.log("带队原地复核第 \(recovery.probes) 次 · "+target.name+" · "+(probe?.holdReason ?? "未读到寻路状态"))
                        }
                        let elapsed=ProcessInfo.processInfo.systemUptime-started
                        if let before=previousGameTime,let after=value.location?.gameTime {
                            previousGameTime=after
                            if after<=before {
                                if self.progress.stalled(now:ProcessInfo.processInfo.systemUptime) {await self.pauseHunt(.stalled,text:"游戏画面暂未推进 · 保留任务，等待恢复后继续");interrupted=true;break}
                                self.message="游戏暂未推进，保持攻略并等待恢复…";continue
                            }
                            remaining-=min(elapsed,(after-before)/1000)
                        } else {remaining-=elapsed}
                    }
                    guard self.isHunting(run) else{break}
                    if interrupted {self.currentTarget=nil;self.currentHuntBoss=nil;continue}
                    if !passed {
                        let delay=retry.deferTarget(target.id,now:ProcessInfo.processInfo.systemUptime)
                        self.log("\(target.name)暂未进入冷却，暂缓\(Int(delay))秒；继续巡检其他首领")
                        _=try await self.bridge.request("suspendHunt")
                        self.huntArmed=false;self.currentTarget=nil
                    }
                }catch is CancellationError {break}catch{
                    guard self.isHunting(run) else{break}
                    if self.partyManaged && self.connected && error.localizedDescription=="game_not_ready" {
                        self.message="队伍切图中 · 等待同步"
                        try? await Task.sleep(nanoseconds:500_000_000)
                        continue
                    }
                    await self.pauseHunt(self.connected ? .unavailable : .connection,text:self.connected ? "游戏暂未就绪 · 任务保持，每3秒检测，60秒后重试" : "游戏连接中断 · 任务保持，每3秒检测，60秒后重试",restartDelay:true)
                    if lastError != error.localizedDescription || Date().timeIntervalSince(lastErrorTime)>30 {
                        self.log("攻略等待恢复：\(error.localizedDescription)");lastError=error.localizedDescription;lastErrorTime=Date()
                    }
                    do{try await Task.sleep(nanoseconds:3_000_000_000)}catch{break}
                }
            }
        }
    }
    func openGame()async {
        guard !working else{return}
        working=true;defer{working=false}
        do {try await injector.openGame();log("已请求打开游戏，等待连接")}
        catch {errorText="打开游戏失败：\(error.localizedDescription)"}
    }
    func restartGame(recoveringParty run:Int?=nil,networkRun:Int?=nil,networkLoading:Bool=false)async {
        guard !working else{return}
        working=true;scheduledRestartInProgress=true
        defer{working=false;scheduledRestartInProgress=false}
        if let networkRun {
            let connection=connectionGeneration
            let reason=networkLoading ? "网络重试后加载持续 90 秒" : "网络重连提示持续 90 秒"
            await pauseHunt(.maintenance,text:reason+" · 正在重启游戏，保留攻略任务")
            guard isHunting(networkRun),connected,autoReconnect,!recoveryLocked,!targetingEnabled,
                  !continuity.movementHeld,continuity.reason == .maintenance,
                  let data=try? await bridge.request("assistStatus"),
                  let state=try? JSONDecoder().decode(AssistStatus.self,from:data),
                  !state.locked,
                  isHunting(networkRun),connected,connectionGeneration==connection,autoReconnect,!recoveryLocked,!targetingEnabled,
                  !selectionStopPending,!UpdateController.shared.installing,
                  !continuity.movementHeld,continuity.reason == .maintenance else{return}
            if networkLoading {
                guard state.networkLoading==true,state.dialog==nil else{return}
            } else {
                guard let dialog=state.dialog,dialog.kind=="network",dialog.canConfirm,[1137,1183].contains(dialog.id) else{return}
            }
        } else if running {
            await pauseHunt(.maintenance,text:run == nil ? "正在手动重启游戏，攻略任务保留" : "已空队但队长场景残留 20 秒 · 重启游戏恢复本人地图")
        }
        if let run, !isHunting(run) || !partyLeaving || recoveryLocked || targetingEnabled || continuity.movementHeld {return}
        do {
            try await injector.restartGame()
            if running {
                restartAdaptUntil=ProcessInfo.processInfo.systemUptime+180
                restartSchedule.restarted(now:Date());saveRestartDeadline();restartRemaining=restartSchedule.remaining(now:Date())
            }
            if let run,isHunting(run) {
                partyRecoveryPending=true;partyLeaving=false
                log("退队切图恢复 · 游戏已重启，等待核验本人地图")
            } else if networkRun != nil {log("断线恢复 · 游戏已重启，等待角色就绪")}
            else if run == nil {log("手动重启游戏完成，等待连接与角色恢复")}
        } catch {errorText="重启游戏失败：\(error.localizedDescription)"}
    }
    private var scheduledRestartAllowed:Bool {
        running && !Task.isCancelled && restartRemaining==0 && serverNotice==nil &&
        !raidBusy && !partyManaged && !working && !recoveryLocked && !targetingEnabled &&
        !continuity.movementHeld && !UpdateController.shared.installing
    }
    private func raidAllowsRestart() async -> Bool {
        guard connected else {return true}
        let run=generation
        let status=try? await bridge.request("raidStatus")
        guard isHunting(run),connected,scheduledRestartAllowed else {return false}
        let wasWaiting=restartRaidGuard.waiting
        let wait=restartRaidGuard.shouldWait(status:status,now:ProcessInfo.processInfo.systemUptime,autoRaid:autoRaid)
        if restartRaidGuard.waiting && !wasWaiting {log("定时重启已到时，等待突袭结算后再重启")}
        return !wait
    }
    private func startRestartSchedule(){
        restartTask?.cancel()
        restartRaidGuard=RestartRaidGuard()
        let saved=UserDefaults.standard.object(forKey:"huntRestartDeadline") as? Date
        restartSchedule.start(now:Date(),savedDeadline:saved,interval:TimeInterval(restartIntervalMinutes*60))
        saveRestartDeadline()
        restartRemaining=restartSchedule.remaining(now:Date())
        restartTask=Task { [weak self] in
            while !Task.isCancelled {
                guard let self,self.running else{return}
                self.restartRemaining=self.restartSchedule.remaining(now:Date())
                if self.scheduledRestartAllowed,await self.raidAllowsRestart(),self.scheduledRestartAllowed {
                    self.working=true;self.scheduledRestartInProgress=true
                    await self.pauseHunt(.maintenance,text:"定时重启已到时，正在重启游戏；任务保留")
                    // Stop may have been pressed while suspendHunt was awaiting its reply.
                    if self.running && !Task.isCancelled {
                        do {
                            try await self.injector.restartGame()
                            self.restartAdaptUntil=ProcessInfo.processInfo.systemUptime+180
                            self.restartSchedule.restarted(now:Date())
                            self.log("定时重启游戏完成，等待连接与角色恢复后继续攻略")
                        } catch {
                            self.restartSchedule.failed(now:Date())
                            self.log("定时重启失败，60秒后重试：\(error.localizedDescription)")
                        }
                        if self.running {self.saveRestartDeadline()}
                    }
                    self.scheduledRestartInProgress=false;self.working=false
                    self.restartRemaining=self.restartSchedule.remaining(now:Date())
                }
                do {try await Task.sleep(nanoseconds:1_000_000_000)} catch {return}
            }
        }
    }
    private func saveRestartDeadline(){UserDefaults.standard.set(restartSchedule.deadline,forKey:"huntRestartDeadline")}
    func stopAttack()async {
        if !scheduledRestartInProgress {restartTask?.cancel();restartTask=nil}
        UserDefaults.standard.removeObject(forKey:"huntRestartDeadline")
        restartAdaptUntil=0
        _=networkRecovery.observe(nil,allowed:false,now:ProcessInfo.processInfo.systemUptime)
        savedHuntArea=nil;UserDefaults.standard.removeObject(forKey:"continuousHuntArea")
        selectionStopPending=false;currentHuntBoss=nil
        manualPartyHold=false;partyResume=nil;partyLeaving=false;partyAwaitingSync=false;partyRecoveryPending=false;partyManaged=false;partyExit=false
        raidBusy=false;raidStatus="开启自动攻略后检查突袭"
        generation+=1;continuity.stop();huntPaused=false;huntArmed=false;huntTask?.cancel();huntTask=nil;currentTarget=nil
        if let activity=backgroundActivity {ProcessInfo.processInfo.endActivity(activity);backgroundActivity=nil}
        if connected {
            do{_=try await bridge.request("stop",fields:["endParty":true]);stopPending=false;message="已停止攻击";log("已取消跟随并关闭自动战斗")}
            catch{stopPending=true;message="已停止派发，等待游戏确认停止";log(message)}
        }else{stopPending=true;message="已停止派发，重连后取消跟随"}
    }
    func requestKeyboardAccess(){
        // Called only by the user's explicit permission button; never on launch.
        if !CGRequestListenEventAccess(),let url=URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent") {
            NSWorkspace.shared.open(url)
        }
    }
    func showLogs(){NSWorkspace.shared.open(support)}
}
