import Foundation
@main struct RecoveryPolicyTests {
 static func main()throws {
  for (quality,flash,expected) in [(5,0,false),(5,1,true),(5,2,true),(6,1,false),(4,2,false),(5,-1,false),(5,3,false)] {
   let drop=AssistStatus.EquipmentDrop(item:1,name:"同名装备",count:1,quality:quality,flash:flash,mode:"follow",at:1)
   assert(drop.isFlashOrange==expected)
  }
  let failure=AssistStatus.Dialog(id:1183,token:"network",kind:"network",canConfirm:true)
  let replaced=AssistStatus.Dialog(id:1183,token:"other",kind:"replaced",canConfirm:true)
  let unknown=AssistStatus.Dialog(id:1004,token:"buy",kind:"network",canConfirm:true)
  let unsafe=AssistStatus.Dialog(id:1183,token:"noRetry",kind:"network",canConfirm:false)
  var network=NetworkRecovery()
  for t in 0..<90 {assert(!network.observe(failure,allowed:true,now:Double(t)))}
  assert(network.observe(failure,allowed:true,now:90))
  for t in 91..<390 {assert(!network.observe(failure,allowed:true,now:Double(t)))}
  assert(network.observe(failure,allowed:true,now:390))
  for interrupted in [nil,replaced,unknown,unsafe,failure] {
    network=NetworkRecovery()
    for t in 0..<89 {assert(!network.observe(failure,allowed:true,now:Double(t)))}
    assert(!network.observe(interrupted,allowed:interrupted?.token != failure.token,now:89))
    assert(!network.observe(failure,allowed:true,now:91))
    assert(!network.observe(failure,allowed:true,now:40000))
  }
  print("PASS network retry requires 90s continuous confirmation, rate limit, dismissal, opt-out, gap and account guards")
  var p=RecoveryPolicy();p.observe(token:"a",now:0)
  for _ in 0..<100 {p.observe(token:"a",now:40)}
  assert(!p.locked && p.hits.count==1)
  p.observe(token:"b",now:59);assert(p.locked)
  let data=try JSONEncoder().encode(p);p=try JSONDecoder().decode(RecoveryPolicy.self,from:data);assert(p.locked)
  p.observe(token:"c",now:1000);assert(p.locked)
  assert(p.remaining(now:59)==3600)
  assert(!p.retryIfDue(now:3658));assert(p.retryIfDue(now:3659));assert(!p.locked)
  assert(!p.retryIfDue(now:9999))
  var legacy=try JSONDecoder().decode(RecoveryPolicy.self,from:Data("{\"hits\":[],\"seen\":[],\"locked\":true}".utf8))
  assert(!legacy.retryIfDue(now:5000));assert(legacy.retryAt==8600)
  assert(!legacy.retryIfDue(now:8599));assert(legacy.retryIfDue(now:8600))
  p.unlock();p.observe(token:"b",now:1001);assert(!p.locked,"Re-reading the held popup after manual resume must not recount it")
  p.observe(token:"d",now:1002);assert(!p.locked);p.observe(token:"e",now:1063);assert(!p.locked)
  p.observe(token:"f",now:1064);assert(p.locked)
  print("PASS: rolling 60-second/two-event lock, duplicate event/popup observations, durable one-hour lock, legacy migration, timed retry and manual unlock")
 }
}
