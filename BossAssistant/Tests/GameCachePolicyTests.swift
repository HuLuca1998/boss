import Foundation

@main struct GameCachePolicyTests {
    static func reject(line:Int = #line,_ body:()throws->Void){do{try body();fatalError("Expected rejection at line \(line)")}catch{}}
    static func tree(_ entries:[(String,String,String)])->Data {
        // DCC pads the entire object to four bytes and appends eight metadata bytes per entry.
        var body=Data()
        // Header is padded independently; all offsets then remain four-byte aligned.
        for (mode,name,id) in entries {
            body.append(Data("\(mode) \(name)\0".utf8))
            var i=id.startIndex
            while i<id.endIndex {let j=id.index(i,offsetBy:2);body.append(UInt8(id[i..<j],radix:16)!);i=j}
            while body.count%4 != 0{body.append(0)}
            body.append(Data(repeating:0,count:8))
        }
        var data=Data("tree \(body.count)\0".utf8)
        while data.count%4 != 0{data.append(0)}
        data.append(body);return data
    }
    static func main()throws {
        var timer=AutoAdaptSchedule()
        precondition(timer.remaining(id:"a",eligible:true,handled:false,now:0)==15)
        precondition(timer.remaining(id:"a",eligible:true,handled:false,now:10)==5)
        precondition(timer.remaining(id:"b",eligible:true,handled:false,now:15)==15)
        precondition(timer.remaining(id:"b",eligible:false,handled:false,now:24)==nil)
        precondition(timer.remaining(id:"b",eligible:true,handled:false,now:30)==15)
        precondition(timer.remaining(id:"b",eligible:true,handled:false,now:45)==0)
        precondition(timer.remaining(id:"b",eligible:true,handled:true,now:60)==nil)
        let fm=FileManager.default
        let base=fm.temporaryDirectory.appendingPathComponent("game-cache-tests-"+UUID().uuidString).resolvingSymlinksInPath()
        try fm.createDirectory(at:base,withIntermediateDirectories:true);defer{try? fm.removeItem(at:base)}
        for layout in ["Info.plist","Contents/Info.plist","Wrapper/renamed.app/Info.plist"] {
            let app=base.appendingPathComponent(UUID().uuidString+" 勇者联盟.app")
            let plist=app.appendingPathComponent(layout)
            try fm.createDirectory(at:plist.deletingLastPathComponent(),withIntermediateDirectories:true)
            func writeInfo(_ id:String,_ version:String)throws {
                try PropertyListSerialization.data(fromPropertyList:["CFBundleIdentifier":id,"CFBundleShortVersionString":version],format:.binary,options:0).write(to:plist)
            }
            try writeInfo(GameInstallation.bundleID,"1.16.3")
            try GameInstallation.validate(at:app)
            try writeInfo(GameInstallation.bundleID,"1.17.0")
            do {try GameInstallation.validate(at:app);fatalError("Unsupported installation accepted")}
            catch {assert(error.localizedDescription.contains("1.17.0"));assert(error.localizedDescription.contains(app.path))}
            try writeInfo("unrelated.game","1.16.3")
            reject{try GameInstallation.validate(at:app)}
        }
        reject{try GameInstallation.validate(at:base.appendingPathComponent("missing.app"))}
        let root=String(repeating:"a",count:40),js=String(repeating:"b",count:40)
        func put(_ id:String,_ data:Data)throws {
            let url=try GameCachePolicy.objectURL(id,base:base)
            try fm.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
            try data.write(to:url)
        }
        try JSONSerialization.data(withJSONObject:["root":root]).write(to:base.appendingPathComponent("head.json"))
        try put(root,tree([("40000","js",js)]))
        for profile in GameCacheProfile.supported {
            try put(js,tree([("100644",profile.script,profile.objectID)]))
            let selection=try GameCachePolicy.resolve(base:base)
            assert(selection.profile==profile)
            let compiled=try GameCachePolicy.compiled(selection:selection,base:base)
            assert(compiled[0].lastPathComponent==profile.script+".arm64.cache")
            let resources=URL(fileURLWithPath:CommandLine.arguments[1])
            let original=try Data(contentsOf:resources.appendingPathComponent(profile.resource!+".bin"))
            let source=try GameCachePolicy.source(original:original,profile:profile)
            assert(!GameCachePolicy.isInjected(original,source:source))
            let patched=source.replacingOccurrences(of:GameCachePolicy.needle,with:",(function(){/* yzlm-native-boss-v2 */})();"+GameCachePolicy.needle)
            assert(GameCachePolicy.isInjected(Data(patched.utf8),source:source))
            assert(!GameCachePolicy.isInjected(Data(("tamper"+patched).utf8),source:source))
            assert(!GameCachePolicy.isInjected(Data("yzlm-native-boss-v2".utf8),source:source))
            reject{_ = try GameCachePolicy.source(original:Data(original.dropLast()),profile:profile)}
        }
        // Treat a known release as a future update. No bundled profile or resource is available.
        let fixture=GameCacheProfile.supported.last!
        let resources=URL(fileURLWithPath:CommandLine.arguments[1])
        let bytes=try Data(contentsOf:resources.appendingPathComponent(fixture.resource!+".bin"))
        try put(fixture.objectID,bytes)
        let item=try GameCachePolicy.candidate(base:base)
        func inspect()throws->GameCachePolicy.Inspection {
            try GameCachePolicy.inspect(GameCachePolicy.candidate(base:base),support:base,resources:base,profiles:[])
        }
        let fresh=try inspect()
        precondition(!fresh.installed && fresh.selection.profile.resource==nil)
        let backup=try GameCachePolicy.backupURL(support:base,key:fresh.selection.profile.backupKey)
        precondition(!fm.fileExists(atPath:backup.path))
        try fm.createDirectory(at:backup.deletingLastPathComponent(),withIntermediateDirectories:true)
        try bytes.write(to:backup)
        let edited=fresh.source.replacingOccurrences(of:GameCachePolicy.needle,with:",/* yzlm-native-boss-v2 */true"+GameCachePolicy.needle)
        try Data(edited.utf8).write(to:item.target)
        let recovered=try inspect()
        precondition(recovered.installed && recovered.original==bytes)
        try Data(bytes.dropLast()).write(to:backup)
        reject{_ = try inspect()}
        try fm.removeItem(at:backup)
        reject{_ = try inspect()}
        try bytes.write(to:item.target)
        reject{try GameCachePolicy.checkInterfaces(fresh.source.replacingOccurrences(of:"SkillCardItem=class",with:"Missing=class"))}
        try put(js,tree([("100644","Main-abcde.js",fixture.objectID)]))
        reject{_ = try GameCachePolicy.inspect(GameCachePolicy.candidate(base:base),support:base,resources:resources)}
        try put(js,tree([("100644","Main-invalid.js",fixture.objectID)]))
        reject{_ = try GameCachePolicy.candidate(base:base)}
        print("PASS: local detection, backup recovery, damaged/missing backup, binding loss and identity conflict")
        let p=GameCacheProfile.supported[1]
        try put(js,tree([("100644","Main-unknown.js",p.objectID)]));reject{_ = try GameCachePolicy.resolve(base:base)}
        try put(js,tree([("100644",p.script,String(repeating:"c",count:40))]));reject{_ = try GameCachePolicy.resolve(base:base)}
        try put(js,tree(GameCacheProfile.supported.map{("100644",$0.script,$0.objectID)}));reject{_ = try GameCachePolicy.resolve(base:base)}
        try put(js,tree([("100644",p.script,p.objectID),("100644",p.script,p.objectID)]));reject{_ = try GameCachePolicy.resolve(base:base)}
        let valid=tree([("40000","js",js)])
        for count in 0..<valid.count {reject{_ = try GameCachePolicy.entries(Data(valid.prefix(count)))}}
        reject{_ = try GameCachePolicy.entries(tree([("40000","..",js)]))}
        reject{_ = try GameCachePolicy.objectURL("../../escape",base:base)}
        try put(js,tree([("100644",p.script,p.objectID)]))
        let path=try GameCachePolicy.objectURL(p.objectID,base:base)
        try fm.createDirectory(at:path.deletingLastPathComponent(),withIntermediateDirectories:true)
        try fm.createSymbolicLink(at:path,withDestinationURL:URL(fileURLWithPath:"/tmp/outside-cache"))
        reject{_ = try GameCachePolicy.resolve(base:base)}
        if CommandLine.arguments.count>2 {
            let current=try GameCachePolicy.inspect(GameCachePolicy.candidate(base:URL(fileURLWithPath:CommandLine.arguments[2])),support:base,resources:resources).selection
            print("Read-only live resolution: \(current.profile.script), root \(current.root)")
        }
        print("PASS: all \(GameCacheProfile.supported.count) supported hot updates, exact current tree selection, original hashes, patched identity, version mismatch, ambiguity, malformed trees, traversal and symlink rejection")
    }
}
