import Foundation
@main struct RedPacketLedgerTests {
 static func packet(_ key:String,_ state:Int?,_ amount:Double?,attempt:Bool=true,currency:String="水晶")throws->PacketRecord {
  var value:[String:Any]=["key":key,"id":"90071992547409931234","channel":1000,"type":1,"seenAt":1000.0,"expires":9000.0,"status":"pending","attempted":attempt,"name":"聊天红包","currencyId":3,"currencyName":currency]
  if let state {value["serverStatus"]=state};if let amount {value["myAmount"]=amount}
  return try JSONDecoder().decode(PacketRecord.self,from:JSONSerialization.data(withJSONObject:value))
 }
 static func main()throws {
  var ledger=RedPacketLedger()
  _=ledger.merge([try packet("a",0,nil)])
  assert(ledger.confirmedCount==0 && ledger.totals.isEmpty)
  _=ledger.merge([try packet("a",1,12)])
  for _ in 0..<100 {_=ledger.merge([try packet("a",1,12)])}
  assert(ledger.confirmedCount==1 && ledger.autoCount==1 && ledger.totals["水晶"]==12)
  _=ledger.merge([try packet("a",nil,nil)]);assert(ledger.totals["水晶"]==12,"Cache eviction must not erase a verified reward")
  _=ledger.merge([try packet("b",1,5,attempt:false,currency:"协作币")]);assert(ledger.confirmedCount==2 && ledger.autoCount==1 && ledger.totals.count==2)
  ledger=try JSONDecoder().decode(RedPacketLedger.self,from:JSONEncoder().encode(ledger))
  assert(ledger.records.count==2 && ledger.totals["协作币"]==5)
  assert(ledger.readable().contains("12 水晶") && ledger.readable().contains("此前或手动"))
  try verifyLast30Days()
  print("PASS: durable per-packet ledger, pending excluded from totals, no duplicate awards, cache eviction retention, automatic/manual distinction and currency-separated amounts")
 }

 static func verifyLast30Days() throws {
  let calendar = RedPacketDay.calendar
  let today = calendar.date(from: DateComponents(year: 2026, month: 12, day: 1))!
  let first = calendar.date(byAdding: .day, value: -29, to: today)!
  func milliseconds(_ date: Date) -> Double { date.timeIntervalSince1970 * 1000 }

  var oldest = try packet("oldest", 1, 7, attempt: false, currency: "协作币")
  oldest.seenAt = milliseconds(first)
  var claimedAfterMidnight = try packet("today", 1, 3)
  claimedAfterMidnight.seenAt = milliseconds(today) - 1000
  claimedAfterMidnight.sentAt = milliseconds(today) + 100
  var older = try packet("out-of-range", 1, 100)
  older.seenAt = milliseconds(first) - 1
  var pending = try packet("pending", nil, nil)
  pending.seenAt = milliseconds(today)
  var future = try packet("future", 1, 100)
  future.seenAt = milliseconds(today) + 60_001
  var ledger = RedPacketLedger()
  _ = ledger.merge([oldest, claimedAfterMidnight, older, pending, future, oldest])
  let days = ledger.last30Days(through: today.addingTimeInterval(60))
  assert(days.count == 30)
  assert(days.first?.id == first && days.first?.amounts == ["协作币": 7])
  assert(days.last?.id == today && days.last?.amounts == ["水晶": 3])
  assert(days.dropFirst().dropLast().allSatisfy { $0.count == 0 && $0.amounts.isEmpty })
  assert(days.map(\.count).reduce(0, +) == 2)
  print("PASS: 30 Beijing calendar days, zero days, send date across midnight, currency groups, bounds, pending and duplicates")
 }

}
