import Foundation

struct AppVersion:Comparable,Equatable {
    let parts:[Int]
    init?(_ value:String){
        let text=value.hasPrefix("v") ? String(value.dropFirst()) : value
        let fields=text.split(separator:".",omittingEmptySubsequences:false)
        guard fields.count==3,fields.allSatisfy({!$0.isEmpty && $0.allSatisfy({$0.isASCII && $0.isNumber})}),fields.allSatisfy({Int($0) != nil}) else{return nil}
        parts=fields.map{Int($0)!}
    }
    static func <(a:Self,b:Self)->Bool{a.parts.lexicographicallyPrecedes(b.parts)}
}
struct AppRelease:Identifiable {
    let version:String
    let body:String?
    let archive:URL
    let checksum:URL
    let size:Int64
    var tag_name:String{"v"+version}
    var id:String{version}
}
enum UpdatePolicy {
    static let localRoot=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/HeroBossAssistant/Releases",isDirectory:true)
    static let bundleID="local.luca.HeroBossAssistant"
    static let certificate="67178F9B8360DCA7AF13C8E450EE6F2709F856AC"
    static let requirement="identifier \"\(bundleID)\" and certificate leaf = H\"\(certificate)\""
    static func releases(in root:URL=localRoot)throws->[AppRelease] {
        let fm=FileManager.default
        if !fm.fileExists(atPath:root.path){return []}
        func fileSize(_ url:URL)->Int64? {
            guard let attrs=try? fm.attributesOfItem(atPath:url.path),attrs[.type] as? FileAttributeType == .typeRegular else{return nil}
            return (attrs[.size] as? NSNumber)?.int64Value
        }
        var result=[AppRelease]()
        for folder in try fm.contentsOfDirectory(at:root,includingPropertiesForKeys:nil,options:.skipsHiddenFiles) {
            let version=folder.lastPathComponent
            guard !version.hasPrefix("v"),AppVersion(version) != nil,
                  (try? fm.attributesOfItem(atPath:folder.path)[.type]) as? FileAttributeType == .typeDirectory else{continue}
            let archive=folder.appendingPathComponent("BossAssistant-\(version)-macos-arm64.zip")
            let sum=archive.appendingPathExtension("sha256"),notes=folder.appendingPathComponent("notes.md")
            guard let size=fileSize(archive),size>0,size<=250_000_000,let length=fileSize(sum),length>0,length<2048 else{continue}
            let body=(fileSize(notes) ?? .max)<100_000 ? try? String(contentsOf:notes,encoding:.utf8):nil
            result.append(AppRelease(version:version,body:body,archive:archive,checksum:sum,size:size))
        }
        return result.sorted{AppVersion($0.version)! > AppVersion($1.version)!}
    }
    static func checksum(_ text:String,filename:String)->String?{
        let fields=text.trimmingCharacters(in:.whitespacesAndNewlines).split(whereSeparator:{$0.isWhitespace})
        guard fields.count==2,fields[1]==Substring(filename),fields[0].count==64,fields[0].allSatisfy({$0.isASCII && $0.isHexDigit}) else{return nil}
        return fields[0].lowercased()
    }
    static func safeArchive(_ data:Data)->Bool{
        // Read the ZIP central directory before extraction; this app needs no symlinks or ZIP64.
        func u16(_ i:Int)->Int{Int(data[i]) | Int(data[i+1])<<8}
        func u32(_ i:Int)->UInt32{UInt32(data[i]) | UInt32(data[i+1])<<8 | UInt32(data[i+2])<<16 | UInt32(data[i+3])<<24}
        guard data.count>=22 else{return false}
        var end:Int?
        for i in stride(from:data.count-22,through:max(0,data.count-65557),by:-1){if u32(i)==0x06054b50 && i+22+u16(i+20)==data.count{end=i;break}}
        guard let end,u16(end+4)==0,u16(end+6)==0,u16(end+8)==u16(end+10) else{return false}
        let count=u16(end+10);var offset=Int(u32(end+16));var expanded:UInt64=0
        guard count>0,count<5000,offset<end else{return false}
        for _ in 0..<count {
            guard offset+46<=end,u32(offset)==0x02014b50,u16(offset+8)&1==0 else{return false}
            let length=u16(offset+28),extra=u16(offset+30),comment=u16(offset+32)
            guard offset+46+length+extra+comment<=end,let name=String(data:data[(offset+46)..<(offset+46+length)],encoding:.utf8),!name.contains("\\"),!name.contains("\0"),!name.hasPrefix("/"),!name.split(separator:"/").contains(".."),name.hasPrefix("首领助手.app/") || name.hasPrefix("__MACOSX/") else{return false}
            let mode=(u32(offset+38)>>16)&0xf000
            guard mode==0 || mode==0x8000 || mode==0x4000 else{return false}
            expanded+=UInt64(u32(offset+24));guard expanded<1_000_000_000 else{return false}
            offset+=46+length+extra+comment
        }
        return offset==end
    }
}
