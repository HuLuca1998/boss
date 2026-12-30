import Foundation
struct Region:Codable,Identifiable,Hashable {let id:Int;let name:String;var unlocked:Bool?;var current:Bool?}
struct Boss:Codable,Identifiable,Hashable {
    var kind:String?=nil
    var uid:Int?=nil
    var keyItemId:Int?=nil
    var keyCount:Int?=nil
    var isAreaBoss:Bool {kind=="areaBoss"}
    var id:String {"\(insId)-\(pointId)"}
    let name:String;let bossId:Int;let insId:Int;let mapId:Int;let pointId:Int;let pointIndex:Int
    let loaded:Bool;let reviveTime:Double?;let cdSeconds:Double?;let blocked:Bool?;let status:String
    var statusLabel:String {switch status{case "ready":return "已刷新";case "cooldown":return "冷却中";case "blocked":return "未解锁";default:return "待检测"}}
    var countdown:String {guard let cdSeconds else{return "—"};let v=max(0,Int(cdSeconds));return v==0 ? "可前往" : String(format:"%02d:%02d",v/60,v%60)}
}
struct PartyCapability:Codable {var batch:Bool?=nil;let compatible:Bool;let inTeam:Bool?;let leader:Bool?}
struct Snapshot:Codable {
    var party:PartyCapability?=nil
    var scriptIdentity:String?=nil
    var navigation:BossNavigation?=nil
    var areaBossKey:AreaBossKey?=nil
    var areaBossVersion:Int?=nil
    let areaId:Int;let fieldId:Int;let serverTime:Double;let rows:[Boss]
    let areaName:String?;let fieldName:String?;let areas:[Region]?
    let keyboard:KeyboardStatus?
    let location:GameLocation?
    let isTeleporting:Bool?
    let runtimeVersion:Int?
}
struct EscapeStatus:Codable {let closed:Bool;var action:String?=nil;let reason:String?;let viewId:Int?;let at:Double}
struct KeyboardActionStatus:Codable {let requested:Bool;let reason:String?;let action:String?;let slot:Int?;let code:Int;let at:Double}
struct KeyboardStatus:Codable {let enabled:Bool;let pressed:[Int]?;let sceneType:Int?;let escape:EscapeStatus?;var action:KeyboardActionStatus?=nil}
struct CatalogBoss:Codable {
    let boss_name:String;let boss_id:Int;let field_name:String;let field_id:Int;let area_id:Int
    let instance_id:Int;let map_id:Int;let point_id:Int;let point_index:Int;let point_type:Int
    var boss:Boss{Boss(kind:point_type==3 ? "areaBoss" : "normal",name:boss_name,bossId:boss_id,insId:instance_id,mapId:map_id,pointId:point_id,pointIndex:point_index,loaded:false,reviveTime:nil,cdSeconds:nil,blocked:nil,status:"unknown")}
}
struct Activity:Identifiable {let id=UUID();let time=Date();let text:String}

struct GameLocation:Codable {
    let kind:String
    let name:String
    let sceneType:Int
    let ready:Bool
    let gameTime:Double?
    let dungeonId:Int?
    let heroPos:GamePosition?
}
struct GamePosition:Codable {let x:Double;let y:Double;let z:Double}
enum HuntLocationGate:Equatable {
    case ready, transition, away, unsupported
    // Following teleports are routine. Keep the team clock running and recheck
    // the world before issuing any action, without starting a recovery delay.
    static func partyLoading(_ snapshot:Snapshot,managed:Bool)->Bool {
        guard managed,let location=snapshot.location,location.kind != "dungeon" else{return false}
        return location.kind=="loading" || !location.ready || snapshot.isTeleporting==true
    }
    static func evaluate(_ snapshot:Snapshot,area:Int)->HuntLocationGate {
        guard let location=snapshot.location else{return .unsupported}
        if location.kind == "dungeon" {return .away}
        if location.kind == "wild",snapshot.areaId != area {return .away}
        if location.kind != "wild" || !location.ready || snapshot.isTeleporting == true {return .transition}
        return .ready
    }
}

struct AreaBossKey:Codable,Equatable {let itemId:Int;let count:Int;let limit:Int?}

// A zero-key regional exit can start just after the team disappears.
// Keep polling briefly without treating the transfer as a lost connection.
struct PartyExitTransfer {
    private var deadline:TimeInterval?
    mutating func leftTeam(_ snapshot:Snapshot,area:Int,now:TimeInterval) {
        deadline = snapshot.areaBossKey?.count==0 && snapshot.party?.inTeam==false &&
            HuntLocationGate.evaluate(snapshot,area:area) == .ready ? now+8 : nil
    }
    func pending(now:TimeInterval)->Bool {deadline.map{now<$0} ?? false}
    func loading(_ snapshot:Snapshot,area:Int,now:TimeInterval)->Bool {
        pending(now:now) && snapshot.party?.inTeam==false && snapshot.areaBossKey?.count==0 &&
        HuntLocationGate.evaluate(snapshot,area:area) == .transition
    }
}

struct BossNavigation:Codable {let bossId:Int;let phase:String;let mode:String?;let error:String?;let distance:Double?}

// A team scene change can discard the native route after goto was accepted.
struct PartyRouteProbe: Decodable {
    struct Navigation: Decodable {
        let singleActive, wholeActive: Bool
        let target: Present?
        let eventId: Int?
        let follow: Marker?
        struct Present: Decodable {}
        struct Marker: Decodable {
            let type, uid: Int?
            let auto: Bool?
            let position: GamePosition?
        }
    }
    struct Combat: Decodable { let heroDead: Bool }
    let navigation: Navigation
    let location: GameLocation?
    let keyboard: KeyboardStatus?
    let combat: Combat
    let enemies: [Navigation.Present]
    let locked, nearbyReady: Bool
    private var noPath: Bool {
        nearbyReady && !locked && !combat.heroDead && enemies.isEmpty &&
        !navigation.singleActive && !navigation.wholeActive &&
        navigation.target == nil && navigation.eventId == nil &&
        keyboard?.pressed?.isEmpty != false
    }
    var idle: Bool { noPath && navigation.follow == nil }

    // WildSync can keep the automatic boss marker after dropping its route.
    // Match the live point UID, not the monster type shared by several fields.
    func staleBossMarker(for boss: Boss, at previous: GameLocation?) -> Bool {
        guard noPath, boss.kind == "normal", boss.status == "ready",
              let uid=boss.uid, uid>0, let marker=navigation.follow,
              marker.auto == true, marker.type == 2, marker.uid == uid,
              let destination=marker.position, keyboard?.pressed?.isEmpty == true,
              let here=location, here.ready, here.kind=="wild", here.sceneType==5,
              here.dungeonId != nil, here.dungeonId==previous?.dungeonId,
              let before=previous?.heroPos, let pos=here.heroPos,
              hypot(pos.x-before.x,pos.z-before.z)<1 else {return false}
        return hypot(pos.x-destination.x,pos.z-destination.z)>15
    }
}

struct PartyRouteRecovery {
    private var anchor: GamePosition?
    private var since: Double?
    private var attempted = false

    // A team sync can land the leader back in the original field. Only
    // retry a regional boss from a different field while a key remains.
    static func allowsRetry(_ boss:Boss, fieldId:Int)->Bool {
        guard boss.status=="ready" else{return false}
        return !boss.isAreaBoss || (fieldId>0 && boss.insId != 10000+fieldId && (boss.keyCount ?? 0)>0)
    }

    mutating func shouldProbe(_ location: GameLocation?) -> Bool {
        guard !attempted, let pos=location?.heroPos, let time=location?.gameTime else {return false}
        guard let origin=anchor, let start=since, time >= start,
              hypot(pos.x-origin.x,pos.z-origin.z) < 1 else {
            anchor=pos; since=time; return false
        }
        guard time-start >= 8000 else {return false}
        attempted=true
        return true
    }
}
