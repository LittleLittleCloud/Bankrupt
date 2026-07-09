// 出牌系统 · 决策卡 / 机会卡 / 竞争卡
// 这三类卡带命令式逻辑（掷骰副作用、按定位/品类动态放缩、标记门控、一次性现金），
// 用 TS 处理器实现，复用 events.ts 的 GameCtx / TimedEffect / RevertEffect 原语。

import { Shop } from './types.js';
import { GameCtx } from './events.js';
import { rollDie } from './rng.js';

const BIG = 999; // 「持续到局终」的临时乘数月数

/** 该店是否带某定位/品类标签（同时匹配定位标签与品类名）。 */
export function has(p: Shop, ...tags: string[]): boolean {
  for (const t of tags) {
    if (p.posTags?.has(t)) return true;
    if (p.brand?.category === t) return true;
    if (p.ptCategory === t) return true;
  }
  return false;
}

function pay(c: GameCtx, cost: number) {
  if (cost) { c.player.cash -= cost; if (c.pay) c.pay(cost); }
}
/** 临时乘数（每月重置的字段），months=BIG 表示持续到局终。 */
function tm(c: GameCtx, tag: string, months: number, fn: (p: Shop) => void) {
  c.timed.push({ tag, monthsLeft: months, apply: fn });
}
/** 定时回退：立即改持久字段，months 月后回退。 */
function rv(c: GameCtx, tag: string, months: number, apply: (p: Shop) => void, revert: (p: Shop) => void) {
  apply(c.player);
  if (c.reverts) c.reverts.push({ tag, monthsLeft: months, revert });
}
function usedOps(c: GameCtx) {
  c.player.opsCardsUsed = (c.player.opsCardsUsed ?? 0) + 1;
  // 打出运营卡 → 解除「价格战」薄利封印
  if (c.player.flags?.has('价格战')) {
    c.player.flags.delete('价格战');
    c.player.marginDelta += 0.05;
    c.log('　（价格战封印解除：毛利率 +5pp 复原）');
  }
}

export type Deck = '决策' | '机会' | '竞争';

export interface ActionCard {
  id: string;
  name: string;
  deck: Deck;
  group?: '产品' | '营销' | '运营'; // 决策卡分组
  cost?: number;                    // 展示用一次性花费（万）
  text: string;                     // 卡面简述
  apply: (c: GameCtx) => void;      // 决策/竞争=直接生效；机会=「抓住」生效
}

// ─── 决策卡（15）────────────────────────────────────────────
export const DECISION_CARDS: ActionCard[] = [
  { id: 'boom', name: '增加爆品', deck: '决策', group: '产品', cost: 1,
    text: '当月客流×1.15、口碑+1；副作用毛利率−3pp(1月)。花费1万',
    apply: (c) => { pay(c, 1); c.player.wordVal += 1; tm(c, '爆品', 1, p => { p.flowMult *= 1.15; }); tm(c, '爆品试错', 1, p => { p.marginDeltaTemp -= 0.03; });
      c.log('增加爆品：客流×1.15、口碑+1（毛利率−3pp/1月）'); } },
  { id: 'menu', name: '精简菜单', deck: '决策', group: '产品',
    text: '毛利率+5pp、人效+1(持续)；副作用客单价×0.95(持续)',
    apply: (c) => { c.player.marginDelta += 0.05; c.player.effLevel = (c.player.effLevel ?? 0) + 1; c.player.priceMult *= 0.95;
      c.log('精简菜单：毛利率+5pp、人效+1（客单价×0.95）'); } },
  { id: 'combo', name: '推出套餐', deck: '决策', group: '产品',
    text: '客单价×1.15(持续)；副作用毛利率−3pp(持续)',
    apply: (c) => { c.player.priceMult *= 1.15; c.player.marginDelta -= 0.03;
      c.log('推出套餐：客单价×1.15（毛利率−3pp）'); } },
  { id: 'ingredient', name: '食材升级', deck: '决策', group: '产品',
    text: '口碑+1(精品+2)、免疫下一次食安风波；副作用毛利率−5pp(3月)',
    apply: (c) => { const g = has(c.player, '精品') ? 2 : 1; c.player.wordVal += g; c.player.flags?.add('食安免疫');
      rv(c, '食材升级', 3, p => { p.marginDelta -= 0.05; }, p => { p.marginDelta += 0.05; });
      c.log(`食材升级：口碑+${g}、可免疫下一次食安风波（毛利率−5pp/3月）`); } },
  { id: 'delivery', name: '开发外卖线', deck: '决策', group: '产品', cost: 1,
    text: '客流×1.2(持续)；副作用毛利率−5pp(持续)、人效−1。花费1万',
    apply: (c) => { pay(c, 1); tm(c, '外卖线', BIG, p => { p.flowMult *= 1.2; }); c.player.marginDelta -= 0.05; c.player.effLevel = (c.player.effLevel ?? 0) - 1; c.player.flags?.add('外卖线');
      c.log('开发外卖线：客流×1.2(持续)（毛利率−5pp、人效−1）'); } },

  { id: 'xhs', name: '小红书推广', deck: '决策', group: '营销', cost: 1.5,
    text: '品牌+1、当月客流×1.2；品牌≥6或网红→翻倍，品牌≤3→仅×1.05。花费1.5万',
    apply: (c) => { pay(c, 1.5); const strong = c.player.brandVal >= 6 || has(c.player, '网红'); const weak = c.player.brandVal <= 3;
      const bd = strong ? 2 : 1; const fm = weak ? 1.05 : (strong ? 1.4 : 1.2); c.player.brandVal += bd; tm(c, '小红书', 1, p => { p.flowMult *= fm; });
      c.log(`小红书推广：品牌+${bd}、当月客流×${fm}${strong ? '（翻倍）' : weak ? '（品牌过低打折）' : ''}`); } },
  { id: 'private', name: '私域运营', deck: '决策', group: '营销', cost: 0.5,
    text: '转化率×1.1(持续)、口碑+1；社区经营→翻倍。花费0.5万',
    apply: (c) => { pay(c, 0.5); const dbl = has(c.player, '社区经营'); const cm = dbl ? 1.2 : 1.1; tm(c, '私域', BIG, p => { p.convMult *= cm; }); c.player.wordVal += 1;
      c.log(`私域运营：转化率×${cm}(持续)、口碑+1${dbl ? '（社区翻倍）' : ''}`); } },
  { id: 'promo', name: '开业促销', deck: '决策', group: '营销', cost: 2,
    text: '当月客流×1.3；副作用品牌−1、当月毛利率−5pp。花费2万',
    apply: (c) => { pay(c, 2); tm(c, '促销', 1, p => { p.flowMult *= 1.3; }); c.player.brandVal -= 1; tm(c, '促销让利', 1, p => { p.marginDeltaTemp -= 0.05; });
      c.log('开业促销：当月客流×1.3（品牌−1、毛利率−5pp/当月）'); } },
  { id: 'cobrand', name: '异业合作', deck: '决策', group: '营销', cost: 0.5,
    text: '当月客流×1.15、品牌+1。花费0.5万',
    apply: (c) => { pay(c, 0.5); tm(c, '异业', 1, p => { p.flowMult *= 1.15; }); c.player.brandVal += 1;
      c.log('异业合作：当月客流×1.15、品牌+1'); } },
  { id: 'blitz', name: '外卖冲量', deck: '决策', group: '营销', cost: 2,
    text: '当月客流×1.25；副作用当月毛利率−5pp。花费2万',
    apply: (c) => { pay(c, 2); const fm = c.player.flags?.has('外卖线') ? 1.4 : 1.25; tm(c, '外卖冲量', 1, p => { p.flowMult *= fm; }); tm(c, '冲量补贴', 1, p => { p.marginDeltaTemp -= 0.05; });
      c.log(`外卖冲量：当月客流×${fm}${fm > 1.25 ? '（外卖线叠加）' : ''}（毛利率−5pp/当月）`); } },

  { id: 'supply', name: '优化供应链', deck: '决策', group: '运营', cost: 1.5,
    text: '毛利率+5pp(持续)；副作用花1.5万、当月口碑−1转化率×0.95；加盟仅+2pp无副作用。计运营卡',
    apply: (c) => { if (has(c.player, '加盟')) { c.player.marginDelta += 0.02; c.log('优化供应链：加盟受总部限制，毛利率+2pp（无副作用）'); }
      else { pay(c, 1.5); c.player.marginDelta += 0.05; c.player.wordVal -= 1; tm(c, '换供磨合', 1, p => { p.convMult *= 0.95; }); c.log('优化供应链：毛利率+5pp（花1.5万、当月口碑−1转化率×0.95）'); }
      usedOps(c); } },
  { id: 'train', name: '员工培训', deck: '决策', group: '运营', cost: 0.5,
    text: '人效+1、口碑+1、当月转化率×1.05。花费0.5万。计运营卡',
    apply: (c) => { pay(c, 0.5); c.player.effLevel = (c.player.effLevel ?? 0) + 1; c.player.wordVal += 1; tm(c, '培训', 1, p => { p.convMult *= 1.05; }); usedOps(c);
      c.log('员工培训：人效+1、口碑+1、当月转化率×1.05'); } },
  { id: 'sop', name: '标准化流程', deck: '决策', group: '运营',
    text: '人效+1；副作用当月转化率×0.98。计运营卡',
    apply: (c) => { c.player.effLevel = (c.player.effLevel ?? 0) + 1; tm(c, 'SOP', 1, p => { p.convMult *= 0.98; }); usedOps(c);
      c.log('标准化流程：人效+1（当月转化率×0.98）'); } },
  { id: 'digital', name: '数字化管理', deck: '决策', group: '运营', cost: 1.5,
    text: '人效+2、基础运营−1万(持续)。花费1.5万。计运营卡',
    apply: (c) => { pay(c, 1.5); c.player.effLevel = (c.player.effLevel ?? 0) + 2; c.player.extraFixed -= 1; usedOps(c);
      c.log('数字化管理：人效+2、固定成本−1万/月'); } },
  { id: 'audit', name: '成本审计', deck: '决策', group: '运营', cost: 0.5,
    text: '基础运营−1.5万(持续)；副作用当月口碑−1。花费0.5万。计运营卡',
    apply: (c) => { pay(c, 0.5); c.player.extraFixed -= 1.5; c.player.wordVal -= 1; usedOps(c);
      c.log('成本审计：固定成本−1.5万/月（当月口碑−1）'); } },
];

// ─── 机会卡（8）· apply = 「抓住」────────────────────────────
export const OPPORTUNITY_CARDS: ActionCard[] = [
  { id: 'mall-invite', name: '商场招商', deck: '机会', cost: 15,
    text: '抓住：付15万，新址前6月免租（可作逃生口）',
    apply: (c) => { pay(c, 15); const waive = c.player.store!.rent; rv(c, '免租', 6, p => { p.extraFixed -= waive; }, p => { p.extraFixed += waive; });
      c.log(`商场招商：付15万，未来6月月租约免（−${waive.toFixed(1)}万/月）`); } },
  { id: 'franchisee', name: '有人想加盟你', deck: '机会',
    text: '抓住：现金+8万；掷2骰≤5则加盟店砸招牌品牌−2',
    apply: (c) => { c.player.cash += 8; const r = rollDie(c.rng) + rollDie(c.rng); if (r <= 5) { c.player.brandVal -= 2; c.log(`有人加盟：现金+8万；掷${r}≤5，加盟店砸招牌品牌−2`); } else c.log(`有人加盟：现金+8万；掷${r}，加盟顺利`); } },
  { id: 'ip-cobrand', name: '品牌联名', deck: '机会', cost: 3,
    text: '抓住：花3万，客流×1.4(2月)；网红翻倍；口碑≤4可能翻车品牌−1',
    apply: (c) => { pay(c, 3); const fm = has(c.player, '网红') ? 1.8 : 1.4; tm(c, '联名', 2, p => { p.flowMult *= fm; });
      if (c.player.wordVal <= 4 && rollDie(c.rng) <= 2) { c.player.brandVal -= 1; c.log(`品牌联名：客流×${fm}(2月)；口碑偏低翻车，品牌−1`); } else c.log(`品牌联名：客流×${fm}(2月)`); } },
  { id: 'funding', name: '融资机会', deck: '机会',
    text: '抓住：现金+20万；此后每月上交利润10%，扩张受限',
    apply: (c) => { c.player.cash += 20; c.player.investorShare = 0.1; c.player.flags?.add('融资'); c.log('融资机会：现金+20万；此后每月上交利润10%'); } },
  { id: 'group-order', name: '团购大单', deck: '机会',
    text: '抓住：现金+5万；本月正常客流×0.7',
    apply: (c) => { c.player.cash += 5; tm(c, '团购占产能', 1, p => { p.flowMult *= 0.7; }); c.log('团购大单：现金+5万（本月客流×0.7）'); } },
  { id: 'star-chef', name: '名厨加盟', deck: '机会',
    text: '抓住：每月人工+2万、客单价×1.15、口碑+2；精品/正餐额外品牌+1',
    apply: (c) => { c.player.extraFixed += 2; c.player.priceMult *= 1.15; c.player.wordVal += 2; let bd = 0; if (has(c.player, '精品', '正餐')) { bd = 1; c.player.brandVal += 1; } c.log(`名厨加盟：人工+2万/月、客单价×1.15、口碑+2${bd ? '、品牌+1' : ''}`); } },
  { id: 'supplier-lock', name: '供应商长约', deck: '机会', cost: 5,
    text: '抓住：预付5万，毛利率+8pp(6月)；期间遇食材涨价免疫',
    apply: (c) => { pay(c, 5); rv(c, '供应长约', 6, p => { p.marginDelta += 0.08; }, p => { p.marginDelta -= 0.08; }); c.player.flags?.add('食材免疫'); c.log('供应商长约：毛利率+8pp(6月)、期间食材涨价免疫'); } },
  { id: 'mcn', name: '网红孵化计划', deck: '机会', cost: 4,
    text: '抓住：花4万，品牌+3；2月内不打营销卡则品牌−2',
    apply: (c) => { pay(c, 4); c.player.brandVal += 3; c.player.flags?.add('MCN待兑现'); c.log('网红孵化：品牌+3（2月内不打营销卡则品牌−2）'); } },
];

// ─── 竞争卡（6）· 触发即生效 ────────────────────────────────
export const COMPETITION_CARDS: ActionCard[] = [
  { id: 'copycat', name: '山寨模仿者', deck: '竞争',
    text: '竞争者(A130)进场，每月×0.85衰减',
    apply: (c) => { c.spawnCompetitor(130, '山寨模仿者'); c.log('山寨模仿者：竞争者(A=130)进场，重算份额'); } },
  { id: 'giant', name: '巨头降维打击', deck: '竞争',
    text: '竞争者(A200)进场；客单价×0.9(3月)；性价比免疫客单',
    apply: (c) => { c.spawnCompetitor(200, '连锁巨头'); if (!has(c.player, '性价比')) tm(c, '巨头压价', 3, p => { p.priceMultTemp *= 0.9; }); c.log(`巨头降维：竞争者(A=200)进场${has(c.player, '性价比') ? '（性价比免疫客单）' : '，客单价×0.9(3月)'}`); } },
  { id: 'newstar', name: '网红新贵抢风头', deck: '竞争',
    text: '竞争者(A230)进场；网红定位额外品牌−2',
    apply: (c) => { c.spawnCompetitor(230, '网红新贵'); if (has(c.player, '网红')) { c.player.brandVal -= 2; c.log('网红新贵：竞争者(A=230)进场，网红定位品牌−2'); } else c.log('网红新贵：竞争者(A=230)进场'); } },
  { id: 'pricewar', name: '价格战', deck: '竞争',
    text: '毛利率−5pp直到打出运营卡；性价比加倍',
    apply: (c) => { const d = has(c.player, '性价比') ? 0.10 : 0.05; c.player.marginDelta -= d; if (!has(c.player, '性价比')) c.player.flags?.add('价格战'); c.log(`价格战：毛利率−${(d * 100).toFixed(0)}pp（打出运营卡可解除）`); } },
  { id: 'poach', name: '挖角店长', deck: '竞争',
    text: '人效−2；打员工培训/标准化流程可恢复',
    apply: (c) => { c.player.effLevel = (c.player.effLevel ?? 0) - 2; c.log('挖角店长：人效−2'); } },
  { id: 'neighbor', name: '隔壁升级装修', deck: '竞争',
    text: '本区背景档口吸引力+20（份额永久下滑）',
    apply: (c) => { let n = 0; for (const s of c.area.shops) { if (!s.isPlayer && s.zone === c.player.zone && s.fixedA !== null) { s.fixedA += 20; n++; } } c.log(`隔壁升级装修：本区 ${n} 家背景档口吸引力+20`); } },
];

export const ALL_ACTION_CARDS = [...DECISION_CARDS, ...OPPORTUNITY_CARDS, ...COMPETITION_CARDS];
export const byId = (id: string) => ALL_ACTION_CARDS.find((c) => c.id === id);

/** 从牌堆随机抽一张（等权）。 */
export function drawFrom(cards: ActionCard[], rng: () => number): ActionCard {
  return cards[Math.floor(rng() * cards.length)];
}
