const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let socket, loaded = false, planLoaded = false;
const nativeEvents = [];
class BagVo {
  constructor(type) { this.bagType = type; this.cellMap = new Map(); }
  RefreshAll(cells) {
    if (cells == null) return;
    this.cellMap = new Map();
    for (const [index, item] of cells) {
      this.cellMap.set(index, { item, cellIndex: index || -1, itemId: item.item_id, itemCount: item.item_count,
        GetItemType: () => 'moshi', CheckIsLock: () => item.lock_tag === 1 });
    }
  }
}
let bag = new BagVo('magic_stone');
const cellData = (value, count = 1) => ({ item_id: 70001, item_count: count, item_bind: 1, lock_tag: 1,
  magic_stone_refine_plan: 1, magic_stone_potential: [{ id: 520, value }, { id: 9999, value: 1234 }],
  magic_stone_plan: [{ char_idx: 1, plan: [{ key: 2, value: 0 }] }],
});
const stone = cellData(5000);
const staticTables = {
  item_common: [{ id: 70001, quality: 4 }],
  magic_stone_potential_affix_pool: [{ id: 520, type: 41, name: '末日余烬', desc: '时间增加{0}',
    bonus_type: 5, boune_value: { 2: [0, 0, 500, 2000] }, activation_condition: { 1: [6, 1] } }],
  specialization_magicstone: [{ id: 70001, name_type: [1], shape: 1, attr_bonus: { 145: 60 },
    specialization_id: [6], regular_refine_plan: { 6: 1 }, old_magic_stone_process_plan: { 6: 2 } }],
  specialization_magicstone_type: [{ id: 1, quelity_des: '圆盾' }],
  specialization_skill: [{ id: 6, name: '末日化身', occupation: 6 }],
  specialization_magicstone_combine: [{ id: 1, shape: { 1: 1 }, skill_id: { 6: 196010 } }],
  magic_stone_refine: [{ id: 1, own_class_random_affix_weight: { 520: 10 }, cross_class_random_affix_weight: { 520: 5 },
    normal_value_random_range_plan: 1, enhanced_value_random_range_plan: 2 }],
  refine_potential_value_range: [{ id: 1, plan: 1, value_range: [0, 400], weight: 3296 }],
  magic_stone_resonance_weight: [{ id: 1, magic_stone_quality: 4, weight: 55 }],
};
const env = {
  BagVo, Map, types: { misc: { yes: 1 } }, L: key => key,
  BagModel: { inst: {
    GetBagVoByBagType(type) { assert.equal(type, 'magic_stone'); return bag; },
    GetBagItemInfoList(type, mainOnly) {
      assert.equal(type, 'magic_stone'); assert.equal(mainOnly, true);
      return Array.from(bag.cellMap, ([cellIndex, itemVo]) => ({ cellIndex, itemVo }));
    },
  } },
  VocationSpecializationModel: { inst: {
    IsRealRoleMagicStoneLoaded: () => loaded,
    GetRoleSystemInfo: () => ({ curSchemeId: 6, curSchemeOcc: 6, schemeList: [{ schemeId: 6,
      magicStoneInfo: { suitId: 1, stoneSlotList: [{ slotId: 0, stoneId: 70001, cellIndex: 0, stoneItem: stone }, { slotId: 1 }] } }] }),
    IsMagicStonePlanOwnerCurrent: () => planLoaded, GetUsedMagicStonePlanNo: () => 2,
    GetMagicStonePlans: () => [{ no: 2, suit_id: 1, stones: [{ key: 0, value: stone }] }],
    GetMagicStoneItemListForPreview() { nativeEvents.push('preview'); throw Error('unexpected preview'); },
    EnsureRealRoleMagicStoneInfo() { nativeEvents.push('server query'); throw Error('unexpected server query'); },
  } },
  configTable: Object.fromEntries(Object.keys(staticTables).map(key => [key, key])),
  ConfigMgr2: { inst: { GetCfg: table => ({ GetCfgList: () => staticTables[table] }),
    GetKey: (table, id) => staticTables[table].find(row => row.id === id) } },
  ItemHelper: { GetItemName: () => '迅击圆盾' },
  getPotentialBouneMinMax: () => ({ min: 500, max: 2000 }),
  formatPotentialBouneRangeText: () => '0.5-2s',
  formatPotentialValueDisplay: (_cfg, pot) => `${Math.round((0.5 + pot.value / 10000 * 1.5) * 10) / 10}s`,
  WebSocket: class { constructor() { socket = this; this.readyState = 1; } send(value) { this.response = value; } },
  setTimeout(fn, ms) { if (ms === 1000) fn(); },
};
vm.runInNewContext(fs.readFileSync('BossAssistant/Resources/Runtime.js', 'utf8'), env);
function call(section) {
  socket.onmessage({ data: JSON.stringify({ id: 1, op: 'readMagicStones', section }) });
  return JSON.parse(socket.response);
}

const pending = call().result;
assert.deepEqual(pending.bag, { sync: 'unknown', observedCount: 0, totalCount: null, cells: [] });
assert.equal(pending.equipped, null);
assert.equal(pending.plans, null);
new BagVo('others_bag').RefreshAll([]);
bag.RefreshAll(null);
assert.equal(call().result.bag.totalCount, null);

loaded = planLoaded = true;
bag.RefreshAll([[24, cellData(10000, 2)], [0, stone]]);
let report = call().result;
assert.equal(report.bag.totalCount, 3);
assert.deepEqual(report.bag.cells.map(row => [row.cellIndex, row.item.itemId, row.item.potentials[0].display]), [[0, 70001, '1.3s'], [24, 70001, '2s']]);
assert.equal(report.bag.cells[0].item.locked, true);
assert.equal(report.bag.cells[0].item.potentials[0].rawValue, 5000);
assert.equal(report.bag.cells[0].item.potentials[1].known, false);
assert.equal(report.equipped.schemes[0].slots[0].cellIndex, 0);
assert.equal(report.equipped.schemes[0].slots[1].item, null);
assert.equal(report.plans.entries[0].slots[0].item.itemId, 70001);
bag.cellMap.delete(24);
assert.equal(call().result.bag.totalCount, 1);
assert.throws(() => bag.RefreshAll([null]));
assert.equal(call().result.bag.totalCount, null);
bag.RefreshAll([]);
assert.equal(call().result.bag.totalCount, 0);
bag = new BagVo('magic_stone');
assert.equal(call().result.bag.totalCount, null);

const catalog = call('catalog').result;
assert.deepEqual(catalog.affixes[0].activationCondition, { 1: [6, 1] });
assert.equal(catalog.affixes[0].displayRange, '0.5-2s');
assert.equal(catalog.refinePlans[0].crossClassWeights[520], 5);
assert.equal(catalog.stones[0].oldStoneRefinePlans[6], 2);
assert.equal(catalog.valueRanges[0].weight, 3296);
assert.equal(call('write').error, 'invalid_magic_stone_section');

bag.RefreshAll(Array.from({ length: 500 }, (_, index) => [index, cellData(5000)]));
report = call('inventory').result;
assert.equal(report.bag.totalCount, 500);
assert.equal(report.bag.cells.at(-1).cellIndex, 499);
assert.ok(Buffer.byteLength(socket.response, 'utf8') < 1_048_576);
assert.deepEqual(nativeEvents, []);
console.log('PASS magic stone bag grid, totals, native potential display, saved references, full catalog, and 500-cell response');
