import Foundation
@main struct HuntLocationTests {
    static func main()throws {
        func snapshot(kind:String?,ready:Bool=true,area:Int=7,teleport:Bool=false)throws->Snapshot {
            var value:[String:Any]=["areaId":area,"fieldId":21,"serverTime":1,"rows":[],"isTeleporting":teleport]
            if let kind {value["location"]=["kind":kind,"name":"当前场景","sceneType":kind == "dungeon" ? 2 : 1,"ready":ready]}
            return try JSONDecoder().decode(Snapshot.self,from:JSONSerialization.data(withJSONObject:value))
        }
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"wild"),area:7) == .ready)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"dungeon"),area:7) == .away)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"wild",area:8),area:7) == .away)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"wild",ready:false),area:7) == .transition)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"loading"),area:7) == .transition)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:"wild",teleport:true),area:7) == .transition)
        assert(HuntLocationGate.evaluate(try! snapshot(kind:nil),area:7) == .unsupported)
        func regionalRetry(_ field:Int,keys:Int?=1,status:String="ready",kind:String="areaBoss")->Bool {
            let row=Boss(kind:kind,keyCount:keys,name:"绿龙首领",bossId:1,insId:10036,mapId:1,pointId:3,pointIndex:1,loaded:true,reviveTime:nil,cdSeconds:0,blocked:false,status:status)
            return PartyRouteRecovery.allowsRetry(row,fieldId:field)
        }
        assert(regionalRetry(35))
        assert(!regionalRetry(36) && !regionalRetry(0))
        assert(!regionalRetry(35,keys:0) && !regionalRetry(35,keys:nil))
        assert(!regionalRetry(35,status:"cooldown") && !regionalRetry(35,status:"unknown"))
        assert(regionalRetry(36,keys:nil,kind:"normal"))
        var retry=PartyRouteRecovery()
        func position(_ t:Double,_ x:Double=5)->GameLocation {
            GameLocation(kind:"wild",name:"测试",sceneType:5,ready:true,gameTime:t,dungeonId:1,heroPos:GamePosition(x:x,y:0,z:0))
        }
        assert(!retry.shouldProbe(position(0)))
        assert(!retry.shouldProbe(position(8000,10)))
        assert(!retry.shouldProbe(position(100,10)))
        assert(!retry.shouldProbe(position(8099,10)))
        assert(retry.shouldProbe(position(8100,10)))
        retry.markRetried()
        assert(!retry.shouldProbe(position(20000,10)))
        var busy=PartyRouteRecovery()
        assert(!busy.shouldProbe(position(0)))
        assert(busy.shouldProbe(position(8000))) // first observation unavailable
        assert(!busy.shouldProbe(position(15999)))
        assert(busy.shouldProbe(position(16000))) // still busy
        assert(!busy.shouldProbe(position(18000,9)))
        assert(!busy.shouldProbe(position(24000,9)))
        assert(busy.shouldProbe(position(26000,9)))
        assert(!busy.shouldProbe(position(64000,9)))
        var transferRetry=PartyRouteRecovery()
        assert(!transferRetry.shouldProbe(position(0)))
        transferRetry.resetPosition()
        assert(!transferRetry.shouldProbe(position(10000)))
        assert(transferRetry.shouldProbe(position(18000)))
        assert(transferRetry.shouldProbe(position(26000)))
        transferRetry.markRetried()
        assert(!transferRetry.shouldProbe(position(34000)))
        var regional=PartyRouteRecovery()
        assert(!regional.shouldProbe(position(0),regional:true))
        assert(regional.shouldProbe(position(8000),regional:true))
        assert(!regional.shouldProbe(position(16000),regional:true))
        let idle=#"{"navigation":{"singleActive":false,"wholeActive":false,"follow":null,"target":null},"locked":false,"nearbyReady":true,"combat":{"heroDead":false},"enemies":[]}"#
        func canRetry(_ json:String)throws->Bool {
            try JSONDecoder().decode(PartyRouteProbe.self,from:Data(json.utf8)).idle
        }
        assert(try! canRetry(idle))
        for change in [("[]","[{}]"),("null","{}"),("false","true"),("true","false")] {
            assert(try! !canRetry(idle.replacingOccurrences(of:change.0,with:change.1)))
        }
        let stuck = #"""
        {"location":{"dungeonId":10033,"sceneType":5,"heroPos":{"x":-13035.2,"y":0,"z":1313.58},"kind":"wild","gameTime":69000,"name":"幽暗沼泽Ⅲ","ready":true},
         "locked":false,"enemies":[],"combat":{"heroDead":false},"nearbyReady":true,
         "navigation":{"target":null,"follow":{"uid":10033501,"type":2,"auto":true,"position":{"x":-12903.7,"y":0,"z":874}},"eventId":null,"wholeActive":false,"singleActive":false},
         "keyboard":{"enabled":true,"pressed":[],"sceneType":5}}
        """#
        let point = #"{"kind":"normal","uid":10033501,"name":"深渊领主","bossId":703301,"insId":10033,"mapId":1361,"pointId":501,"pointIndex":0,"loaded":true,"status":"ready"}"#
        let boss=try JSONDecoder().decode(Boss.self,from:Data(point.utf8))
        var refresh=PartyRouteRecovery()
        var areaBoss=boss;areaBoss.kind="areaBoss"
        assert(!refresh.shouldRefresh(areaBoss,elapsed:75))
        assert(!refresh.shouldRefresh(boss,elapsed:14.9))
        assert(refresh.shouldRefresh(boss,elapsed:15))
        assert(!refresh.shouldRefresh(boss,elapsed:60))
        print("PASS: bounded stationary rechecks, one route retry, one late cooldown refresh and regional guards")
        let original=try JSONDecoder().decode(PartyRouteProbe.self,from:Data(stuck.utf8))
        assert(original.canRetry(boss,at:original.location))
        let cleared=stuck.replacingOccurrences(of:#""follow":\{[^\n]+?\}\},"eventId""#,with:#""follow":null,"eventId""#,options:.regularExpression)
        let emptyRoute=try JSONDecoder().decode(PartyRouteProbe.self,from:Data(cleared.utf8))
        assert(emptyRoute.idle && emptyRoute.canRetry(boss,at:original.location))
        assert(!emptyRoute.canRetry(boss,at:position(10000)))
        assert(!original.idle && original.staleBossMarker(for:boss,at:original.location))
        assert(!original.staleBossMarker(for:boss,at:nil))
        for (old,new) in [
            ("10033501","10034501"),("10033,","10034,"),("-13035.2","-13015.2"),
            (#""auto":true"#,#""auto":false"#),(#""type":2"#,#""type":1"#),
            (#""x":-12903.7,"y":0,"z":874"#,#""x":-13035.2,"y":0,"z":1312"#),
            (#""singleActive":false"#,#""singleActive":true"#),(#""wholeActive":false"#,#""wholeActive":true"#),
            (#""eventId":null"#,#""eventId":42"#),(#""pressed":[]"#,#""pressed":[87]"#),
            (#""target":null"#,#""target":{}"#),(#""enemies":[]"#,#""enemies":[{}]"#),
            (#""locked":false"#,#""locked":true"#),(#""nearbyReady":true"#,#""nearbyReady":false"#),
            (#""heroDead":false"#,#""heroDead":true"#),(#""ready":true"#,#""ready":false"#)
        ] {
            let sample=stuck.replacingOccurrences(of:old,with:new)
            assert(sample != stuck)
            let probe=try JSONDecoder().decode(PartyRouteProbe.self,from:Data(sample.utf8))
            assert(!probe.canRetry(boss,at:original.location))
            assert(!probe.staleBossMarker(for:boss,at:original.location))
        }
        for (old,new) in [("normal","areaBoss"),("ready","cooldown"),("10033501","null")] {
            let other=try JSONDecoder().decode(Boss.self,from:Data(point.replacingOccurrences(of:old,with:new).utf8))
            assert(!original.staleBossMarker(for:other,at:original.location))
        }
        print("PASS: stale automatic marker after team transfer, same point only, movement, active routes and input guards")
        let travel=try snapshot(kind:"wild",teleport:true)
        assert(HuntLocationGate.partyLoading(travel,managed:true))
        assert(!HuntLocationGate.partyLoading(travel,managed:false))
        assert(HuntLocationGate.partyLoading(try! snapshot(kind:"loading"),managed:true))
        assert(!HuntLocationGate.partyLoading(try! snapshot(kind:"wild"),managed:true))
        assert(!HuntLocationGate.partyLoading(try! snapshot(kind:"dungeon"),managed:true))
        var transfer=PartyExitTransfer()
        func empty(_ value:Snapshot,_ keys:Int=0)->Snapshot {
            var copy=value
            copy.areaBossKey=AreaBossKey(itemId:1,count:keys,limit:3)
            copy.party=PartyCapability(compatible:true,inTeam:false,leader:false)
            return copy
        }
        let home=empty(try snapshot(kind:"wild"))
        let returning=empty(travel)
        assert(!transfer.loading(returning,area:7,now:100))
        transfer.leftTeam(home,area:7,now:100)
        assert(transfer.pending(now:101))
        assert(transfer.loading(returning,area:7,now:101))
        assert(!transfer.loading(returning,area:8,now:101))
        assert(!transfer.loading(home,area:7,now:102))
        assert(!transfer.loading(empty(try! snapshot(kind:"dungeon")),area:7,now:102))
        assert(!transfer.loading(empty(travel,1),area:7,now:102))
        assert(!transfer.loading(returning,area:7,now:108))
        assert(!transfer.pending(now:108))
        transfer.leftTeam(empty(home,1),area:7,now:110)
        assert(!transfer.pending(now:111))
        print("PASS: confirmed zero-key party exit waits for a short transfer without clearing other recovery timers")
        // A long dungeon detour retains the original area and only a ready return resumes.
        let sequence=[try snapshot(kind:"wild")]+(0..<100).map{_ in try! snapshot(kind:"dungeon")}+[try snapshot(kind:"wild",ready:false),try snapshot(kind:"wild")]
        let states=sequence.map{HuntLocationGate.evaluate($0,area:7)}
        assert(states.first == .ready && states.last == .ready)
        assert(states.dropFirst().dropLast().filter{$0 == .ready}.isEmpty)
        print("PASS: original area, dungeon pause, different area, loading, teleport, legacy runtime, ready return after long detour")
    }
}
