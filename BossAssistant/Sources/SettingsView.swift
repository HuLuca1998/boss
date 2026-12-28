import SwiftUI

struct SettingsView:View {
    @ObservedObject var model:AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var page=0
    @State private var redPacketDelayMin = ""
    @State private var redPacketDelayMax = ""

    private var packetDelayRange: ClosedRange<Int>? {
        guard let min = Int(redPacketDelayMin), let max = Int(redPacketDelayMax),
              min >= 0, min <= max, max <= Int(Int32.max) else { return nil }
        return min...max
    }

    private var otherPopups:[PopupRecord] {
        var seen=Set<Int>()
        return model.popupHistory.filter{![1023,1017,1004,1137,1183,1103].contains($0.viewId) && seen.insert($0.viewId).inserted}
    }
    var body:some View {
        VStack(alignment:.leading,spacing:20){
            HStack{Text("设置").font(.title2.bold());Spacer();Button("完成"){dismiss()}.keyboardShortcut(.cancelAction)}
            HStack(spacing:12){Button("辅助功能"){page=0}.tint(page==0 ? .teal : .gray);Button("弹窗处理"){page=1}.tint(page==1 ? .teal : .gray);Button("自动组队"){page=3}.tint(page==3 ? .teal : .gray);Button("关于与更新"){page=2}.tint(page==2 ? .teal : .gray);Spacer()}.buttonStyle(.bordered).controlSize(.large)
            ScrollView {
                VStack(alignment:.leading,spacing:20){
                    if page==0 {
                        Text("辅助功能").font(.headline)
                        Group {
                            Text("游戏热更新").font(.headline)
                            Text(model.compatibility).font(.caption).textSelection(.enabled)
                            Toggle("兼容时自动备份、注入并重启游戏",isOn:$model.autoAdapt).disabled(model.working)
                            Text("仅在游戏运行且助手未连接时执行，倒计时 15 秒。攻略期间仅在助手重启游戏后的 3 分钟内允许适配。集火或账号保护期间暂停。每个版本只自动尝试一次，手动还原后请自行注入。关闭后仍会检查兼容性。").font(.caption).foregroundStyle(.secondary)
                            Divider()
                        }
                        Picker("自动攻略重启间隔",selection:$model.restartIntervalMinutes){
                            Text("1分钟（测试）").tag(1)
                            Text("5分钟").tag(5)
                            Text("15分钟").tag(15)
                            Text("30分钟").tag(30)
                            Text("1小时").tag(60)
                            Text("2小时（默认）").tag(120)
                            Text("4小时").tag(240)
                            Text("6小时").tag(360)
                        }.pickerStyle(.menu).disabled(model.working)
                        Text("修改后重新开始倒计时，仅在自动攻略期间重启；任务与选择保留，账号保护或维护期间延后。测试后请恢复2小时。").font(.caption).foregroundStyle(.secondary)
                        Divider()
                        Text("本机探索 API 已启用：地图进度、界面树、截图、原生移动与交互。连接仅限本机，凭据位于用户数据目录；使用前停止首领攻略与附近集火。").font(.caption).foregroundStyle(.secondary)
                        Toggle("键盘控制：方向键 / WASD / 123 / JKL / Q / ESC 返回或退出 / 空格确认退出",isOn:Binding(get:{model.keyboardEnabled},set:{enabled in Task{await model.setKeyboard(enabled)}})).disabled(!model.connected || model.snapshot == nil || model.keyboardWorking || model.working)
                        Text("只在游戏前台生效；输入文字时暂停。ESC 每按一次返回一层，支持已适配的页面和普通关闭弹窗。").font(.caption).foregroundStyle(.secondary)
                        Text("1 / J、2 / K、3 / L：依次使用三个宠物技能；Q：切换游戏自动战斗。每次按下触发一次，聊天输入时不触发。").font(.caption).foregroundStyle(.secondary)
                        Stepper("换向释放延迟：\(model.keyboardReleaseDelay) 毫秒",value:$model.keyboardReleaseDelay,in:0...300,step:10)
                        Text("默认80毫秒，0为关闭。松开方向键后短暂保持移动，便于连续换向；数值越大，松键后继续移动越久。失焦或关闭控制立即释放，相反方向优先使用后按下的键。").font(.caption).foregroundStyle(.secondary)
                        Text(model.keyboardInputAllowed ? "输入监控已授权" : "输入监控未授权，键盘控制暂不可用").font(.caption).foregroundStyle(model.keyboardInputAllowed ? Color.secondary : Color.orange)
                        if !model.keyboardInputAllowed {Button("授权键盘控制"){model.requestKeyboardAccess()}}
                        Divider()
                        Toggle("开始自动攻略时切换到神器方案「永恒日常挂机」",isOn:$model.autoIdleArtifact).disabled(model.running)
                        if model.autoIdleArtifact { Text(model.artifactStatus).font(.caption).foregroundStyle(.secondary) }
                        Divider()
                        Toggle("自动攻略时补打普通和困难突袭",isOn:$model.autoRaid).disabled(model.running)
                        Text("每天 05:00 和游戏重连后复查。空队时先挂起普通突袭，再为困难突袭上阵并挑战。突袭期间（含挂起）暂停组队。").font(.caption).foregroundStyle(.secondary)
                        if model.autoRaid { Text(model.raidStatus).font(.caption) }
                        Divider()
                        Toggle("区域 BOSS：有钥匙且已刷新时自动攻略",isOn:$model.areaBossEnabled)
                        Toggle("区域 BOSS：使用钥匙开启击败后的宝箱",isOn:$model.areaBossBoxEnabled)
                        Text("只使用对应BOSS钥匙，不购买钥匙，也不使用替代道具；数量变化写入事件记录。").font(.caption).foregroundStyle(.secondary)
                        Divider()
                        Toggle("世界 / 联盟聊天红包自动领取",isOn:$model.redPacketEnabled)
                        HStack {
                            Text("红包延迟（毫秒）")
                            TextField("最短", text: $redPacketDelayMin)
                                .accessibilityLabel("红包最短延迟")
                                .frame(width: 88)
                            Text("至")
                            TextField("最长", text: $redPacketDelayMax)
                                .accessibilityLabel("红包最长延迟")
                                .frame(width: 88)
                            Button("应用") {
                                if let range = packetDelayRange {
                                    model.setRedPacketDelay(min: range.lowerBound, max: range.upperBound)
                                }
                            }
                            .disabled(packetDelayRange == nil || packetDelayRange == model.redPacketDelayRange)
                        }
                        .onAppear {
                            redPacketDelayMin = String(model.redPacketDelayRange.lowerBound)
                            redPacketDelayMax = String(model.redPacketDelayRange.upperBound)
                        }
                        if packetDelayRange == nil {
                            Text("请输入非负整数，最短延迟须小于或等于最长延迟。")
                                .font(.caption).foregroundStyle(.orange)
                        }
                        Text("发现、领取结果和经服务器核验的金额，可在事件记录中查看。").font(.caption).foregroundStyle(.secondary)
                    } else if page==3 {PartySettingsView(model:model)} else if page==2 {AboutUpdateView()} else {
                        Text("弹窗处理").font(.headline)
                        Toggle("连接服务器失败：自动确认重连",isOn:$model.autoReconnect)
                        Text("攻略时若网络重试提示持续 90 秒，重启游戏恢复。5 分钟内最多重启一次。").font(.caption).foregroundStyle(.secondary)
                        Picker("异地登录",selection:$model.replacementMode) {
                            Text("手动登录").tag(ReplacementMode.manual)
                            Text("自动攻略时等 1 小时再登录").tag(ReplacementMode.hourly)
                            Text("立即重试，频繁时保护 1 小时").tag(ReplacementMode.immediate)
                        }
                        Text("延时模式从首次异地登录开始计时。重试后仍提示异地登录，再等 1 小时。立即模式在 60 秒内第 2 次异地登录时暂停 1 小时。自动登录可能使另一台设备下线。").font(.caption).foregroundStyle(.secondary)
                        if model.recoveryLocked {Button("手动恢复重连"){model.unlockRecovery()}}
                        Divider()
                        Toggle("挂机收益：自动领取",isOn:$model.idleRewardEnabled)
                        Toggle("点击空白处关闭：自动处理（含恭喜获得）",isOn:$model.blankCloseEnabled)
                        Toggle("收益与空白关闭仅在自动攻略期间处理",isOn:$model.popupOnlyWhileHunting)
                        Text("收益通过游戏原有领取按钮处理；标有点击空白处关闭、且使用普通关闭逻辑的弹窗保留约2秒后关闭。每个弹窗只尝试一次，处理和关闭结果写入弹窗历史。").font(.caption).foregroundStyle(.secondary)
                        if !model.popupHandlingAvailable {Text("弹窗处理等待新版游戏脚本连接。").font(.caption).foregroundStyle(.orange)}
                        Divider()
                        Text("其他已收录弹窗").font(.headline)
                        ForEach(otherPopups,id:\.viewId){record in
                            VStack(alignment:.leading,spacing:4){Toggle(record.displayTitle,isOn:.constant(record.supportsBlankClose && model.blankCloseEnabled)).disabled(true);Text("\(record.viewName) · \(record.viewId) · \(record.supportsBlankClose ? "由空白关闭统一开关管理" : [1005,1125,1279].contains(record.viewId) ? "游戏自行展示或关闭，无需点击" : "已记录，尚未适配自动操作")").font(.caption).foregroundStyle(.secondary)}
                        }
                        Text("新弹窗会继续记录；只有已确认操作方式的类型才能启用自动处理。").font(.caption).foregroundStyle(.secondary)
                    }
                }.toggleStyle(.checkbox).padding(4).frame(maxWidth:.infinity,alignment:.leading)
            }
            Text("设置自动保存 · 弹窗详细数据在「事件记录 → 弹窗历史」查看").font(.caption).foregroundStyle(.secondary)
        }.padding(24).frame(width:700,height:620).preferredColorScheme(.dark)
    }
}
