// 《不是我的店》模拟引擎 · 结算核心
// 嵌套子市场（商圈 → 区 → 店）多店竞争模型。
//
// 吸引力 A = 适配基础分 × 定位系数 × 品牌口碑系数 × 位置系数 × 营销加成
//   品牌口碑系数 = 1 + (品牌-5)*0.05 + (口碑-5)*0.05
// 区内瓜分：D_zone = D × 截留权重；份额_i = A_i / Σ_{区内} A_j；客流_i = D_zone × 份额_i
// 实际付费 = min(客流×转化率, 客容量×翻台率×30)；月利润 = 营业额×毛利率 − 固定 − 花费

import {
  Brand, Storefront, Zone, TradeAreaDef, BackgroundShop,
  Shop, ShopResult, capacity, monthlyPayment,
} from './types.js';

export interface TradeArea {
  def: TradeAreaDef;
  shops: Shop[];
}

/** 品牌口碑系数 */
function wordCoef(s: Shop): number {
  return 1 + (s.brandVal - 5) * 0.05 + (s.wordVal - 5) * 0.05;
}

/** 一家店当月吸引力 A（含新鲜度衰减层） */
export function attractiveness(s: Shop): number {
  const fresh = s.freshness ?? 1;
  if (s.fixedA !== null) return s.fixedA * fresh * s.mktMult;
  const b = s.brand!;
  const st = s.store!;
  return s.fitBase * b.posCoef * wordCoef(s) * st.posFactor * fresh * s.mktMult;
}

/** 适配基础分：死配 > 错配 > 良配 优先取最坏命中项。 */
export function fitScore(b: Brand, tags: Set<string>): number {
  const hit = (set: Set<string>) => [...set].some((t) => tags.has(t));
  if (hit(b.fitDead)) return 5;   // 死配
  if (hit(b.fitBad)) return 30;   // 错配
  if (hit(b.fitGood)) return 100; // 良配
  return 60;                      // 勉强
}

/** 结算一个月：对商圈每家活着的店算回合数据，返回 name -> ShopResult。 */
export function settleMonth(area: TradeArea): Map<string, ShopResult> {
  const results = new Map<string, ShopResult>();
  const alive = area.shops.filter((s) => s.alive);

  // 各店 A，按区聚合分母
  const aByShop = new Map<string, number>();
  const zoneSumA = new Map<string, number>();
  for (const s of alive) {
    const A = attractiveness(s);
    aByShop.set(s.name, A);
    zoneSumA.set(s.zone, (zoneSumA.get(s.zone) ?? 0) + A);
  }

  for (const s of alive) {
    const zone = area.def.zones.get(s.zone);
    if (!zone) throw new Error(`未知子市场: ${s.zone}（商圈 ${area.def.name}）`);
    const dZone = area.def.D * zone.captureWeight;
    const A = aByShop.get(s.name)!;
    const sumA = zoneSumA.get(s.zone)!;
    const share = sumA > 0 ? A / sumA : 0;
    const flow = dZone * share * s.flowMult;

    if (s.fixedA !== null) {
      results.set(s.name, { A, zone: s.zone, share, flow, isPlayer: s.isPlayer });
    } else {
      const b = s.brand!;
      const conv = b.conv * s.convMult;
      const potential = flow * conv;
      const cap = capacity(b);
      const actual = Math.min(potential, cap);
      const price = b.price * s.priceMult * s.priceMultTemp;
      const revenue = (actual * price) / 10000; // 万
      const margin = b.margin + s.marginDelta + s.marginDeltaTemp;
      const gross = revenue * margin;
      const payment = monthlyPayment(s);
      const laborMult = Math.max(0.6, 1 - 0.05 * (s.effLevel ?? 0));
      const fixed = s.store!.rent + b.labor * laborMult + b.utility + payment + s.extraFixed;
      const profit = gross - fixed - s.spend;
      s.cash += profit;
      results.set(s.name, {
        A, zone: s.zone, share, flow, isPlayer: s.isPlayer,
        potential, capacity: cap, actual, util: cap ? actual / cap : 0,
        revenue, gross, fixed, payment, spend: s.spend, profit, cash: s.cash,
      });
    }
  }

  // 月末演化：全市场新鲜度衰减（衰到地板即止）；背景店衰到 0.7 关店换新，对手耗尽离场；清空临时修正
  const FRESH_FLOOR = 0.6;
  const born: Shop[] = [];
  for (const s of alive) {
    s.freshness = Math.max(FRESH_FLOOR, (s.freshness ?? 1) * s.decay);
    if (s.fixedA !== null && s.decay !== 1.0) {
      const exitFresh = s.churn ? 0.7 : FRESH_FLOOR; // 背景店市场流转门槛高于地板；对手衰到地板离场
      if ((s.freshness ?? 1) <= exitFresh) {
        s.alive = false;
        if (s.churn && s.baseA != null) born.push(makeFreshBackground(s));
      }
    }
    s.mktMult = 1.0;
    s.flowMult = 1.0;
    s.convMult = 1.0;
    s.priceMultTemp = 1.0;
    s.marginDeltaTemp = 0.0;
    s.spend = 0.0;
  }
  for (const b of born) area.shops.push(b);

  return results;
}

/** 背景店关店后补位：同吸引力、满新鲜度的新店（市场流转）。 */
function makeFreshBackground(s: Shop): Shop {
  return {
    ...s, name: `${s.name.replace(/·新\d*$/, '')}·新`, alive: true,
    fixedA: s.baseA!, freshness: 1.0,
    mktMult: 1, flowMult: 1, convMult: 1, priceMultTemp: 1, marginDeltaTemp: 0, spend: 0,
  };
}

/** 用背景店构造一个新的商圈实例（含 state）。背景店也逐月变旧、到底线关店换新（市场流转）。 */
export function buildArea(def: TradeAreaDef): TradeArea {
  const shops: Shop[] = def.background.map((bg: BackgroundShop) => ({
    name: bg.name, zone: bg.zone, isPlayer: false,
    fixedA: bg.fixedA, decay: 0.92, exitBelow: Math.round(bg.fixedA * 0.7),
    freshness: 1.0, baseA: bg.fixedA, churn: true,
    brand: null, store: null, brandVal: 5, wordVal: 5, cash: 0, loan: 0, fitBase: 0, extraFixed: 0,
    mktMult: 1, flowMult: 1, convMult: 1, priceMult: 1, marginDelta: 0,
    priceMultTemp: 1, marginDeltaTemp: 0, spend: 0, alive: true,
  }));
  return { def, shops };
}

/** 建议贷款额：覆盖开店缺口 + 运营缓冲，受额度上限约束。对应规则卡·融资。 */
export function recommendLoan(
  brand: Brand, store: Storefront, ownCash = 50, buffer = 15, cap = 300,
): number {
  const openInvest = brand.fitout + brand.franchise + store.invest + store.rent;
  const gap = openInvest - ownCash;
  if (gap <= 0) return 0;
  return Math.min(cap, Math.ceil(gap + buffer));
}

export interface PlaceInfo {
  fit: number;
  openInvest: number;
  startCash: number;
  selfFunded: number;
  capped: boolean;
  canOpen: boolean;   // 自有+贷款是否够付一次性开店总投资
  shortfall: number;  // 资金缺口（万），>0 表示开不起
}

/**
 * 把玩家店放进商圈，计算开局现金。
 * 开局运营现金上限 = workingCapMonths × 首月固定成本：多余自有财富不进游戏，
 * 让「最多3个月现金流」的生死线真正生效（劣势小店不会因大额闲钱而饿不死）。
 */
export function placePlayer(
  area: TradeArea, brand: Brand, store: Storefront,
  loan = 0, ownCash = 50, workingCapMonths = 3,
): { player: Shop; info: PlaceInfo } {
  const fit = fitScore(brand, area.def.tags);
  const st: Storefront = { ...store }; // 每局独立副本：房租等逐月修正不跨局泄漏
  const openInvest = brand.fitout + brand.franchise + st.invest + st.rent;
  const payment = loan > 0 ? loan * 0.03 : 0;
  const firstFixed = st.rent + brand.labor + brand.utility + payment;
  const selfFunded = ownCash + loan - openInvest;
  const shortfall = Math.max(0, openInvest - (ownCash + loan));
  const canOpen = shortfall <= 1e-9;
  const cap = workingCapMonths * firstFixed;
  const startCash = Math.min(selfFunded, cap);
  const player: Shop = {
    name: `[玩家]${brand.name}`, zone: st.zone, isPlayer: true,
    fixedA: null, decay: 0.92, exitBelow: 0, freshness: 1.0, baseA: null, churn: false,
    brand, store: st, brandVal: brand.brand0, wordVal: brand.word0,
    cash: startCash, loan, fitBase: fit, extraFixed: 0,
    mktMult: 1, flowMult: 1, convMult: 1, priceMult: 1, marginDelta: 0,
    priceMultTemp: 1, marginDeltaTemp: 0, spend: 0, alive: true,
    posTags: new Set(brand.posTags), effLevel: 0, flags: new Set<string>(),
    investorShare: 0, opsCardsUsed: 0, ptCategory: brand.category,
  };
  area.shops.push(player);
  return { player, info: { fit, openInvest, startCash, selfFunded, capped: selfFunded > cap, canOpen, shortfall } };
}
