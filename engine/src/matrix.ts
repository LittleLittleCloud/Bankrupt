// 校准矩阵：对每个商圈，列出 (铺面 × 品牌) 的月1利润 / 适配 / 能否开店。
// 用法：npx tsx src/matrix.ts [商圈名]   （省略则全部）
import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, settleMonth, recommendLoan } from './model.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();
const only = process.argv[2];

const fitName: Record<number, string> = { 100: '良', 60: '勉', 30: '错', 5: '死' };

function month1(areaName: string, storeName: string, brandKey: string) {
  const area = buildArea(areas.get(areaName)!);
  const b = brands.get(brandKey)!, st = stores.get(storeName)!;
  const loan = recommendLoan(b, st);
  const { player, info } = placePlayer(area, b, st, loan);
  const p = settleMonth(area).get(player.name)!;
  return { profit: p.profit ?? NaN, share: p.share, util: p.util ?? 0, fit: info.fit, canOpen: info.canOpen, loan };
}

const brandKeys = [...brands.keys()];
for (const [areaName, def] of areas) {
  if (only && areaName !== only) continue;
  const areaStores = [...stores.values()].filter((s) => s.area === areaName).map((s) => s.name);
  console.log(`\n══ ${areaName}  (D=${def.D}) ══`);
  for (const storeName of areaStores) {
    const short = storeName.split('·')[1] ?? storeName;
    const rent = stores.get(storeName)!.rent;
    const rows = brandKeys.map((bk) => ({ bk, ...month1(areaName, storeName, bk) }))
      .sort((a, b) => b.profit - a.profit);
    const best = rows[0];
    const wins = rows.filter((r) => r.profit >= 0 && r.canOpen).length;
    console.log(`\n  ▸ ${short} (租${rent}万)  可盈利品牌 ${wins}/${brandKeys.length}`);
    for (const r of rows.slice(0, 4)) {
      const tag = !r.canOpen ? '✗开不起' : (r.loan > 0 ? `贷${r.loan}` : '');
      console.log(`      ${fitName[r.fit]} ${r.bk.padEnd(7)} ${r.profit >= 0 ? '+' : ''}${r.profit.toFixed(2)}万  份${(r.share * 100).toFixed(0)}% 产能${(r.util * 100).toFixed(0)}% ${tag}`);
    }
  }
}
