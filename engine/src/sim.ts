// 模拟：大学城·食堂2楼·潮牌小吃铺，无任何玩家操作，跑 36 个月（或直到倒闭）。
// 目标校准：这种劣势小店在被动经营下多数应约半年内倒闭。

import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer } from './model.js';
import { runGame, DEFAULT_CONFIG } from './game.js';
import { loadMarketEventDeck } from './events.js';
import { mulberry32 } from './rng.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();
const cfg = { ...DEFAULT_CONFIG, events: loadMarketEventDeck() };

const brand = brands.get('潮牌小吃铺')!;
const store = stores.get('大学城·食堂2楼')!;

// 单局明细（固定种子，便于复现）
function detail(seed: number) {
  const area = buildArea(areas.get('大学城')!);
  const { player, info } = placePlayer(area, brand, store);
  console.log('='.repeat(78));
  console.log('大学城·食堂2楼·潮牌小吃铺 — 无操作 36 月模拟（明细，seed=' + seed + '）');
  console.log('='.repeat(78));
  console.log(`适配基础分=${info.fit} 开店投资=${info.openInvest.toFixed(1)}万 ` +
    `自有可投=${info.selfFunded.toFixed(1)}万 → 开局运营现金=${info.startCash.toFixed(1)}万` +
    (info.capped ? '（受3月运营现金上限约束，多余闲钱不进游戏）' : ''));
  const g = runGame(area, player, mulberry32(seed), cfg);
  for (const r of g.records) {
    const p = r.result;
    console.log(`月${String(r.month).padStart(2)} [${r.event}] ` +
      `份额=${(p.share * 100).toFixed(1)}% 客流=${p.flow!.toFixed(0)} ` +
      `营业额=${p.revenue!.toFixed(1)}万 利润=${p.profit! >= 0 ? '+' : ''}${p.profit!.toFixed(2)}万 ` +
      `现金=${r.cash.toFixed(1)}万 对手=${r.competitors}`);
    for (const l of r.logs) console.log(`        · ${l}`);
  }
  console.log(g.bankruptMonth
    ? `\n>>> 第 ${g.bankruptMonth} 月倒闭（连续 ${DEFAULT_CONFIG.bankruptStreak} 月现金为负）`
    : `\n>>> 存活满 ${DEFAULT_CONFIG.months} 月，期末现金 ${g.records.at(-1)!.cash.toFixed(1)} 万`);
}

// 蒙特卡洛：跑多局统计倒闭月份分布
function montecarlo(n: number) {
  const dead: number[] = [];
  let survived = 0;
  for (let i = 0; i < n; i++) {
    const area = buildArea(areas.get('大学城')!);
    const { player } = placePlayer(area, brand, store);
    const g = runGame(area, player, mulberry32(1000 + i), cfg);
    if (g.bankruptMonth) dead.push(g.bankruptMonth);
    else survived++;
  }
  dead.sort((a, b) => a - b);
  const med = dead.length ? dead[Math.floor(dead.length / 2)] : NaN;
  const within6 = dead.filter((m) => m <= 6).length;
  const within12 = dead.filter((m) => m <= 12).length;
  console.log('\n' + '='.repeat(78));
  console.log(`蒙特卡洛 ${n} 局（无操作）倒闭统计`);
  console.log('='.repeat(78));
  console.log(`倒闭中位月份=${med}  ≤6月倒闭=${within6}/${n}(${(within6 / n * 100).toFixed(0)}%)  ` +
    `≤12月倒闭=${within12}/${n}(${(within12 / n * 100).toFixed(0)}%)  存活满36月=${survived}/${n}`);
  // 分布
  const hist = new Map<number, number>();
  for (const d of dead) hist.set(d, (hist.get(d) ?? 0) + 1);
  const line = [...hist.entries()].sort((a, b) => a[0] - b[0])
    .map(([mo, c]) => `${mo}月:${c}`).join('  ');
  console.log('倒闭月份分布: ' + line);
}

detail(42);
montecarlo(200);
