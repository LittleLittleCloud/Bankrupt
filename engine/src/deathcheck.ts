// 死亡校准：对各商圈的「劣势铺面 + 良配便宜品牌」跑被动蒙特卡洛，验证多数约半年内倒闭。
import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, recommendLoan } from './model.js';
import { runGame, DEFAULT_CONFIG } from './game.js';
import { loadMarketEventDeck } from './events.js';
import { mulberry32 } from './rng.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();
const deck = loadMarketEventDeck();
const cfg = { ...DEFAULT_CONFIG, events: deck };
console.log(`（市场事件牌堆：${deck.length} 张，来自 YAML）`);

// [商圈, 劣势铺面, 便宜品牌] —— 应半年左右倒闭
const CASES: [string, string, string][] = [
  ['大学城', '大学城·食堂2楼', '潮牌小吃铺'],
  ['大学城', '大学城·后街小铺', '潮牌小吃铺'],
  ['写字楼商圈', '写字楼·地下美食街', '好食光简餐'],
  ['写字楼商圈', '写字楼·街对面沿街铺', '好食光简餐'],
  ['成熟社区', '社区·里巷角落', '街角小馆'],
  ['购物中心', '商场·高层餐饮区', '潮牌小吃铺'],
  ['临街商业带', '临街·支路中段铺', '潮牌小吃铺'],
  ['高端商圈', '高端·艺术街区独栋', '轻食纪'],
];

function montecarlo(areaName: string, storeName: string, brandKey: string, n = 200) {
  const brand = brands.get(brandKey)!;
  const store = stores.get(storeName)!;
  const loan = recommendLoan(brand, store);
  const dead: number[] = [];
  let survived = 0;
  for (let i = 0; i < n; i++) {
    const area = buildArea(areas.get(areaName)!);
    const { player } = placePlayer(area, brand, store, loan);
    const g = runGame(area, player, mulberry32(1000 + i), cfg);
    if (g.bankruptMonth) dead.push(g.bankruptMonth); else survived++;
  }
  dead.sort((a, b) => a - b);
  const med = dead.length ? dead[Math.floor(dead.length / 2)] : NaN;
  const w6 = dead.filter((m) => m <= 6).length;
  const w12 = dead.filter((m) => m <= 12).length;
  const short = storeName.split('·')[1] ?? storeName;
  console.log(`${areaName}/${short}/${brandKey}${loan ? `(贷${loan})` : ''}: ` +
    `中位=${med}月  ≤6月=${(w6 / n * 100).toFixed(0)}%  ≤12月=${(w12 / n * 100).toFixed(0)}%  存活36月=${survived}`);
}

console.log('被动经营（无操作）倒闭校准 —— 目标：劣势小店多数约半年内倒闭\n');
for (const [a, s, b] of CASES) montecarlo(a, s, b);
