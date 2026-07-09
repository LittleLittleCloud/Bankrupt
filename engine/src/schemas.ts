// Zod schemas for YAML card validation
import { z } from 'zod';

// ─── 品牌卡 ───────────────────────────────────────────────
export const BrandYamlSchema = z.object({
  类型: z.literal('品牌'),
  名称: z.string(),
  简称: z.string().optional(),
  品类: z.string().optional(),
  经营: z.object({
    客单价: z.number().positive(),
    客容量: z.number().int().positive(),
    翻台率: z.number().positive(),
  }),
  开店: z.object({
    装修设备: z.number().nonnegative().default(0),
    加盟费: z.number().nonnegative().default(0),
  }).default({ 装修设备: 0, 加盟费: 0 }),
  月度固定: z.object({
    人工: z.number().nonnegative().default(0),
    水电: z.number().nonnegative().default(0),
  }).default({ 人工: 0, 水电: 0 }),
  结算: z.object({
    转化率: z.number().min(0).max(1),
    毛利率: z.number().min(0).max(1),
    定位: z.array(z.string()).optional(),
    定位系数: z.number().positive(),
    初始品牌: z.number().nonnegative().default(5),
    初始口碑: z.number().nonnegative().default(5),
  }),
  适配: z.object({
    良配: z.array(z.string()).default([]),
    错配: z.array(z.string()).default([]),
    死配: z.array(z.string()).default([]),
  }).default({ 良配: [], 错配: [], 死配: [] }),
  卡面: z.string().optional(),
  经营提示: z.string().optional(),
});

export type BrandYaml = z.infer<typeof BrandYamlSchema>;

// ─── 铺面卡 ───────────────────────────────────────────────
export const StorefrontYamlSchema = z.object({
  类型: z.literal('铺面'),
  名称: z.string(),
  标签: z.array(z.string()).default([]),
  商圈: z.string(),
  子市场: z.string(),
  月租: z.number().positive(),
  位置系数: z.number().positive(),
  投资修正: z.number().default(0),
  卡面: z.string().optional(),
});

export type StorefrontYaml = z.infer<typeof StorefrontYamlSchema>;

// ─── 商圈卡 ───────────────────────────────────────────────
const BackgroundShopYamlSchema = z.object({
  名称: z.string(),
  吸引力: z.number().positive(),
  数量: z.number().int().positive().optional(),
});

const ZoneYamlSchema = z.object({
  名称: z.string(),
  截留权重: z.number().min(0).max(1),
  背景店: z.array(BackgroundShopYamlSchema).default([]),
});

export const TradeAreaYamlSchema = z.object({
  类型: z.literal('商圈'),
  名称: z.string(),
  需求D: z.number().positive(),
  消费力: z.string(),
  客群标签: z.array(z.string()),
  子市场: z.array(ZoneYamlSchema).min(1),
  卡面: z.string().optional(),
});

export type TradeAreaYaml = z.infer<typeof TradeAreaYamlSchema>;

// ─── 市场事件卡 ───────────────────────────────────────────
// 声明式效果 DSL：每条效果作用于一个目标，可按玩家品类分支/加成。
const EventEffectYamlSchema = z.object({
  目标: z.enum([
    '月租', '固定成本', '品牌', '口碑',        // 永久状态（加）
    '毛利率',                                   // 临时（加，pp）
    '客单价', '客流', '转化率', '吸引力',        // 临时（乘）
    '生成竞争者',
  ]),
  值: z.number().optional(),                     // 基础值
  持续: z.number().int().positive().optional(),  // 临时效果生效月数（默认 1）
  品类值: z.record(z.string(), z.number()).optional(), // 按品类取值（覆盖「值」）
  默认: z.number().optional(),                   // 品类值未命中时的取值
  品类加成: z.object({ 品类: z.array(z.string()), 值: z.number() }).optional(), // 命中品类则叠加
  掷骰: z.object({                               // 生成竞争者用
    阈值: z.number(), 低吸引力: z.number(), 高吸引力: z.number(),
    低名: z.string().optional(), 高名: z.string().optional(),
  }).optional(),
});

export const MarketEventYamlSchema = z.object({
  类型: z.literal('市场事件'),
  名称: z.string(),
  权重: z.number().positive(),
  卡面: z.string().optional(),
  效果: z.array(EventEffectYamlSchema).default([]),
});

export type MarketEventYaml = z.infer<typeof MarketEventYamlSchema>;
