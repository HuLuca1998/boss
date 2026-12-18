import Foundation

@main struct DummyAmbushTests {
    static func main() throws {
        func sample(phase: String = "NormalGo", ban: Bool = false, locked: Bool = false,
                    distance: Double = 4, auto: Bool = true, modal: Bool = false,
                    target: String = "木桩", pressed: [Int] = []) throws -> DummySample {
            let state: [String: Any] = [
                "location": ["ready": true, "kind": "wild"], "locked": locked,
                "combat": ["auto": auto, "heroDead": false],
                "keyboard": ["enabled": true, "pressed": pressed],
                "enemies": [["name": target, "eid": "1", "distance": distance]]
            ]
            var nodes = [
                ["id": "1", "name": "TrainingDummySubView"], ["id": "2", "name": "Rogue01Item"],
                ["id": "3", "name": "Box", "parent": "2"], ["id": "4", "name": phase, "parent": "3"],
                ["id": "5", "name": "timeValueTxt", "text": "00:00:30"],
                ["id": "6", "name": "totalDmgValueTxt", "text": "600M"],
                ["id": "7", "name": "dpsValueTxt", "text": "20M/秒"]
            ]
            if ban { nodes.append(["id": "8", "name": "BanImg", "parent": "4"]) }
            let ui: [String: Any] = ["at": 1, "truncated": false, "nodes": nodes,
                                     "views": [["name": "MainView"], ["name": modal ? "BagView" : "RockerView"]]]
            return try DummySample(state: JSONSerialization.data(withJSONObject: state),
                                   ui: JSONSerialization.data(withJSONObject: ui))
        }
        let ready = try sample()
        precondition(ready.canStart && ready.phase == "ready")
        for blocked in try [sample(phase: "FullGo"), sample(ban: true), sample(auto: false),
                            sample(distance: 7), sample(modal: true), sample(pressed: [38])] {
            precondition(!blocked.canStart)
        }
        precondition((try? sample(locked: true)) == nil)
        precondition((try? sample(phase: "unrecognized")) == nil)
        precondition((try? sample(target: "野怪")) == nil)
        if CommandLine.arguments.count == 3 {
            let files = try CommandLine.arguments.dropFirst().map { try Data(contentsOf: URL(fileURLWithPath: $0)) }
            let live = try DummySample(state: files[0], ui: files[1])
            print(live.phase, live.dps)
        }
        print("PASS training dummy HUD, phases, distance, manual input, modal, lock, target and auto")
    }
}
