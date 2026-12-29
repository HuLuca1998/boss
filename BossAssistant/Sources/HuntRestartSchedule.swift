import Foundation

// raidTick.hold only reserves the foreground hunt loop. A background raid can
// still be running with phase == "idle" while the character is in the wild.
struct RestartRaidGuard {
    private struct Status:Decodable { let holding:Bool; let phase:String }
    private(set) var waiting=false
    private var idleSince:TimeInterval?
    private var unknownSince:TimeInterval?

    mutating func shouldWait(status:Data?,now:TimeInterval,autoRaid:Bool)->Bool {
        guard let status,let raid=try? JSONDecoder().decode(Status.self,from:status) else {
            // Keep an observed raid protected through a transient read failure.
            idleSince=nil
            if unknownSince==nil {unknownSince=now}
            // A legacy script without raidStatus must not disable maintenance.
            return waiting || now-(unknownSince ?? now)<10
        }
        unknownSince=nil
        if raid.holding || (autoRaid && raid.phase != "idle") {
            waiting=true;idleSince=nil
        } else if waiting {
            // Leave two normal five-second polling cycles for the result and return.
            if idleSince==nil {idleSince=now}
            if let since=idleSince,now-since>=10 {waiting=false;idleSince=nil}
        }
        return waiting
    }
}

struct HuntRestartSchedule {
    static let interval:TimeInterval=2*60*60
    private var configuredInterval=Self.interval
    private(set) var deadline:Date?
    mutating func start(now:Date,savedDeadline:Date?=nil,interval:TimeInterval=HuntRestartSchedule.interval){configuredInterval=interval;deadline=savedDeadline ?? now.addingTimeInterval(interval)}
    func remaining(now:Date)->Int {max(0,Int(ceil((deadline ?? now).timeIntervalSince(now))))}
    mutating func restarted(now:Date){deadline=now.addingTimeInterval(configuredInterval)}
    mutating func failed(now:Date){deadline=now.addingTimeInterval(60)}
}
