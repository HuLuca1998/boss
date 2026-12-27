import Foundation
import AppKit
import CryptoKit

struct UpdateError:LocalizedError {let message:String;init(_ message:String){self.message=message};var errorDescription:String?{message}}

@MainActor final class UpdateController:ObservableObject {
    static let shared=UpdateController()
    @Published var releases:[AppRelease]=[]
    @Published var checking=false
    @Published var installing=false
    @Published var phase="尚未检查更新"
    @Published var error:String?
    @Published var progress:Double=0
    @Published var checkedAt:Date?
    @Published var lastInstallMessage:String?
    private(set) var readyToQuit=false
    let currentVersion=Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "0.0.0"
    init(){
        let result=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/HeroBossAssistant/UpdateResult.json")
        if let data=try? Data(contentsOf:result),let record=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any]{if let message=record["message"] as? String,message.contains(currentVersion) || record["status"] as? String=="failure"{lastInstallMessage=message}}
    }
    var latest:AppRelease?{releases.first}
    var available:Bool{guard let latest,let current=AppVersion(currentVersion),let next=AppVersion(latest.version) else{return false};return current<next}
    var pending:[AppRelease]{releases.filter{(AppVersion(currentVersion) ?? AppVersion("0.0.0")!)<AppVersion($0.version)!}}
    var canInstall:Bool{Bundle.main.bundleURL.pathExtension=="app" && FileManager.default.isWritableFile(atPath:Bundle.main.bundleURL.deletingLastPathComponent().path)}
    func check()async{
        guard !checking,!installing else{return};checking=true;error=nil;defer{checking=false}
        do{
            releases=try UpdatePolicy.releases()
            checkedAt=Date()
            phase=available ? "发现本地版本 \(latest!.version)" : "没有更高的本地版本"
        }catch{self.error=error.localizedDescription;phase="无法检查本地版本"}
    }
    func install()async{
        guard available,!installing,canInstall,let release=latest else{return}
        installing=true;error=nil;progress=0;phase="正在读取本地正式包…"
        let directory=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/HeroBossAssistant/Updates/\(UUID().uuidString)")
        var handedOff=false
        defer{if !handedOff{installing=false;try? FileManager.default.removeItem(at:directory)}}
        do{
            try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            guard let fresh=try UpdatePolicy.releases().first(where:{$0.version==release.version}),
                  let expected=UpdatePolicy.checksum(try String(contentsOf:fresh.checksum,encoding:.utf8),filename:fresh.archive.lastPathComponent)
                  else{throw UpdateError("本地校验文件无效")}
            let file=directory.appendingPathComponent("update.zip")
            try await Task.detached{try FileManager.default.copyItem(at:fresh.archive,to:file)}.value
            let attrs=try FileManager.default.attributesOfItem(atPath:file.path)
            guard attrs[.type] as? FileAttributeType == .typeRegular,(attrs[.size] as? NSNumber)?.int64Value==fresh.size else{throw UpdateError("本地文件已变化")}
            progress=0.4
            phase="正在校验安装包与签名…"
            let digest=try await Task.detached{SHA256.hash(data:try Data(contentsOf:file,options:.mappedIfSafe)).map{String(format:"%02x",$0)}.joined()}.value
            guard digest==expected else{throw UpdateError("安装包校验失败，已保留当前版本")}
            guard UpdatePolicy.safeArchive(try Data(contentsOf:file,options:.mappedIfSafe)) else{throw UpdateError("更新包目录结构不安全，未解包或安装")}
            progress=0.7
            let unpacked=directory.appendingPathComponent("unpacked")
            try await Self.command("/usr/bin/ditto",["-xk",file.path,unpacked.path])
            let staged=unpacked.appendingPathComponent("首领助手.app")
            let helper=Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/BossAssistantUpdater")
            try await Self.command(helper.path,["verify",staged.path,release.version])
            guard !AppModel.shared.working else{throw UpdateError("游戏脚本正在处理，请完成后再更新助手")}
            phase="校验通过，正在保留任务并重开助手…"
            await AppModel.shared.prepareForExit()
            // Copy the trusted installer out of the bundle before moving the old app.
            let installer=directory.appendingPathComponent("installer")
            try FileManager.default.copyItem(at:helper,to:installer)
            let process=Process();process.executableURL=installer;process.arguments=["install",String(ProcessInfo.processInfo.processIdentifier),Bundle.main.bundleURL.path,staged.path,release.version,directory.path]
            try process.run();handedOff=true
            readyToQuit=true
            NotificationCenter.default.post(name:Notification.Name("BossAssistantInstallReady"),object:nil)
            // SwiftUI settings is a sheet; dismiss before asking AppKit to terminate.
            DispatchQueue.main.asyncAfter(deadline:.now()+0.4){NSApplication.shared.terminate(nil)}
        }catch{self.error=error.localizedDescription;phase=(error as NSError).code == NSURLErrorCancelled ? "已取消下载" : "更新未完成，当前版本保持可用"}
    }
    nonisolated static func command(_ path:String,_ args:[String])async throws{
        try await Task.detached{
            let task=Process();task.executableURL=URL(fileURLWithPath:path);task.arguments=args
            let pipe=Pipe();task.standardOutput=pipe;task.standardError=pipe;try task.run()
            let output=pipe.fileHandleForReading.readDataToEndOfFile();task.waitUntilExit()
            guard task.terminationStatus==0 else{throw UpdateError(String(data:output,encoding:.utf8)?.trimmingCharacters(in:.whitespacesAndNewlines).suffix(600).description ?? "更新校验失败")}
        }.value
    }
}
