// 灾难事件（3）：带掷骰 / 一次性现金 / 标记免疫 / 可致「游戏结束」。
// 结束信号：向 player.flags 写入以 'OVER:' 开头的标记，交互驱动检测后终局。

import { MarketEvent } from './events.js';
import { rollDie } from './rng.js';
import { has } from './cards.js';

export const DISASTER_EVENTS: MarketEvent[] = [
  {
    name: '食安风波', weight: 3,
    apply: (c) => {
      if (c.player.flags?.has('食安免疫')) {
        c.player.flags.delete('食安免疫');
        c.log('食安风波：你此前食材升级，免疫本次判定（有惊无险）');
        return;
      }
      const r = rollDie(c.rng);
      c.player.wordVal -= 2;
      c.player.cash -= 2; // 整改/罚款
      c.timed.push({ tag: '食安风波', monthsLeft: 1, apply: (p) => { p.flowMult *= 0.5; } });
      if (r <= 1) { c.player.flags?.add('OVER:食安风波'); c.log(`食安风波：掷${r}，被立案停业整顿 —— 关店！`); }
      else c.log(`食安风波：口碑−2、罚款2万、当月客流×0.5（掷${r}）`);
    },
  },
  {
    name: '拆迁传闻', weight: 2,
    apply: (c) => {
      const r = rollDie(c.rng) + rollDie(c.rng);
      c.player.brandVal -= 1;
      c.timed.push({ tag: '拆迁传闻', monthsLeft: 1, apply: (p) => { p.flowMult *= 0.7; } });
      if (r === 2) { c.player.flags?.add('OVER:拆迁'); c.log('拆迁传闻：掷2（蛇眼），突遭征收，铺面被收回 —— 关店！'); }
      else c.log(`拆迁传闻：人心浮动，品牌−1、当月客流×0.7（掷${r}）`);
    },
  },
  {
    name: '总部暴雷', weight: 2,
    apply: (c) => {
      if (!has(c.player, '加盟')) { c.log('总部暴雷：与你无关（非加盟品牌）'); return; }
      const r = rollDie(c.rng);
      c.player.brandVal -= 3;
      c.player.cash -= 3;
      if (r <= 2) { c.player.flags?.add('OVER:总部暴雷'); c.log(`总部暴雷：掷${r}，总部跑路、招牌被摘 —— 关店！`); }
      else c.log(`总部暴雷：品牌−3、损失3万（掷${r}）`);
    },
  },
];
