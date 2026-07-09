// 整局游戏循环：结构性规则（自然衰减/房租调整）+ 市场事件 + 竞争者演化 + 生死线。

import { Shop, ShopResult } from './types.js';
import { TradeArea, settleMonth } from './model.js';
import { GameCtx, TimedEffect, MarketEvent, drawEvent, MARKET_EVENTS } from './events.js';

export interface MonthRecord {
  month: number;
  event: string;
  logs: string[];
  result: ShopResult;
  cash: number;
  negativeStreak: number;
  competitors: number;
}

export interface GameConfig {
  months: number;
  declineEvery: number;   // 每 N 月 D×0.9
  declineFactor: number;
  rentEvery: number;      // 每 N 月 月租×1.15
  rentFactor: number;
  bankruptStreak: number; // 连续 N 月现金为负 → 倒闭
  playCard?: (ctx: GameCtx, month: number) => void; // 玩家每月决策（无操作则不传）
  events?: MarketEvent[]; // 市场事件牌堆（默认内置；可传入 YAML 编译版）
}

export const DEFAULT_CONFIG: GameConfig = {
  months: 36, declineEvery: 4, declineFactor: 0.9,
  rentEvery: 12, rentFactor: 1.15, bankruptStreak: 3,
};

export interface GameResult {
  records: MonthRecord[];
  bankruptMonth: number | null;
  survived: boolean;
}

export function runGame(
  area: TradeArea, player: Shop, rng: () => number, cfg: GameConfig = DEFAULT_CONFIG,
): GameResult {
  const timed: TimedEffect[] = [];
  const records: MonthRecord[] = [];
  let negativeStreak = 0;
  let bankruptMonth: number | null = null;
  const baseD = area.def.D;

  for (let m = 1; m <= cfg.months; m++) {
    const logs: string[] = [];
    const log = (msg: string) => logs.push(msg);

    // 1) 结构性规则
    if (m > 1 && (m - 1) % cfg.declineEvery === 0) {
      area.def.D *= cfg.declineFactor;
      log(`自然客流衰减：商圈需求 D → ${area.def.D.toFixed(0)}（每 ${cfg.declineEvery} 月 ×${cfg.declineFactor}）`);
    }
    if (m > 1 && (m - 1) % cfg.rentEvery === 0) {
      player.store!.rent *= cfg.rentFactor;
      log(`房租周期调整：月租 → ${player.store!.rent.toFixed(2)} 万（每 ${cfg.rentEvery} 月 ×${cfg.rentFactor}）`);
    }

    const ctx: GameCtx = {
      area, player, rng, timed, month: m, log,
      spawnCompetitor: (A, name) => {
        area.shops.push({
          name: `${name}#${m}`, zone: player.zone, isPlayer: false,
          fixedA: A, decay: 0.85, exitBelow: 80,
          brand: null, store: null, brandVal: 5, wordVal: 5, cash: 0, loan: 0,
          fitBase: 0, extraFixed: 0,
          mktMult: 1, flowMult: 1, convMult: 1, priceMult: 1, marginDelta: 0,
          priceMultTemp: 1, marginDeltaTemp: 0, spend: 0, alive: true,
        });
      },
    };

    // 2) 抽市场事件并结算效果
    const ev: MarketEvent = drawEvent(rng, cfg.events ?? MARKET_EVENTS);
    ev.apply(ctx);

    // 3) 玩家决策（无操作则跳过）
    if (cfg.playCard) cfg.playCard(ctx, m);

    // 4) 施加所有活跃的持续效果到本月临时字段
    for (const t of timed) t.apply(player);

    // 5) 结算
    const res = settleMonth(area);
    const pr = res.get(player.name)!;

    // 6) 持续效果倒计时；生死线
    for (const t of timed) t.monthsLeft -= 1;
    for (let i = timed.length - 1; i >= 0; i--) if (timed[i].monthsLeft <= 0) timed.splice(i, 1);

    negativeStreak = player.cash < 0 ? negativeStreak + 1 : 0;
    const competitors = area.shops.filter((s) => s.alive && !s.isPlayer && s.fixedA !== null && s.decay !== 1.0).length;

    records.push({ month: m, event: ev.name, logs, result: pr, cash: player.cash, negativeStreak, competitors });

    if (negativeStreak >= cfg.bankruptStreak) {
      bankruptMonth = m;
      break;
    }
  }

  area.def.D = baseD; // 复原（便于复用商圈定义）
  return { records, bankruptMonth, survived: bankruptMonth === null };
}
