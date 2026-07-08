// 校准：好食光在大学城三个铺面的月1对比 + 食堂内部区每店客流。
// 用于验证 TS 引擎复现 Python 校准数值。

import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, settleMonth } from './model.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();

const brandKey = '好食光简餐';
const areaName = '大学城';

function runOne(storeName: string) {
  const area = buildArea(areas.get(areaName)!);
  const { player, info } = placePlayer(area, brands.get(brandKey)!, stores.get(storeName)!);
  const res = settleMonth(area);
  return { info, p: res.get(player.name)!, res };
}

const bar = '='.repeat(72);
console.log(bar);
console.log('好食光简餐 · 大学城三铺面对比（月1，无事件无决策）');
console.log(bar);

for (const sk of ['大学城·入口旺铺', '大学城·食堂2楼', '大学城·后街小铺']) {
  const { info, p } = runOne(sk);
  console.log(`\n【${sk}】开店投资=${info.openInvest.toFixed(1)}万 开局现金=${info.startCash.toFixed(1)}万 适配基础分=${info.fit}`);
  console.log(`  A=${p.A.toFixed(1)} 区=${p.zone} 区内份额=${(p.share * 100).toFixed(1)}% 客流=${p.flow.toFixed(0)}`);
  console.log(`  潜在=${p.potential!.toFixed(0)} 产能上限=${p.capacity!.toFixed(0)} 实际付费=${p.actual!.toFixed(0)}(${(p.util! * 100).toFixed(0)}%)`);
  console.log(`  营业额=${p.revenue!.toFixed(2)}万 毛利=${p.gross!.toFixed(2)}万 固定=${p.fixed!.toFixed(2)}万 月利润=${p.profit! >= 0 ? '+' : ''}${p.profit!.toFixed(2)}万`);
}

console.log('\n' + bar);
console.log('整个大学城·食堂内部区 每店当月客流（玩家开在食堂2楼时）');
console.log(bar);
const { res } = runOne('大学城·食堂2楼');
const canteen = [...res.entries()].filter(([, r]) => r.zone === '食堂内部');
canteen.sort((a, b) => b[1].flow - a[1].flow);
for (const [n, r] of canteen) {
  const tag = r.isPlayer ? ' ←你' : '';
  console.log(`  ${n.padEnd(16)} A=${r.A.toFixed(1).padStart(6)} 份额=${(r.share * 100).toFixed(1).padStart(5)}% 客流=${r.flow.toFixed(0).padStart(6)}${tag}`);
}
