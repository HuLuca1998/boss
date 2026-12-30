import SwiftUI

struct PartySettings: Codable, Equatable {
    var enabled=false, observe=true, host=true, publish=true, disband=true, join=true
    var threshold=0, create=5, posts=1, postGap=60
    var ad="装备", include="装备", exclude=""
    var age=15, members=1, slots=1, joinWait=8, load=15, gap=5, failures=3, rest=60
    var verifiedOnly=false, requireWord=false, rank=true
    var minutes=10, grace=false, extra=45, reserve=30
    var pollution=1, strict=false, unknown=true, finish=true
    var firstFightSeconds=30, nextFightSeconds=30
    var idle=false, idleSeconds=30, slow=false, slowMinutes=3
    var idleBan=30, dirtyBan=60, doneBan=20, failedBan=2

    static var farming: Self {
        var value=Self()
        value.enabled=true
        value.observe=false
        return value
    }

    static func saved() -> Self {
        guard let data=UserDefaults.standard.data(forKey:"partySettings1"),
              var fields=try? JSONSerialization.jsonObject(with:data) as? [String:Any] else{return Self()}
        // Existing profiles predate the first-fight timeout. Keep all custom options.
        if fields["firstFightSeconds"] == nil {fields["firstFightSeconds"]=Self().firstFightSeconds}
        if fields["nextFightSeconds"] == nil {fields["nextFightSeconds"]=Self().nextFightSeconds}
        guard let migrated=try? JSONSerialization.data(withJSONObject:fields) else{return Self()}
        return (try? JSONDecoder().decode(Self.self,from:migrated)) ?? Self()
    }
}

struct PartyReport: Decodable {
    let resume:String?, manual:Bool?, polling:Bool?, leaving:Bool?, awaitingSync:Bool?
    let text:String, hold:Bool, managed:Bool, event:String, joins:Int, kills:Int
}

struct PartySettingsView:View {
    @ObservedObject var model:AppModel
    private var options:Binding<PartySettings> { $model.partySettings }
    @State private var tab=0

    private func number(_ label:String,_ value:Binding<Int>,_ range:ClosedRange<Int>,_ unit:String="秒",step:Int=1)->some View {
        HStack {
            Text(label)
            Spacer()
            Text("\(value.wrappedValue) \(unit)").monospacedDigit().foregroundStyle(.secondary)
            Stepper(label,value:value,in:range,step:step).labelsHidden().accessibilityLabel(label)
        }
    }
    var body:some View {
        HStack {
            Toggle("自动组队",isOn:options.enabled).font(.headline)
            Toggle("仅观察",isOn:options.observe)
            Spacer()
            Button("套用刷装备方案"){model.partySettings = .farming}
            Button("恢复默认"){model.partySettings=PartySettings()}.disabled(model.running)
        }.disabled(model.running)
        Text("开始自动攻略前选择模式。仅观察时不建队、不发招募、不加入或退出，原有个人攻略照常运行。停止攻略会保留队伍。").font(.caption).foregroundStyle(.secondary)
        Text(model.flashSummary).font(.callout).monospacedDigit()
        if model.running {
            HStack {
                Text(model.partyStatus).font(.callout)
                Spacer()
                Button("退出助手管理的队伍"){model.partyExit=true}.disabled(!model.partyManaged || model.partyExit)
            }
        }
        Text("刷装备方案等所选首领至少一半可打再开自由队（无钥匙的区域首领不计），在招募频道发一次「装备」后直接打。打完只找最新自由招募，入队跟随。队长换人（包括转给自己）或发现污染就退队。入队和每次打完后开始计时，跑图不会重置。").font(.callout)
        number("入队后等首战",options.firstFightSeconds,15...120,step:5)
        number("打完后等下一只",options.nextFightSeconds,15...120,step:5)
        number("最长跟队时间（从入队确认开始）",options.minutes,1...60,"分钟")
        DisclosureGroup("高级设置") {
            Picker("组队设置",selection:$tab){
                Text("带队").tag(0)
                Text("找队").tag(1)
                Text("退队").tag(2)
                Text("换队间隔").tag(3)
            }.pickerStyle(.segmented).labelsHidden()
            VStack(alignment:.leading,spacing:14){
                switch tab {
                case 0: hosting
                case 1: joining
                case 2: leaving
                default: limits
                }
            }.disabled(model.running && tab==0)
            Text("带队选项需停止攻略后修改。其他规则即时保存，下次组队检查生效。缩短时限可能立即触发退出。").font(.caption).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder var hosting:some View {
        Toggle("有可打首领时创建自由队（免审核）",isOn:options.host)
        Toggle("至少一半可打再开队和攻略，不足时继续找队",isOn:Binding(
            get:{model.partySettings.threshold==0},
            set:{model.partySettings.threshold=$0 ? 0 : 1}))
        if model.partySettings.threshold>0 {
            number("最低建队数（不足时单打）",options.threshold,1...10,"个")
        }
        number("等待建队确认",options.create,2...15)
        Toggle("只在招募频道发送自由组队招募，不等队员",isOn:options.publish)
        TextField("招募备注，最多 30 字，不能包含 #",text:options.ad)
        number("每队最多发布",options.posts,1...5,"次")
        number("补招间隔，仍受游戏冷却限制",options.postGap,30...300,step:5)
        Toggle("带队打完后退出队伍",isOn:options.disband)
        Text("仅主动退出自己创建的队伍或助手加入的队伍。队长退出后由游戏决定队伍归属。").font(.caption)
    }
    @ViewBuilder var joining:some View {
        Toggle("等待本人首领刷新时加入自由队并跟随",isOn:options.join)
        TextField("同时间优先关键词（逗号分隔）",text:options.include)
        TextField("排除关键词（逗号分隔）",text:options.exclude)
        Toggle("必须命中优先关键词",isOn:options.requireWord)
        Toggle("仅加入队伍列表已确认免审核的队伍",isOn:options.verifiedOnly)
        Toggle("同一时间和顺序时优先本轮每分钟首领冷却数较高的队长",isOn:options.rank)
        Text("只选最新合格招募，离队或申请后只看新消息。").font(.caption)
        number("消息有效期",options.age,1...60)
        number("至少已有",options.members,1...4,"人")
        number("至少剩余",options.slots,1...4,"个空位")
        number("等待入队确认",options.joinWait,3...30)
        number("跟随或地图同步超时",options.load,5...60)
        number("本人首领即将刷新时停止找队，提前",options.reserve,0...180,step:5)
    }
    @ViewBuilder var leaving:some View {
        Toggle("到时正在打首领，允许延长",isOn:options.grace)
        if model.partySettings.grace {number("最多延长",options.extra,15...120,step:5)}
        Picker("发现未清污染就退出",selection:options.pollution){
            Text("整个目标区域").tag(1)
            Text("当前分图").tag(2)
            Text("所选首领关联点").tag(3)
            Text("忽略污染").tag(0)
        }
        Toggle("污染物清完但污染事件尚未完成也退出",isOn:options.strict)
        Toggle("污染数据超时未确认时换队",isOn:options.unknown)
        Toggle("队长停滞时退出",isOn:options.idle)
        if model.partySettings.idle {number("无移动或首领掉血",options.idleSeconds,15...300,step:5)}
        Toggle("长时间无所选普通首领进入冷却时退出",isOn:options.slow)
        if model.partySettings.slow {number("无进展时间",options.slowMinutes,1...10,"分钟")}
        Toggle("所选普通首领全部冷却时退出",isOn:options.finish)
        Text("本人首领预计刷新时继续跟队。离队后复核本人地图，再决定是否开队。").font(.caption)
    }
    @ViewBuilder var limits:some View {
        number("换队间隔",options.gap,1...60)
        number("连续失败",options.failures,1...10,"次")
        number("连续失败后休息",options.rest,10...300,step:5)
        Divider()
        Text("本轮暂时跳过").font(.headline)
        number("停滞队长",options.idleBan,0...120,"分钟")
        number("污染队长",options.dirtyBan,0...120,"分钟")
        number("已完成或到时的队伍",options.doneBan,0...120,"分钟")
        number("未确认或同步失败的队伍",options.failedBan,0...30,"分钟")
    }
}

extension PartySettings {
    func applying(_ patch:[String:Any]) throws -> Self {
        let ranges:[String:ClosedRange<Int>]=[
            "threshold":0...10,"create":2...15,"posts":1...5,"postGap":30...300,
            "age":1...60,"members":1...4,"slots":1...4,"joinWait":3...30,"load":5...60,
            "gap":1...60,"failures":1...10,"rest":10...300,"minutes":1...60,"extra":15...120,
            "reserve":0...180,"pollution":0...3,"firstFightSeconds":15...120,"nextFightSeconds":15...120,"idleSeconds":15...300,"slowMinutes":1...10,
            "idleBan":0...120,"dirtyBan":0...120,"doneBan":0...120,"failedBan":0...30
        ]
        var data=try JSONSerialization.jsonObject(with:JSONEncoder().encode(self)) as! [String:Any]
        for (key,value) in patch {
            let error=BridgeFailure(message:"无效的组队选项 "+key)
            guard data[key] != nil else{throw error}
            if let range=ranges[key] {
                guard let n=value as? Int,range.contains(n) else{throw error}
            }
            if let text=value as? String {
                guard text.utf16.count<=120 else{throw error}
                if key=="ad" && (text.isEmpty || text.utf16.count>30 || text.contains("#") || text.contains(where:{$0.isNewline})){throw error}
            }
            data[key]=value
        }
        return try JSONDecoder().decode(Self.self,from:JSONSerialization.data(withJSONObject:data))
    }
}
