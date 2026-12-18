import Foundation

// One sample from the same training HUD and game state used by the exploration tools.
struct DummySample: Codable {
    struct State: Decodable {
        struct Location: Decodable { let kind: String; let ready: Bool }
        struct Combat: Decodable { let auto, heroDead: Bool }
        struct Enemy: Decodable { let name, eid: String; let distance: Double }
        struct Keys: Decodable { let enabled: Bool; let pressed: [Int] }
        let location: Location
        let combat: Combat
        let locked: Bool
        let enemies: [Enemy]
        let keyboard: Keys
    }
    struct HUD: Decodable {
        struct Node: Decodable { let name, id: String; let text, parent: String? }
        struct View: Decodable { let name: String }
        let nodes: [Node]
        let views: [View]
        let at: Double
        let truncated: Bool
    }
    let at: Double
    let eid: String
    let distance: Double
    let auto: Bool
    let phase, time, total, dps: String
    let canStart, movementAllowed: Bool

    init(state: Data, ui: Data) throws {
        let decoder = JSONDecoder()
        let s = try decoder.decode(State.self, from: state)
        let h = try decoder.decode(HUD.self, from: ui)
        guard !s.locked, s.location.ready, s.location.kind == "wild", !s.combat.heroDead,
              let dummy = s.enemies.first(where: { $0.name == "木桩" && $0.distance <= 18 }),
              !h.truncated, h.nodes.contains(where: { $0.name == "TrainingDummySubView" }),
              let rogue = h.nodes.first(where: { $0.name == "Rogue01Item" }),
              let box = h.nodes.first(where: { $0.parent == rogue.id && $0.name == "Box" }) else {
            throw BridgeFailure(message: "木桩或刺客专精状态不可用")
        }
        let nodes = h.nodes.filter { $0.parent == box.id }
        if nodes.contains(where: { $0.name == "FullGo" }) {
            phase = "full"
        } else if let normal = nodes.first(where: { $0.name == "NormalGo" }) {
            phase = h.nodes.contains(where: { $0.parent == normal.id && $0.name == "BanImg" }) ? "cooldown" : "ready"
        } else {
            throw BridgeFailure(message: "无法识别伏击图标")
        }
        func label(_ name: String) throws -> String {
            guard let text = h.nodes.first(where: { $0.name == name })?.text else {
                throw BridgeFailure(message: "木桩统计缺失")
            }
            return text
        }
        time = try label("timeValueTxt")
        total = try label("totalDmgValueTxt")
        dps = try label("dpsValueTxt")
        at = h.at
        distance = dummy.distance
        eid = dummy.eid
        auto = s.combat.auto
        let allowed = ["MainView","RockerView","PlayerLowHpView","NotifyMsgView","CampScrollView","BlackMaskView","WildTagView"]
        movementAllowed = auto && s.keyboard.enabled && h.views.contains(where: { $0.name == "MainView" }) &&
            h.views.allSatisfy { allowed.contains($0.name) }
        canStart = movementAllowed && phase == "ready" && distance <= 6 && s.keyboard.pressed.isEmpty
    }
}
