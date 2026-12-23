import Foundation
import CryptoKit

struct GameCacheFailure:LocalizedError {
    let message:String
    var errorDescription:String? {message}
}

struct GameCacheProfile:Equatable {
    let script:String
    let objectID:String
    let resource:String?
    let originalHash:String
    var backupKey:String { resource == nil ? "DCC-"+objectID : originalHash }
    static let supported:[GameCacheProfile]=[
        .init(script:"Main-40920.js",objectID:"9bca89d68d4700faff8d14ff2748cb746b6e4848",resource:"OriginalCache",originalHash:"4085b2c2f223e255fe5b8fa62379d02d2843671ce6def362694304a099af37a0"),
        .init(script:"Main-f648a.js",objectID:"c9a04c498816087c265e2a67f04d906464400d2b",resource:"OriginalCache-f648a",originalHash:"ebd90420ce4a88b52e3610e63b77924be99ffda0c027e7b322ecb6941d8015a2"),
        .init(script:"Main-dda2f.js",objectID:"7868a8a23d060f90b2012cfd0b9df2bcb5b7b5c3",resource:"OriginalCache-dda2f",originalHash:"033163e0aeb056f69d8c4df20a59ab181f31ff2057147fe8f58f0e139415fb53"),
        .init(script:"Main-a1c86.js",objectID:"d55b6f46ec3959de8df2ceb3d91650b432a73c8e",resource:"OriginalCache-a1c86",originalHash:"b290630fbe82c9a6c7e055c3f9da52ed6c92c7f15ec7d509682d53df5cf4e791"),
        .init(script:"Main-d53e2.js",objectID:"ded446e213e5ad4742666da094a6dc2572339c4d",resource:"OriginalCache-d53e2",originalHash:"2d0190336c64bbaf45b6e1fcf89e1331f2859fa846f9df8cd6313255f1304d57"),
        .init(script:"Main-1b53c.js",objectID:"e871d57995560dd3a9cac5830d5bc4581c124146",resource:"OriginalCache-1b53c",originalHash:"112dc0060979a6d4cdac082e26e817c28b6a862f2711fc1b4e1ba176d04207ea"),
        .init(script:"Main-66751.js",objectID:"07565fde5ea2537c9cd6922888eee98dd309a191",resource:"OriginalCache-66751",originalHash:"69d92588e21ef7d4a0be69b58831c8fcf743397053cf3898d9ff842e3171d623"),
        .init(script:"Main-6f10e.js",objectID:"a28080822014c4b530e77def88d0d23a61a8d2bb",resource:"OriginalCache-6f10e",originalHash:"5680fa0a1dc52c02ddf926a8d2350ae6f5a7cd406084fe2ee379da821516f01c"),
        .init(script:"Main-c25fb.js",objectID:"5dc036e44c9cc00d9bcd9614911fa91235d8e2a6",resource:"OriginalCache-c25fb",originalHash:"b0151c919de346f5ee4c46f3e2a10b47dbe8e118998bce97733d4f9cee52d31f")
    ]
}

/// Resolve the active DCC tree, never an old object left behind by an update.
struct GameCacheSelection:Equatable {
    let root:String
    let profile:GameCacheProfile
    let target:URL
}

enum GameCachePolicy {
    static let needle=",__toCommonJS(Main_exports)})();"
    static func hash(_ data:Data)->String {SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()}
    static func validID(_ value:String)->Bool {value.count==40 && value.utf8.allSatisfy{(48...57).contains($0) || (97...102).contains($0)}}
    static func objectURL(_ id:String,base:URL)throws->URL {
        guard validID(id) else{throw GameCacheFailure(message:"游戏缓存对象编号无效，未修改游戏")}
        let url=base.appendingPathComponent("objects/\(id.prefix(2))/\(id.dropFirst(2))")
        try regularPath(url,under:base)
        return url
    }
    static func regularPath(_ url:URL,under base:URL)throws {
        var component=url.standardizedFileURL
        while component.path.hasPrefix(base.standardizedFileURL.path) {
            if (try? FileManager.default.destinationOfSymbolicLink(atPath:component.path)) != nil {
                throw GameCacheFailure(message:"游戏缓存含符号链接，未修改游戏")
            }
            component.deleteLastPathComponent()
        }
        guard url.standardizedFileURL.path.hasPrefix(base.standardizedFileURL.path+"/"),
              url.resolvingSymlinksInPath().path==url.standardizedFileURL.path,
              base.resolvingSymlinksInPath().path==base.standardizedFileURL.path else {
            throw GameCacheFailure(message:"游戏缓存路径异常，未修改游戏")
        }
    }
    struct Entry {let mode:String;let name:String;let id:String}
    static func entries(_ data:Data)throws->[Entry] {
        let b=[UInt8](data)
        guard b.count<=4_000_000,b.starts(with:Array("tree ".utf8)),let zero=b.firstIndex(of:0),
              let size=Int(String(decoding:b[5..<zero],as:UTF8.self)),size>=0,
              size==b.count-((zero+4) & ~3) else{throw GameCacheFailure(message:"游戏缓存目录格式无效")}
        var i=(zero+4) & ~3,result=[Entry]()
        while i<b.count {
            guard result.count<10000,let space=b[i...].firstIndex(of:32),let end=b[space...].firstIndex(of:0),
                  end+21<=b.count else{throw GameCacheFailure(message:"游戏缓存目录不完整")}
            let mode=String(decoding:b[i..<space],as:UTF8.self)
            let name=String(decoding:b[(space+1)..<end],as:UTF8.self)
            guard ["40000","100644"].contains(mode),!name.isEmpty,!name.contains("/"),!name.contains("\\"),name != ".",name != ".." else{throw GameCacheFailure(message:"游戏缓存目录条目异常")}
            result.append(Entry(mode:mode,name:name,id:b[(end+1)..<(end+21)].map{String(format:"%02x",$0)}.joined()))
            i=((end+24) & ~3)+8
            guard i<=b.count else{throw GameCacheFailure(message:"游戏缓存目录边界异常")}
        }
        guard Set(result.map(\.name)).count==result.count else{throw GameCacheFailure(message:"游戏缓存目录存在重名条目")}
        return result
    }
    struct Candidate:Equatable {
        let root:String
        let script:String
        let id:String
        let target:URL
    }
    static func candidate(base:URL)throws->Candidate {
        let head=base.appendingPathComponent("head.json");try regularPath(head,under:base)
        let raw=try Data(contentsOf:head)
        guard raw.count<65536,let h=try JSONSerialization.jsonObject(with:raw) as? [String:Any],let root=h["root"] as? String,validID(root) else{throw GameCacheFailure(message:"无法识别当前游戏热更新版本")}
        var tree=try Data(contentsOf:objectURL(root,base:base))
        if tree.starts(with:Data("commit ".utf8)) {
            guard tree.count<65536,let text=String(data:tree,encoding:.utf8),
                  let line=text.split(separator:"\n").first(where:{$0.hasPrefix("tree ")}) else{throw GameCacheFailure(message:"游戏缓存版本记录无效")}
            tree=try Data(contentsOf:objectURL(String(line.dropFirst(5)),base:base))
        }
        let directories=try entries(tree).filter{$0.name=="js"}
        guard directories.count==1,let js=directories.first,js.mode=="40000" else{throw GameCacheFailure(message:"当前游戏缓存缺少脚本目录，请先正常进入游戏")}
        let scripts=try entries(Data(contentsOf:objectURL(js.id,base:base))).filter{$0.name.hasPrefix("Main-") && $0.name.hasSuffix(".js")}
        guard scripts.count==1,let script=scripts.first,script.mode=="100644" else{throw GameCacheFailure(message:"无法唯一确定当前游戏主脚本，未修改游戏")}
        guard script.name.range(of:"^Main-[a-f0-9]{5}\\.js$",options:.regularExpression) != nil,
              script.name.utf8.count==13 else{throw GameCacheFailure(message:"游戏脚本名称异常，停止适配")}
        return Candidate(root:root,script:script.name,id:script.id,target:try objectURL(script.id,base:base))
    }
    static func resolve(base:URL)throws->GameCacheSelection {
        let item=try candidate(base:base)
        guard let profile=try bundled(item) else{throw GameCacheFailure(message:"未收录此脚本，需检查兼容性")}
        return GameCacheSelection(root:item.root,profile:profile,target:item.target)
    }
    static func bundled(_ item:Candidate,profiles:[GameCacheProfile]=GameCacheProfile.supported)throws->GameCacheProfile? {
        let known=profiles.first{$0.script==item.script || $0.objectID==item.id}
        if let known,known.script != item.script || known.objectID != item.id {
            throw GameCacheFailure(message:"已知脚本名称与对象编号不匹配，停止适配")
        }
        return known
    }
    static func readScript(_ url:URL)throws->Data {
        let values=try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
        guard values.isRegularFile==true,let size=values.fileSize,(32...64*1024*1024).contains(size) else {
            throw GameCacheFailure(message:"脚本文件类型或大小异常，停止适配")
        }
        return try Data(contentsOf:url)
    }
    // DCC names its objects by SHA-1. This verifies local consistency, not publisher identity.
    static func localProfile(_ item:Candidate,original:Data)throws->GameCacheProfile {
        let id=Insecure.SHA1.hash(data:original).map{String(format:"%02x",$0)}.joined()
        guard id==item.id else{throw GameCacheFailure(message:"\(item.script) 原件与目录不一致或备份缺失，停止适配")}
        return GameCacheProfile(script:item.script,objectID:id,resource:nil,originalHash:hash(original))
    }
    static func checkInterfaces(_ source:String)throws {
        let classes=["AreaBossMgr","AreaBossModel","BagModel","CombatMgr","EventFollowMgr",
                     "MapModel","MapPathMgr","OutEventModel","PlayerModel","RockerMgr",
                     "SceneMgr","UIMgr","WildMapMgr","WildModel","SkillCardItem","RockerControl"]
        let required=classes.map{$0+"=class"} + ["ConfigMgr2=","GetOpenViewOrder(","GetCurControlHeroEId(",
            "CheckHasWorldInfo(","ClearEventFollow(","OnClickHandler(){","TryOperate(e){","SetTryCastSkill("]
        let bytes=Data(source.utf8)
        for match in required where bytes.range(of:Data(match.utf8)) == nil {
            throw GameCacheFailure(message:"缺少游戏接口 \(match)，需更新助手")
        }
        guard !isAssistantSource(source) else{throw GameCacheFailure(message:"原件包含助手脚本，停止适配")}
    }
    static func isAssistantSource(_ text:String)->Bool {
        text.contains("yzlm-native-boss-v2") || text.contains("yzlm-boss-bridge-v1")
    }
    static func source(original:Data,profile:GameCacheProfile)throws->String {
        guard hash(original)==profile.originalHash,original.count>32 else{throw GameCacheFailure(message:"原始脚本校验失败，未修改游戏")}
        let key:[UInt8]=[0x8f,0xbf,0x3b,0x77,0x8f,0xc9,0x86,0xd8,0x12,0xa8,0x4c,0x9e,0xbd,0x4a,0xba,0x2d]
        let data=Data(original.dropFirst(12).dropLast(20).enumerated().map{$0.element ^ key[$0.offset%16]})
        guard let text=String(data:data,encoding:.utf8),text.components(separatedBy:needle).count==2 else{throw GameCacheFailure(message:"游戏脚本入口不匹配，未修改游戏")}
        if profile.resource == nil {try checkInterfaces(text)}
        return text
    }
    static func isInjected(_ current:Data,source:String)->Bool {
        guard let text=String(data:current,encoding:.utf8),let range=source.range(of:needle) else{return false}
        let prefix=String(source[..<range.lowerBound])+",";let suffix=String(source[range.lowerBound...])
        guard text.hasPrefix(prefix),text.hasSuffix(suffix),text.count>prefix.count+suffix.count else{return false}
        let body=text.dropFirst(prefix.count).dropLast(suffix.count)
        return body.contains("yzlm-native-boss-v2") || body.contains("yzlm-boss-bridge-v1")
    }
    struct Inspection {
        let selection:GameCacheSelection
        let original:Data
        let current:Data
        let source:String
        let installed:Bool
    }
    static func backupURL(support:URL,key:String)throws->URL {
        let url=support.appendingPathComponent("Backups/\(key)/OriginalCache.bin")
        try regularPath(url,under:support)
        return url
    }
    static func inspect(_ item:Candidate,support:URL,resources:URL,
                        profiles:[GameCacheProfile]=GameCacheProfile.supported)throws->Inspection {
        let current=try readScript(item.target)
        let profile:GameCacheProfile,original:Data
        if let known=try bundled(item,profiles:profiles),let name=known.resource {
            original=try readScript(resources.appendingPathComponent(name+".bin"))
            profile=known
        } else {
            // Once patched, the DCC object no longer contains the original bytes.
            let backup=try backupURL(support:support,key:"DCC-"+item.id)
            original=FileManager.default.fileExists(atPath:backup.path) ? try readScript(backup) : current
            profile=try localProfile(item,original:original)
        }
        let text=try source(original:original,profile:profile)
        let installed=current != original
        guard !installed || isInjected(current,source:text) else {
            throw GameCacheFailure(message:"当前脚本与原件或助手备份不匹配，未修改游戏")
        }
        let selection=GameCacheSelection(root:item.root,profile:profile,target:item.target)
        return Inspection(selection:selection,original:original,current:current,source:text,installed:installed)
    }
    static func compiled(selection:GameCacheSelection,base:URL)throws->[URL] {
        try ["arm64.cache","arm64.meta"].map {ext in
            let url=base.appendingPathComponent("codecache/\(selection.profile.script).\(ext)")
            try regularPath(url,under:base);return url
        }
    }
}

// Give the game time to connect before restarting it. Never carry a deadline across versions.
struct AutoAdaptSchedule {
    private var pending:(id:String,deadline:TimeInterval)?
    mutating func cancel(){pending=nil}
    mutating func remaining(id:String,eligible:Bool,handled:Bool,now:TimeInterval)->Int? {
        guard eligible,!handled else{cancel();return nil}
        if pending?.id != id {pending=(id,now+15)}
        guard let deadline=pending?.deadline else{return nil}
        return max(0,Int(ceil(deadline-now)))
    }
}
