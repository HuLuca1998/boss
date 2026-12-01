import Charts
import SwiftUI

struct RedPacketStatisticsView: View {
    @ObservedObject var model: AppModel
    @State private var selectedCurrency: String?

    private let dayFormat = Date.FormatStyle(
        locale: Locale(identifier: "zh_CN"),
        calendar: RedPacketDay.calendar,
        timeZone: RedPacketDay.calendar.timeZone
    ).month(.twoDigits).day(.twoDigits)

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let days = model.packetLedger.last30Days()
            let currencies = Set(days.flatMap { $0.amounts.keys }).sorted()
            let currency = selectedCurrency.flatMap { currencies.contains($0) ? $0 : nil } ?? currencies.first
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("最近 30 天领取统计").font(.title2.bold())
                    Text("\(days.first?.id.formatted(dayFormat) ?? "") – \(days.last?.id.formatted(dayFormat) ?? "") · 共领取 \(days.reduce(0) { $0 + $1.count }) 个")
                        .foregroundStyle(.secondary)

                    trend("每日领取数量", unit: "个", days: days, color: .teal) { Double($0.count) }

                    VStack(alignment: .leading, spacing: 8) {
                        if currencies.count > 1 {
                            Picker("金额货币", selection: Binding(get: { currency }, set: { selectedCurrency = $0 })) {
                                ForEach(currencies, id: \.self) { Text($0).tag(Optional($0)) }
                            }
                            .fixedSize()
                        }
                        if let currency {
                            trend("每日领取金额", unit: currency, days: days, color: .cyan) {
                                $0.amounts[currency, default: 0]
                            }
                        } else {
                            trend("每日领取金额", unit: "金额", days: days, color: .cyan) { _ in 0 }
                            Text("这 30 天暂无已核验的红包金额。").font(.caption).foregroundStyle(.secondary)
                        }
                    }

                    dailyDetails(days)
                    Text("按北京时间统计本机已核验记录。自动领取按请求日期，缺少请求时间的记录按发现日期归档。")
                        .font(.caption).foregroundStyle(.secondary)
                }
                .padding(24)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .frame(minWidth: 650, minHeight: 560)
    }

    private func trend(
        _ title: String, unit: String, days: [RedPacketDay], color: Color,
        value: (RedPacketDay) -> Double
    ) -> some View {
        let values = days.map(value)
        let maximum = values.max() ?? 0
        return VStack(alignment: .leading, spacing: 10) {
            Text("\(title)（\(unit)）").font(.headline)
            Chart {
                ForEach(days.indices, id: \.self) { index in
                    LineMark(x: .value("日期序号", index), y: .value(unit, values[index]))
                        .foregroundStyle(color)
                }
            }
            .chartXScale(domain: 0...29)
            .chartYScale(domain: 0...max(1, maximum * 1.1))
            .chartXAxis {
                AxisMarks(values: .init(arrayLiteral: 0, 7, 14, 21, 29)) { (mark: AxisValue) in
                    AxisGridLine()
                    AxisTick()
                    if let index = mark.as(Int.self), days.indices.contains(index) {
                        AxisValueLabel(anchor: index == 29 ? .topTrailing : .topLeading, collisionResolution: .disabled) {
                            Text(days[index].id.formatted(dayFormat))
                        }
                    }
                }
            }
            .frame(height: 152)
            .accessibilityLabel(title)
        }
    }

    private func dailyDetails(_ days: [RedPacketDay]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("每日明细").font(.headline)
            Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 8) {
                GridRow {
                    Text("日期")
                    Text("数量")
                    Text("领取金额")
                }.font(.caption.bold()).foregroundStyle(.secondary)
                Divider().gridCellUnsizedAxes(.horizontal)
                ForEach(days.reversed()) { day in
                    GridRow {
                        Text(day.id.formatted(dayFormat))
                        Text("\(day.count) 个").monospacedDigit()
                        Text(day.amounts.isEmpty ? "—" : day.amounts.sorted { $0.key < $1.key }.map { name, amount in
                            "\(amount.formatted(.number)) \(name)"
                        }.joined(separator: " · "))
                    }.font(.callout)
                }
            }
        }
    }
}
