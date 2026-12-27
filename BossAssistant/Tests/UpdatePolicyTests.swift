import Foundation
@main struct UpdatePolicyTests {
    static func main()throws{
        assert(AppVersion("1.3.9")! < AppVersion("1.4.0")!)
        assert(AppVersion("1.9.0")! < AppVersion("1.10.0")!)
        assert(AppVersion("v1.3.8")==AppVersion("1.3.8"))
        for value in ["1.2","1.2.3.4","1.2.beta","1.2.-1","1.2.3-pre","999999999999999999999.0.0"]{assert(AppVersion(value)==nil)}
        let name="BossAssistant-1.3.8-macos-arm64.zip"
        let hash=String(repeating:"a",count:64)
        assert(UpdatePolicy.checksum(hash+"  "+name+"\n",filename:name)==hash)
        assert(UpdatePolicy.checksum(hash+"  wrong.zip",filename:name)==nil)
        assert(UpdatePolicy.checksum("oops  "+name,filename:name)==nil)
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer{try? FileManager.default.removeItem(at:root)}
        for version in ["1.9.9","1.10.0","2.0.0","invalid"] {
            let dir=root.appendingPathComponent(version)
            try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
            let zip=dir.appendingPathComponent("BossAssistant-\(version)-macos-arm64.zip")
            try Data([1]).write(to:zip)
            if version != "2.0.0" {try Data([1]).write(to:zip.appendingPathExtension("sha256"))}
        }
        let sorted=try UpdatePolicy.releases(in:root)
        assert(sorted.map{$0.version}==["1.10.0","1.9.9"])
        try FileManager.default.createSymbolicLink(at:root.appendingPathComponent("3.0.0"),withDestinationURL:root)
        assert((try! UpdatePolicy.releases(in:root)).count==2)
        assert(!UpdatePolicy.safeArchive(Data()))
        if CommandLine.arguments.count>1{
            let folder=URL(fileURLWithPath:CommandLine.arguments[1])
            for name in ["valid","traversal","absolute","symlink","outside"]{
                let safe=UpdatePolicy.safeArchive(try Data(contentsOf:folder.appendingPathComponent(name+".zip")))
                assert(safe == (name=="valid"),"ZIP policy: \(name)")
            }
        }
        print("PASS: numeric versions, local release selection, missing files and symlinks, checksum format, ZIP traversal/symlink rejection")
    }
}
