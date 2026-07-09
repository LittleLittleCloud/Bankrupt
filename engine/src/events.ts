// 市场事件卡 · 效果执行器
// 每张事件卡是一个 apply(ctx) 函数，可：注入本月/多月临时修正、永久改状态、生成竞争者。
// 迁移到 YAML 前，事件先以 TS 实现，供整局模拟使用。

import { Shop } from './types.js';
import { TradeArea } from './model.js';
import { rollDie } from './rng.js';

/** 持续若干月的效果：每月重新施加到玩家的临时字段上。 */
export interface TimedEffect {
  tag: string;
  monthsLeft: number;
  apply: (p: Shop) => void;
}

/** 定时回退：立即改动持久字段，到期后回退（用于 N 月后失效的永久型修正）。 */
export interface RevertEffect {
  tag: string;
  monthsLeft: number;
  revert: (p: Shop) => void;
}

export interface GameCtx {
  area: TradeArea;
  player: Shop;
  rng: () => number;
  timed: TimedEffect[];
  month: number;
  log: (msg: string) => void;
  spawnCompetitor: (A: number, name: string) => void;
  reverts?: RevertEffect[];              // 定时回退队列（交互驱动注入）
  pay?: (cost: number) => void;          // 一次性现金支出（直接扣现金）
}

const cat = (p: Shop) => p.brand!.category;
const posSet = (p: Shop): Set<string> => {
  // 从品牌卡「定位」推断（这里用品类近似：网红/性价比/精品等在迁移后由参数提供）
  return new Set<string>();
};

export interface MarketEvent {
  name: string;
  weight: number;
  apply: (ctx: GameCtx) => void;
}

export const MARKET_EVENTS: MarketEvent[] = [
  {
    name: '房租上涨', weight: 8,
    apply: (c) => {
      c.player.store!.rent += 1.5;
      c.log(`房租上涨：月租 +1.5 万（持续）→ 现 ${c.player.store!.rent.toFixed(1)} 万`);
    },
  },
  {
    name: '食材涨价', weight: 8,
    apply: (c) => {
      const extra = ['火锅', '烧烤', '正餐'].includes(cat(c.player)) ? 0.03 : 0;
      const d = 0.05 + extra;
      c.timed.push({ tag: '食材涨价', monthsLeft: 2, apply: (p) => { p.marginDeltaTemp -= d; } });
      c.log(`食材涨价：毛利率 −${(d * 100).toFixed(0)}pp（持续 2 月）`);
    },
  },
  {
    name: '消费降级', weight: 7,
    apply: (c) => {
      c.timed.push({ tag: '消费降级', monthsLeft: 2, apply: (p) => {
        p.priceMultTemp *= 0.9;
        if (['快餐', '面食'].includes(cat(p.brand!.category ? p : p))) { /* noop */ }
      }});
      const favor = ['快餐', '面食'].includes(cat(c.player));
      const hurt = ['正餐'].includes(cat(c.player));
      if (favor) c.timed.push({ tag: '降级利好', monthsLeft: 2, apply: (p) => { p.convMult *= 1.1; } });
      if (hurt) c.timed.push({ tag: '降级利空', monthsLeft: 2, apply: (p) => { p.convMult *= 0.8; } });
      c.log(`消费降级：客单价 −10%（持续 2 月）${favor ? '，性价比/快餐转化 ×1.1' : hurt ? '，正餐转化 ×0.8' : ''}`);
    },
  },
  {
    name: '网红探店', weight: 6,
    apply: (c) => {
      const wanghong = cat(c.player) === '小吃' || cat(c.player) === '奶茶';
      c.player.brandVal += wanghong ? 2 : 1;
      const mult = wanghong ? 1.4 : 1.2;
      c.timed.push({ tag: '网红探店', monthsLeft: 1, apply: (p) => { p.flowMult *= mult; } });
      c.log(`网红探店[金]：品牌 +${wanghong ? 2 : 1}（→${c.player.brandVal}），当月客流 ×${mult}`);
    },
  },
  {
    name: '新竞争者', weight: 9,
    apply: (c) => {
      const r = rollDie(c.rng);
      const A = r >= 4 ? 200 : 130;
      c.spawnCompetitor(A, `新竞争者(${r >= 4 ? '豪华' : '普通'})`);
      c.log(`新竞争者：掷骰 ${r} → ${r >= 4 ? '豪华(A=200)' : '普通(A=130)'} 进场同区，份额分母增大`);
    },
  },
  {
    name: '平台活动·外卖补贴', weight: 6,
    apply: (c) => {
      c.timed.push({ tag: '外卖补贴', monthsLeft: 1, apply: (p) => { p.flowMult *= 1.05; } });
      c.log('平台补贴：当月客流 ×1.05（未开外卖线，错失红利）');
    },
  },
  {
    name: '入冬', weight: 5,
    apply: (c) => {
      let m = 1.0;
      if (['火锅', '烧烤'].includes(cat(c.player))) m = 1.3;
      else if (['奶茶'].includes(cat(c.player))) m = 0.8;
      if (m !== 1.0) c.timed.push({ tag: '入冬', monthsLeft: 1, apply: (p) => { p.flowMult *= m; } });
      c.log(`入冬：当月客流 ×${m}`);
    },
  },
  {
    name: '盛夏', weight: 5,
    apply: (c) => {
      let m = 1.0;
      if (['奶茶'].includes(cat(c.player))) m = 1.3;
      else if (['火锅'].includes(cat(c.player))) m = 0.75;
      if (m !== 1.0) c.timed.push({ tag: '盛夏', monthsLeft: 1, apply: (p) => { p.flowMult *= m; } });
      c.log(`盛夏：当月客流 ×${m}`);
    },
  },
  {
    name: '网络差评危机', weight: 6,
    apply: (c) => {
      c.player.wordVal -= 2;
      if (['正餐'].includes(cat(c.player)))
        c.timed.push({ tag: '差评', monthsLeft: 1, apply: (p) => { p.convMult *= 0.7; } });
      c.log(`网络差评危机：口碑 −2（→${c.player.wordVal}）`);
    },
  },
  {
    name: '探店博主翻车', weight: 4,
    apply: (c) => {
      c.player.wordVal -= 1;
      c.log(`探店博主翻车：口碑 −1（→${c.player.wordVal}）`);
    },
  },
  {
    name: '用工荒', weight: 4,
    apply: (c) => {
      c.player.extraFixed += 1.0;
      c.log(`用工荒：每月固定成本 +1.0 万（持续）`);
    },
  },
  {
    name: '环保整治', weight: 3,
    apply: (c) => {
      c.player.extraFixed += 0.5;
      c.timed.push({ tag: '环保整治', monthsLeft: 1, apply: (p) => { p.flowMult *= 0.9; } });
      c.log(`环保整治：当月客流 ×0.9，固定成本 +0.5 万（持续）`);
    },
  },
  {
    name: '突发停业', weight: 2,
    apply: (c) => {
      c.timed.push({ tag: '突发停业', monthsLeft: 1, apply: (p) => { p.flowMult *= 0.4; } });
      c.log('突发停业（灾难）：当月客流 ×0.4');
    },
  },
  {
    name: '平稳无事', weight: 10,
    apply: (c) => { c.log('本月市场平稳，无突发事件'); },
  },
];

const TOTAL_WEIGHT = MARKET_EVENTS.reduce((s, e) => s + e.weight, 0);

export function drawEvent(rng: () => number, deck: MarketEvent[] = MARKET_EVENTS): MarketEvent {
  const total = deck === MARKET_EVENTS ? TOTAL_WEIGHT : deck.reduce((s, e) => s + e.weight, 0);
  let x = rng() * total;
  for (const e of deck) {
    if (x < e.weight) return e;
    x -= e.weight;
  }
  return deck[deck.length - 1];
}

// ─── YAML 事件解释器 ──────────────────────────────────────
// 把声明式 EventDef（见 schemas.MarketEventYamlSchema）编译成 MarketEvent。
import type { MarketEventYaml } from './schemas.js';
import { loadEventDefs } from './loader.js';

type EffectDef = MarketEventYaml['效果'][number];

/** 按玩家品类解析一条效果的数值：品类值 > 值，再叠加品类加成。 */
function resolveVal(e: EffectDef, cat: string): number {
  let v = e.值 ?? 0;
  if (e.品类值) v = e.品类值[cat] ?? e.默认 ?? 1;
  if (e.品类加成 && e.品类加成.品类.includes(cat)) v += e.品类加成.值;
  return v;
}

function pushTimed(c: GameCtx, tag: string, months: number, fn: (p: Shop) => void) {
  c.timed.push({ tag, monthsLeft: months, apply: fn });
}

/** 编译单张事件定义为可执行 MarketEvent。 */
export function compileEvent(def: MarketEventYaml): MarketEvent {
  return {
    name: def.名称,
    weight: def.权重,
    apply: (c) => {
      const cat = c.player.brand!.category;
      const notes: string[] = [];
      for (const e of def.效果) {
        const dur = e.持续 ?? 1;
        switch (e.目标) {
          case '月租': { const v = resolveVal(e, cat); c.player.store!.rent += v; notes.push(`月租${v >= 0 ? '+' : ''}${v}万(持续)`); break; }
          case '固定成本': { const v = resolveVal(e, cat); c.player.extraFixed += v; notes.push(`固定成本${v >= 0 ? '+' : ''}${v}万(持续)`); break; }
          case '品牌': { const v = resolveVal(e, cat); c.player.brandVal += v; notes.push(`品牌${v >= 0 ? '+' : ''}${v}(→${c.player.brandVal})`); break; }
          case '口碑': { const v = resolveVal(e, cat); c.player.wordVal += v; notes.push(`口碑${v >= 0 ? '+' : ''}${v}(→${c.player.wordVal})`); break; }
          case '毛利率': { const v = resolveVal(e, cat); pushTimed(c, def.名称, dur, (p) => { p.marginDeltaTemp += v; }); notes.push(`毛利率${(v * 100).toFixed(0)}pp(${dur}月)`); break; }
          case '客单价': { const v = resolveVal(e, cat); if (v !== 1) { pushTimed(c, def.名称, dur, (p) => { p.priceMultTemp *= v; }); notes.push(`客单价×${v}(${dur}月)`); } break; }
          case '客流': { const v = resolveVal(e, cat); if (v !== 1) { pushTimed(c, def.名称, dur, (p) => { p.flowMult *= v; }); notes.push(`客流×${v}(${dur}月)`); } break; }
          case '转化率': { const v = resolveVal(e, cat); if (v !== 1) { pushTimed(c, def.名称, dur, (p) => { p.convMult *= v; }); notes.push(`转化率×${v}(${dur}月)`); } break; }
          case '吸引力': { const v = resolveVal(e, cat); if (v !== 1) { pushTimed(c, def.名称, dur, (p) => { p.mktMult *= v; }); notes.push(`吸引力×${v}(${dur}月)`); } break; }
          case '生成竞争者': {
            const d = e.掷骰!;
            const r = rollDie(c.rng);
            const hi = r >= d.阈值;
            c.spawnCompetitor(hi ? d.高吸引力 : d.低吸引力, hi ? (d.高名 ?? '豪华对手') : (d.低名 ?? '普通对手'));
            notes.push(`掷骰${r}→${hi ? `${d.高名 ?? '豪华'}(A=${d.高吸引力})` : `${d.低名 ?? '普通'}(A=${d.低吸引力})`}进场`);
            break;
          }
        }
      }
      c.log(notes.length ? `${def.名称}：${notes.join('，')}` : `${def.名称}：本月无实质影响`);
    },
  };
}

/** 从 cards/市场事件 加载并编译整副事件牌（若目录为空则回退到内置 MARKET_EVENTS）。 */
export function loadMarketEventDeck(): MarketEvent[] {
  const defs = loadEventDefs();
  if (defs.length === 0) return MARKET_EVENTS;
  return defs.map(compileEvent);
}
