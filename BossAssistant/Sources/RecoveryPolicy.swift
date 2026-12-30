import Foundation

enum ReplacementMode:String {
    case manual, hourly, immediate
    static func saved(_ defaults:UserDefaults = .standard)->Self {
        if let raw=defaults.string(forKey:"replacementMode"),let mode=Self(rawValue:raw) {return mode}
        return (defaults.object(forKey:"replacedConfirmEnabled") as? Bool ?? true) ? .immediate : .manual
    }
    func permitsRetry(running:Bool)->Bool { self == .immediate || (self == .hourly && running) }
}

struct RecoveryPolicy:Codable {
    struct Hit:Codable {let token:String;let time:TimeInterval}
    private(set) var hits:[Hit]=[]
    private(set) var seen:[String]=[]
    static let protectionInterval:TimeInterval=3600
    private(set) var retryAt:TimeInterval?
    private(set) var locked=false
    mutating func observe(token:String,now:TimeInterval,waitOnFirst:Bool=false){
        guard !seen.contains(token) else{return}
        seen.append(token);if seen.count>300{seen.removeFirst(seen.count-300)}
        // The same failure can be reported by both the login event and a
        // dialog. Remember both while waiting without extending the deadline.
        guard !locked else{return}
        hits=hits.filter{now-$0.time>=0 && now-$0.time<=60}
        hits.append(Hit(token:token,time:now))
        if waitOnFirst || hits.count>=2 {beginProtection(now:now)}
    }
    mutating func beginProtection(now:TimeInterval){
        guard !locked else{return}
        locked=true;retryAt=now+Self.protectionInterval
    }
    // Old saved locks have no deadline: begin a full protection hour on migration.
    @discardableResult mutating func retryIfDue(now:TimeInterval)->Bool {
        guard locked else{return false}
        guard let retryAt else{self.retryAt=now+Self.protectionInterval;return false}
        guard now>=retryAt else{return false}
        unlock();return true
    }
    func remaining(now:TimeInterval)->Int {locked ? max(0,Int(ceil((retryAt ?? now+Self.protectionInterval)-now))) : 0}
    mutating func unlock(){locked=false;hits=[];retryAt=nil}
}
struct AssistStatus:Decodable {
    struct Dialog:Decodable {let id:Int;let token:String;let kind:String;let canConfirm:Bool}
    struct ReplacedEvent:Decodable {let token:String;let time:Double}
    let noKeyBossExits:Int?
    let networkLoading:Bool?
    let popupHandlingVersion:Int?
    let popupSession:String?
    let popupDropped:Int?
    struct EquipmentDrop:Codable {
        let item:Int, name:String, count:Int, quality:Int, flash:Int, mode:String, at:Double
        var isFlashOrange:Bool {quality == 5 && (flash == 1 || flash == 2)}
    }
    let equipmentDrops:[EquipmentDrop]?
    let popupEvents:[PopupRecord]?
    let packets:[PacketRecord]?
    let replacedEvents:[ReplacedEvent]
    let version:Int;let session:String;let locked:Bool;let confirmations:Int;let claimed:Int;let queued:Int;let dialog:Dialog?
}

// A working local bridge is independent of the game's server connection.
// The runtime ties a loading mask to an actual network retry. Each signal
// must persist independently; both share the same restart rate limit.
struct NetworkRecovery {
    private var since:TimeInterval?
    private var lastSeen:TimeInterval?
    private var nextRestart:TimeInterval=0
    private var watchingLoading=false

    mutating func observe(_ dialog:AssistStatus.Dialog?,allowed:Bool,now:TimeInterval,loading:Bool=false)->Bool {
        let retry=dialog.map{$0.kind=="network" && $0.canConfirm && [1137,1183].contains($0.id)} ?? false
        guard allowed,loading ? dialog==nil : retry else {
            since=nil;lastSeen=nil;return false
        }
        if watchingLoading != loading {since=nil;watchingLoading=loading}
        if let lastSeen,now<lastSeen || now-lastSeen>3 {since=nil}
        lastSeen=now
        if since==nil {since=now}
        guard let since,now-since>=90,now>=nextRestart else{return false}
        nextRestart=now+300
        return true
    }
}
