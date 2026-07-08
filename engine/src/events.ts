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

export interface GameCtx {
  area: TradeArea;
  player: Shop;
  rng: () => number;
  timed: TimedEffect[];
  month: number;
  log: (msg: string) => void;
  spawnCompetitor: (A: number, name: string) => void;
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

export function drawEvent(rng: () => number): MarketEvent {
  let x = rng() * TOTAL_WEIGHT;
  for (const e of MARKET_EVENTS) {
    if (x < e.weight) return e;
    x -= e.weight;
  }
  return MARKET_EVENTS[MARKET_EVENTS.length - 1];
}
