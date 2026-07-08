// 自动校准：为每个商圈搜索需求 D，使其「旗舰铺面」的最佳（可开店）品牌月1利润 ≈ 目标。
// 商圈内的分区结构自然产生好/差铺面的落差；D 设定整体水平。
import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, settleMonth, recommendLoan } from './model.js';
import { TradeAreaDef } from './types.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();
const brandKeys = [...brands.keys()];

// 每个商圈的旗舰铺面（最佳位置）与目标月1利润（万）
const FLAGSHIP: Record<string, { store: string; target: number }> = {
  '大学城': { store: '大学城·入口旺铺', target: 10 },
  '写字楼商圈': { store: '写字楼·大堂商铺', target: 8 },
  '成熟社区': { store: '社区·沿街正铺', target: 7 },
  '购物中心': { store: '商场·主力店旁黄金铺', target: 9 },
  '临街商业带': { store: '临街·路口转角旺铺', target: 7 },
  '高端商圈': { store: '高端·高街临街旗舰位', target: 10 },
};

function flagshipBest(def: TradeAreaDef, D: number, storeName: string): number {
  const clone: TradeAreaDef = { ...def, D };
  let best = -Infinity;
  for (const bk of brandKeys) {
    const area = buildArea(clone);
    const b = brands.get(bk)!, st = stores.get(storeName)!;
    const { player, info } = placePlayer(area, b, st, recommendLoan(b, st));
    if (!info.canOpen) continue;
    const p = settleMonth(area).get(player.name)!;
    if ((p.profit ?? -Infinity) > best) best = p.profit!;
  }
  return best;
}

for (const [areaName, def] of areas) {
  const fs = FLAGSHIP[areaName];
  if (!fs) continue;
  // 二分搜索 D
  let lo = def.D * 0.4, hi = def.D * 5;
  const atHi = flagshipBest(def, hi, fs.store);
  let recommended = hi, note = '';
  if (atHi < fs.target) {
    recommended = hi; note = `（产能饱和，最高仅 +${atHi.toFixed(1)}万，需降租/换旗舰品牌）`;
  } else {
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (flagshipBest(def, mid, fs.store) < fs.target) lo = mid; else hi = mid;
      recommended = hi;
    }
  }
  const cur = flagshipBest(def, def.D, fs.store);
  console.log(`${areaName}: 当前 D=${def.D} 旗舰最佳 +${cur.toFixed(1)}万 → 建议 D≈${Math.round(recommended / 1000) * 1000}（目标 +${fs.target}万）${note}`);
}
