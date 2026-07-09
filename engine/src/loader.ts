// 《不是我的店》模拟引擎 · YAML 卡牌加载器
// 直接从 cards/ 目录读取「一卡一文件」的 YAML，映射到内部类型。

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { ZodSchema } from 'zod';
import {
  Brand, Storefront, Zone, TradeAreaDef, BackgroundShop,
} from './types.js';
import {
  BrandYamlSchema, StorefrontYamlSchema, TradeAreaYamlSchema, MarketEventYamlSchema, MarketEventYaml,
} from './schemas.js';

// cards/ 目录（相对本文件：engine/src → ../../cards）
const CARDS_DIR = fileURLToPath(new URL('../../cards', import.meta.url));

function readYamlDir<T>(sub: string, schema?: ZodSchema<T>): T[] {
  const dir = join(CARDS_DIR, sub);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .map((f) => {
      const filePath = join(dir, f);
      const raw = yaml.load(readFileSync(filePath, 'utf8'));
      if (schema) {
        const result = schema.safeParse(raw);
        if (!result.success) {
          throw new Error(
            `Card validation failed: ${filePath}\n${result.error.issues.map(
              (i) => `  - ${i.path.join('.')}: ${i.message}`
            ).join('\n')}`
          );
        }
        return result.data;
      }
      return raw as T;
    });
}

const toSet = (a: any): Set<string> => new Set<string>(Array.isArray(a) ? a : []);

export function loadBrands(): Map<string, Brand> {
  const out = new Map<string, Brand>();
  for (const c of readYamlDir('品牌', BrandYamlSchema)) {
    const jy = c['经营'] ?? {};
    const ks = c['开店'] ?? {};
    const yf = c['月度固定'] ?? {};
    const js = c['结算'] ?? {};
    const fit = c['适配'] ?? {};
    const key: string = c['简称'] ?? c['名称'];
    out.set(key, {
      key,
      name: c['名称'],
      category: c['品类'] ?? '',
      price: jy['客单价'],
      seats: jy['客容量'],
      turnover: jy['翻台率'],
      conv: js['转化率'],
      margin: js['毛利率'],
      posCoef: js['定位系数'],
      posTags: toSet(js['定位']),
      fitGood: toSet(fit['良配']),
      fitBad: toSet(fit['错配']),
      fitDead: toSet(fit['死配']),
      fitout: ks['装修设备'] ?? 0,
      franchise: ks['加盟费'] ?? 0,
      labor: yf['人工'] ?? 0,
      utility: yf['水电'] ?? 0,
      brand0: js['初始品牌'] ?? 5,
      word0: js['初始口碑'] ?? 5,
    });
  }
  return out;
}

export function loadStorefronts(): Map<string, Storefront> {
  const out = new Map<string, Storefront>();
  for (const c of readYamlDir('铺面', StorefrontYamlSchema)) {
    out.set(c['名称'], {
      name: c['名称'],
      area: c['商圈'],
      zone: c['子市场'],
      rent: c['月租'],
      posFactor: c['位置系数'],
      invest: c['投资修正'] ?? 0,
    });
  }
  return out;
}

export function loadAreas(): Map<string, TradeAreaDef> {
  const out = new Map<string, TradeAreaDef>();
  for (const c of readYamlDir('商圈', TradeAreaYamlSchema)) {
    const zones = new Map<string, Zone>();
    const background: BackgroundShop[] = [];
    for (const z of c['子市场'] ?? []) {
      const zoneName: string = z['名称'];
      zones.set(zoneName, { name: zoneName, captureWeight: z['截留权重'] });
      for (const bg of z['背景店'] ?? []) {
        const count: number = bg['数量'] ?? 1;
        if (count === 1) {
          background.push({ name: bg['名称'], zone: zoneName, fixedA: bg['吸引力'] });
        } else {
          for (let i = 0; i < count; i++) {
            background.push({ name: `${bg['名称']}${i + 1}`, zone: zoneName, fixedA: bg['吸引力'] });
          }
        }
      }
    }
    out.set(c['名称'], {
      name: c['名称'],
      D: c['需求D'],
      tags: toSet(c['客群标签']),
      spendPower: c['消费力'] ?? '',
      zones,
      background,
    });
  }
  return out;
}

/** 加载市场事件卡定义（按名称排序，保证抽卡确定性）。 */
export function loadEventDefs(): MarketEventYaml[] {
  return readYamlDir('市场事件', MarketEventYamlSchema)
    .sort((a, b) => a['名称'].localeCompare(b['名称'], 'zh'));
}
