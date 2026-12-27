import SwiftUI

struct AboutUpdateView:View {
    @ObservedObject var updater=UpdateController.shared
    var body:some View {
        VStack(alignment:.leading,spacing:16){
            Text("首领助手").font(.title2.bold())
            Text("当前版本 \(updater.currentVersion) · Apple Silicon · macOS 14+").foregroundStyle(.secondary)
            HStack{
                Button(updater.checking ? "正在检查…" : "检查更新"){Task{await updater.check()}}.disabled(updater.checking || updater.installing)
                if updater.available {Button("一键更新到 \(updater.latest!.version)"){Task{await updater.install()}}.buttonStyle(.borderedProminent).disabled(updater.installing || !updater.canInstall)}
                Button("本地发布目录"){try? FileManager.default.createDirectory(at:UpdatePolicy.localRoot,withIntermediateDirectories:true);NSWorkspace.shared.open(UpdatePolicy.localRoot)}
            }
            Text(updater.phase).font(.callout)
            if let message=updater.lastInstallMessage{Text(message).font(.caption).foregroundStyle(.secondary)}
            if updater.installing {
                ProgressView(value:updater.progress)
            }
            if let error=updater.error{Text(error).foregroundStyle(.orange).textSelection(.enabled)}
            if let checked=updater.checkedAt{Text("上次检查：\(checked.formatted(date:.abbreviated,time:.standard))").font(.caption).foregroundStyle(.secondary)}
            Text("仅检查本地正式包。更新会重开助手，保留设置、事件记录和攻略任务，安装器不会重启游戏。助手重开后将按「辅助功能」的热更新设置处理新脚本，自动注入会重启游戏一次。").font(.caption).foregroundStyle(.secondary)
            if !updater.canInstall{Text("请先将助手放到可写入的应用程序目录，再使用一键更新。").font(.caption).foregroundStyle(.orange)}
            Divider()
            Text("更新说明").font(.headline)
            ForEach(Array((updater.available ? updater.pending : Array(updater.releases.prefix(1))).prefix(5))){release in
                VStack(alignment:.leading,spacing:6){Text(release.tag_name).font(.headline);Text(release.body ?? "暂无说明").font(.callout).textSelection(.enabled)}
            }
        }.frame(maxWidth:.infinity,alignment:.leading).task{if updater.checkedAt==nil{await updater.check()}}
    }
}
