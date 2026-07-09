// 《不是我的店》· 交互式出牌 CLI
// 单人经营：选址→选品→开店→逐月市场事件+决策/机会+竞争+扩张→36月评级。
// 输入可脚本化：传 --script="1;2;跳过;..."（分号/换行分隔）即可无人值守回放，便于自测。
//   --script=<序列>   操作脚本（可选）；--seed=<数字> 固定随机种子（可选）。
//   例：npm run play -- --seed=888 --script='5;1;15;2;n'

import * as readline from 'node:readline';
import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, recommendLoan, TradeArea } from './model.js';
import { settleMonth } from './model.js';
import { Brand, Storefront, Shop, capacity, monthlyPayment } from './types.js';
import { loadMarketEventDeck, drawEvent, MarketEvent, GameCtx, TimedEffect, RevertEffect } from './events.js';
import { DISASTER_EVENTS } from './disasters.js';
import { DECISION_CARDS, OPPORTUNITY_CARDS, COMPETITION_CARDS, ActionCard, drawFrom } from './cards.js';
import { mulberry32 } from './rng.js';

// ─── 输入抽象（交互 / 脚本）──────────────────────────────
// 可选命令行参数：--script=<序列> 与 --seed=<数字>。
function argVal(...names: string[]): string | undefined {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (const name of names) {
      if (a === name) return argv[i + 1]; // --script value
      if (a.startsWith(name + '=')) return a.slice(name.length + 1); // --script=value
    }
  }
  return undefined;
}

const scriptRaw = argVal('--script', '-s') ?? '';
const seedArg = argVal('--seed');
const scriptQueue = scriptRaw ? scriptRaw.split(/[;\n]/).map((s) => s.trim()).filter((s) => s.length) : null;
const rl = scriptQueue ? null : readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(prompt: string): Promise<string> {
  if (scriptQueue) {
    const a = scriptQueue.shift() ?? '';
    console.log(`${prompt} ${a}   «脚本»`);
    return Promise.resolve(a);
  }
  return new Promise((res) => rl!.question(prompt + ' ', (a) => res(a.trim())));
}

/** 选一项：options 为 [显示文本]，返回 0 基索引；空/超范围回退 def。 */
async function choose(title: string, options: string[], def = 0): Promise<number> {
  console.log('\n' + title);
  options.forEach((o, i) => console.log(`  ${i + 1}) ${o}`));
  const a = await ask(`请输入编号(默认${def + 1})：`);
  const n = parseInt(a, 10);
  if (!isNaN(n) && n >= 1 && n <= options.length) return n - 1;
  return def;
}
async function yes(prompt: string, def = false): Promise<boolean> {
  const a = (await ask(`${prompt} [${def ? 'Y/n' : 'y/N'}]`)).toLowerCase();
  if (!a) return def;
  return a === 'y' || a === 'yes' || a === '是' || a === '1';
}

// ─── 数据 ────────────────────────────────────────────────
const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();
const marketDeck: MarketEvent[] = [...loadMarketEventDeck(), ...DISASTER_EVENTS];
const rng = mulberry32(Number(seedArg ?? Date.now() % 100000));

const MONTHS = 36;
const line = (n = 72) => '─'.repeat(n);

// 一家玩家店（主店/分店）连同其商圈实例与定时队列
interface PShop {
  label: string;
  area: TradeArea;
  shop: Shop;
  timed: TimedEffect[];
  reverts: RevertEffect[];
}

function fmt(n: number, s = 1) { return (n >= 0 ? '+' : '') + n.toFixed(s); }

function makeCtx(ps: PShop, month: number): GameCtx {
  return {
    area: ps.area, player: ps.shop, rng, timed: ps.timed, month,
    log: (m) => console.log('   · ' + m),
    reverts: ps.reverts,
    pay: () => {},
    spawnCompetitor: (A, name) => {
      ps.area.shops.push({
        name: `${name}#${month}`, zone: ps.shop.zone, isPlayer: false,
        fixedA: A, decay: 0.85, exitBelow: 80,
        brand: null, store: null, brandVal: 5, wordVal: 5, cash: 0, loan: 0,
        fitBase: 0, extraFixed: 0,
        mktMult: 1, flowMult: 1, convMult: 1, priceMult: 1, marginDelta: 0,
        priceMultTemp: 1, marginDeltaTemp: 0, spend: 0, alive: true,
      });
    },
  };
}

function statusLine(ps: PShop) {
  const s = ps.shop;
  return `品牌${s.brandVal} 口碑${s.wordVal} 人效${s.effLevel ?? 0} 新鲜度${((s.freshness ?? 1) * 100).toFixed(0)}% 现金${s.cash.toFixed(1)}万 ` +
    `贷款${s.loan.toFixed(0)}万${s.investorShare ? ' 投资人分成10%' : ''}` +
    (s.opsCardsUsed ? ` 运营卡×${s.opsCardsUsed}` : '');
}

// ─── 建店 ────────────────────────────────────────────────
async function setup(): Promise<PShop | null> {
  console.log(line());
  console.log('《不是我的店》· 开店');
  console.log(line());

  const areaNames = [...areas.keys()];
  const ai = await choose('第一步 · 选择商圈：', areaNames.map((n) => {
    const d = areas.get(n)!; return `${n}（需求D≈${d.D.toFixed(0)}，${d.spendPower}）`;
  }));
  const areaName = areaNames[ai];
  const areaDef = areas.get(areaName)!;

  const inArea = [...stores.values()].filter((s) => s.area === areaName);
  if (inArea.length === 0) { console.log('该商圈暂无铺面数据。'); return null; }
  const si = await choose(`第二步 · 选择铺面（${areaName}）：`, inArea.map((s) =>
    `${s.name}｜${s.zone}｜月租${s.rent}万｜位置系数${s.posFactor}｜投资修正${s.invest}万`));
  const store = inArea[si];

  const brandList = [...brands.values()];
  const bi = await choose('第三步 · 选品（品牌/定位已含选址判断）：', brandList.map((b) =>
    `${b.name}｜客单¥${b.price} 客容${b.seats} 翻台${b.turnover}/日(月产能≈${capacity(b).toFixed(0)}) ` +
    `｜装修${b.fitout}万 加盟${b.franchise}万 人工${b.labor}万/月`));
  const brand = brandList[bi];

  // 开店成本与融资
  const openInvest = brand.fitout + brand.franchise + store.invest + store.rent;
  console.log(`\n${line()}\n开店成本核算：装修设备${brand.fitout} + 加盟${brand.franchise} + 铺面投资${store.invest} + 首月租金${store.rent} = ${openInvest.toFixed(1)}万`);
  console.log(`自有资金 50万。`);
  const rec = recommendLoan(brand, store);
  let loan = 0;
  if (openInvest > 50 || rec > 0) {
    const want = await choose(`资金缺口需融资。建议贷款 ${rec} 万（月供 ${(rec * 0.03).toFixed(2)}万，额度上限300万）：`,
      [`按建议贷款 ${rec} 万`, '不贷款（自有资金开店）', '自定义金额']);
    if (want === 0) loan = rec;
    else if (want === 2) { const a = await ask('输入贷款金额(万)：'); loan = Math.max(0, Math.min(300, parseInt(a, 10) || 0)); }
  }

  const area = buildArea(areaDef);
  const { player, info } = placePlayer(area, brand, store, loan);
  const fitLabel = info.fit === 100 ? '良配' : info.fit === 60 ? '勉强' : info.fit === 30 ? '错配' : '死配';
  console.log(`\n选址判定：【${fitLabel}】（适配基础分 ${info.fit}）`);
  if (!info.canOpen) {
    console.log(`✗ 资金不足，缺口 ${info.shortfall.toFixed(1)}万，开不起这家店。请降低配置或增加贷款。`);
    return null;
  }
  console.log(`✓ 开店成功。开局运营现金 ${info.startCash.toFixed(1)}万` +
    (info.capped ? '（受「最多3个月运营现金」上限约束，多余闲钱不入局）' : '') +
    `，贷款 ${loan}万（月供 ${monthlyPayment(player).toFixed(2)}万）。`);
  return { label: '主店', area, shop: player, timed: [], reverts: [] };
}

// ─── 决策 / 机会 / 扩张 / 还款 ──────────────────────────
async function decisionPhase(main: PShop, month: number) {
  const hand = [
    drawFrom(DECISION_CARDS.filter((c) => c.group === '产品'), rng),
    drawFrom(DECISION_CARDS.filter((c) => c.group === '营销'), rng),
    drawFrom(DECISION_CARDS.filter((c) => c.group === '运营'), rng),
  ];
  const pick = await choose('【决策阶段】本月手牌（选1打出，或跳过）：',
    [...hand.map((c) => `[${c.group}] ${c.name} — ${c.text}`), '跳过（不出牌）'], hand.length);
  if (pick < hand.length) {
    const card = hand[pick];
    card.apply(makeCtx(main, month));
    // 产品/营销卡 = 保持新鲜（刷新新鲜度）；运营卡不刷新（对内提效）
    if (card.group === '产品' || card.group === '营销') {
      main.shop.freshness = Math.min(1.0, (main.shop.freshness ?? 1) + 0.3);
      console.log(`   · （产品/营销刷新新鲜度 → ${(main.shop.freshness * 100).toFixed(0)}%）`);
    }
  }
}

async function opportunityPhase(main: PShop, month: number) {
  const card = drawFrom(OPPORTUNITY_CARDS, rng);
  console.log(`\n【机会卡·金】${card.name}：${card.text}`);
  if (await yes('是否【抓住】这个机会？')) card.apply(makeCtx(main, month));
  else console.log('   · 放弃机会，无事发生。');
}

async function repayPhase(main: PShop) {
  const s = main.shop;
  if (s.loan <= 0 || s.cash < 10) return;
  if (await yes(`当前贷款 ${s.loan.toFixed(0)}万（月供${monthlyPayment(s).toFixed(2)}万）。是否提前还款以降低月供？`)) {
    const a = await ask(`可用现金 ${s.cash.toFixed(1)}万，输入还款额(万)：`);
    const amt = Math.max(0, Math.min(s.loan, s.cash, parseInt(a, 10) || 0));
    s.loan -= amt; s.cash -= amt;
    console.log(`   · 提前还款 ${amt}万 → 贷款余额 ${s.loan.toFixed(0)}万，月供降至 ${monthlyPayment(s).toFixed(2)}万`);
  }
}

async function expansionPhase(pshops: PShop[], month: number) {
  const main = pshops[0];
  if (main.shop.cash < 20) return; // 现金不足不提示
  if (!(await yes(`\n【扩张机会（第${month}月）】现金 ${main.shop.cash.toFixed(1)}万，是否开分店？`))) return;

  const areaNames = [...areas.keys()];
  const ai = await choose('分店选址：', areaNames.map((n) => `${n}（D≈${areas.get(n)!.D.toFixed(0)}）`));
  const areaDef = areas.get(areaNames[ai])!;
  const inArea = [...stores.values()].filter((s) => s.area === areaNames[ai]);
  const si = await choose('分店铺面：', inArea.map((s) => `${s.name}｜月租${s.rent}万｜投资${s.invest}万`));
  const store = inArea[si];
  const brandList = [...brands.values()];
  const bi = await choose('分店选品：', brandList.map((b) => `${b.name}｜装修${b.fitout}万 加盟${b.franchise}万`));
  const brand = brandList[bi];

  const openInvest = brand.fitout + brand.franchise + store.invest + store.rent;
  if (main.shop.cash < openInvest) { console.log(`   · 现金不足以支付分店开店投资 ${openInvest.toFixed(1)}万，放弃扩张。`); return; }
  main.shop.cash -= openInvest;

  const area = buildArea(areaDef);
  // 分店自筹，不再另计50万自有；开局运营现金另由主账户已扣的 openInvest 覆盖
  const { player } = placePlayer(area, brand, store, 0, openInvest, 3);
  player.cash = 0; // 分店独立现金账户从0起（投资已由主账户支付）

  // 管理系数：按主店已用运营卡数（标准化程度）决定分店效率
  const used = main.shop.opsCardsUsed ?? 0;
  const mgmt = used >= 4 ? 0.85 : used === 3 ? 0.75 : used === 2 ? 0.65 : used === 1 ? 0.55 : 0.5;
  const branch: PShop = { label: `分店#${pshops.length}`, area, shop: player, timed: [], reverts: [] };
  // 用一条持续到局终的临时乘数施加管理系数（分店注意力被摊薄）
  branch.timed.push({ tag: '管理系数', monthsLeft: 9999, apply: (p) => { p.flowMult *= mgmt; } });
  pshops.push(branch);
  console.log(`   · 分店开业（${areaNames[ai]}·${store.name}·${brand.name}），投资 ${openInvest.toFixed(1)}万；管理系数 ${mgmt}（已用运营卡×${used}）。`);
}

// ─── 结算一店 ────────────────────────────────────────────
function settleShop(ps: PShop) {
  for (const t of ps.timed) t.apply(ps.shop);
  const res = settleMonth(ps.area);
  const pr = res.get(ps.shop.name)!;
  // 投资人分成：正利润上交 10%
  if (ps.shop.investorShare && pr.profit && pr.profit > 0) {
    const cut = pr.profit * ps.shop.investorShare;
    ps.shop.cash -= cut;
    console.log(`   · [${ps.label}] 投资人分成 −${cut.toFixed(2)}万`);
  }
  // 定时回退倒计时
  for (const t of ps.timed) t.monthsLeft -= 1;
  for (let i = ps.timed.length - 1; i >= 0; i--) if (ps.timed[i].monthsLeft <= 0) ps.timed.splice(i, 1);
  for (const r of ps.reverts) r.monthsLeft -= 1;
  for (let i = ps.reverts.length - 1; i >= 0; i--) if (ps.reverts[i].monthsLeft <= 0) { ps.reverts[i].revert(ps.shop); ps.reverts.splice(i, 1); }
  return { pr, res };
}

/** 打印一家店所在子市场的竞争格局（吸引力 A 与份额）。 */
function printLandscape(ps: PShop, res: Map<string, { A: number; zone: string; share: number }>) {
  const rivals = [...res.entries()]
    .filter(([, r]) => r.zone === ps.shop.zone)
    .sort((a, b) => b[1].A - a[1].A);
  console.log(`     本区格局（${ps.shop.zone}，${rivals.length}家）：`);
  for (const [name, r] of rivals) {
    const you = name === ps.shop.name;
    console.log(`       ${you ? '▶' : ' '} ${name.padEnd(16)} A=${r.A.toFixed(0).padStart(4)}  份额${(r.share * 100).toFixed(1)}%`);
  }
}

// ─── 主循环 ──────────────────────────────────────────────
async function main() {
  const first = await setup();
  if (!first) { rl?.close(); return; }
  const pshops: PShop[] = [first];

  let negStreak = 0;
  let profitStreak = 0; // 连续≥10万月数（竞争触发）
  let over: string | null = null;
  const baseD = new Map<TradeArea, number>();

  for (let m = 1; m <= MONTHS; m++) {
    const main = pshops[0];
    console.log(`\n${line()}\n第 ${m} 月　${statusLine(main)}`);

    // 结构性规则（每店各自的商圈）
    for (const ps of pshops) {
      if (!baseD.has(ps.area)) baseD.set(ps.area, ps.area.def.D);
      if (m > 1 && (m - 1) % 4 === 0) ps.area.def.D *= 0.9;
      if (m > 1 && (m - 1) % 12 === 0) ps.shop.store!.rent *= 1.15;
    }

    // 市场事件（作用于主店语境；分店同享结构衰减）
    const ev = drawEvent(rng, marketDeck);
    console.log(`【市场事件】${ev.name}`);
    ev.apply(makeCtx(main, m));

    // 决策 / 机会 / 还款 / 扩张
    await decisionPhase(main, m);
    if (rng() < 0.22) await opportunityPhase(main, m);
    await repayPhase(main);
    if (m % 6 === 0) await expansionPhase(pshops, m);

    // MCN 待兑现：2月内未打营销卡则品牌−2（简化为下月检查营销卡标记）
    // 结算所有店
    let monthProfit = 0, totalCash = 0;
    for (const ps of pshops) {
      const { pr, res } = settleShop(ps);
      monthProfit += pr.profit ?? 0;
      totalCash += ps.shop.cash;
      console.log(`   [${ps.label}] 份额${(pr.share * 100).toFixed(1)}% 客流${pr.flow!.toFixed(0)} ` +
        `营业额${pr.revenue!.toFixed(1)}万 利润${fmt(pr.profit!, 2)}万 现金${ps.shop.cash.toFixed(1)}万`);
      const b = ps.shop.brand!;
      const laborMult = Math.max(0.6, 1 - 0.05 * (ps.shop.effLevel ?? 0));
      const labor = b.labor * laborMult;
      const other = ps.shop.extraFixed;
      console.log(`     └ 账：营业额${pr.revenue!.toFixed(1)} × 毛利率 → 毛利${pr.gross!.toFixed(1)}万；` +
        `固定${pr.fixed!.toFixed(1)}万(月租${ps.shop.store!.rent.toFixed(1)}+人工${labor.toFixed(1)}+水电${b.utility}+月供${pr.payment!.toFixed(1)}${other ? '+其他' + other.toFixed(1) : ''})` +
        `${pr.spend ? ' 花费' + pr.spend.toFixed(1) : ''} → 利润${fmt(pr.profit!, 2)}万`);
      printLandscape(ps, res);
    }
    console.log(`   ▸ 本月合计利润 ${fmt(monthProfit, 2)}万，总现金 ${totalCash.toFixed(1)}万`);

    // 灾难终局
    for (const ps of pshops) for (const f of ps.shop.flags ?? []) if (f.startsWith('OVER:')) over = f.slice(5);
    if (over) { console.log(`\n>>> 第 ${m} 月 · ${over} · 被迫关店，游戏结束。`); break; }

    // 竞争触发：连续2月合计利润≥10万
    profitStreak = monthProfit >= 10 ? profitStreak + 1 : 0;
    if (profitStreak >= 2) {
      const halve = [...(main.shop.posTags ?? [])].includes('社区经营');
      const card = drawFrom(COMPETITION_CARDS, rng);
      console.log(`【招致竞争】生意红火 → ${card.name}：${card.text}${halve ? '（社区经营·影响减半）' : ''}`);
      card.apply(makeCtx(main, m));
      profitStreak = 0;
    }

    // 生死线：总现金连续为负
    negStreak = totalCash < 0 ? negStreak + 1 : 0;
    if (negStreak >= 3) { over = '现金链断裂'; console.log(`\n>>> 第 ${m} 月 · 连续3月现金为负 · 倒闭，游戏结束。`); break; }
  }

  // 复原 D
  for (const [a, d] of baseD) a.def.D = d;

  // 结局评级
  const totalCash = pshops.reduce((s, p) => s + p.shop.cash, 0);
  const netLoan = pshops.reduce((s, p) => s + p.shop.loan, 0);
  const networth = totalCash - netLoan;
  console.log(`\n${line()}\n结局：${over ? `第一家（或某店）因「${over}」倒下` : `坚持满 ${MONTHS} 个月`}`);
  console.log(`总现金 ${totalCash.toFixed(1)}万，剩余贷款 ${netLoan.toFixed(0)}万，净资产 ${networth.toFixed(1)}万，门店数 ${pshops.length}。`);
  const rank = over ? 'F' : networth >= 200 ? 'S' : networth >= 120 ? 'A' : networth >= 60 ? 'B' : networth >= 20 ? 'C' : networth >= 0 ? 'D' : 'F';
  const desc: Record<string, string> = { S: '连锁枭雄', A: '小有所成', B: '稳健经营', C: '勉强糊口', D: '苦苦支撑', F: '黯然离场' };
  console.log(`评级：【${rank}】${desc[rank]}`);
  console.log(line());
  rl?.close();
}

main();
