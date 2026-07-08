// 《不是我的店》模拟引擎 · 类型定义
// 内部模型使用英文字段；loader 负责把中文 YAML 映射到这些类型。

/** 品牌卡参数。转化率/毛利率为「已含定位后的最终值」。 */
export interface Brand {
  key: string;          // 简称（唯一键）
  name: string;         // 全名（含品类/定位）
  category: string;     // 品类
  price: number;        // 客单价（元）
  seats: number;        // 客容量（座/工位）
  turnover: number;     // 翻台率（次/日）
  conv: number;         // 转化率 0-1
  margin: number;       // 毛利率 0-1
  posCoef: number;      // 定位系数
  fitGood: Set<string>;
  fitBad: Set<string>;
  fitDead: Set<string>;
  fitout: number;       // 装修+设备（万）
  franchise: number;    // 加盟费（万）
  labor: number;        // 人工（万/月）
  utility: number;      // 水电杂费（万/月）
  brand0: number;       // 初始品牌值
  word0: number;        // 初始口碑值
}

/** 月产能上限 = 客容量 × 翻台率 × 30 */
export function capacity(b: Brand): number {
  return b.seats * b.turnover * 30;
}

/** 铺面卡参数。位置系数 = 区内可见度。 */
export interface Storefront {
  name: string;
  area: string;         // 所属商圈
  zone: string;         // 所属子市场（区）
  rent: number;         // 月租（万）
  posFactor: number;    // 位置系数（区内曝光）
  invest: number;       // 投资修正（万，一次性）
}

/** 子市场（区）：截留商圈需求的一块。 */
export interface Zone {
  name: string;
  captureWeight: number;
}

/** 商圈静态定义（含子市场与背景店）。 */
export interface TradeAreaDef {
  name: string;
  D: number;
  tags: Set<string>;
  spendPower: string;
  zones: Map<string, Zone>;
  background: BackgroundShop[];
}

export interface BackgroundShop {
  name: string;
  zone: string;
  fixedA: number;
}

/** 商圈内一家店（玩家/背景/对手），持有可变 state。 */
export interface Shop {
  name: string;
  zone: string;
  isPlayer: boolean;

  // 背景/对手：直接固定吸引力
  fixedA: number | null;
  decay: number;        // 每月吸引力衰减（对手新鲜感）
  exitBelow: number;    // 衰减到该值以下退场

  // 玩家店
  brand: Brand | null;
  store: Storefront | null;
  brandVal: number;
  wordVal: number;
  cash: number;
  loan: number;         // 贷款余额（万）
  fitBase: number;      // 适配基础分（开局判定后固定）
  extraFixed: number;   // 额外每月固定成本（万，持续，如用工荒/环保整治）

  // 本月临时修正（结算后清空）
  mktMult: number;      // 营销加成（作用于 A）
  flowMult: number;     // 客流乘数
  convMult: number;     // 转化率乘数
  priceMult: number;    // 客单价乘数（持续可累乘，不清空）
  marginDelta: number;  // 毛利率加减（pp，持续，不清空）
  priceMultTemp: number;   // 客单价临时乘数（每月清空）
  marginDeltaTemp: number; // 毛利率临时加减（每月清空）
  spend: number;        // 当月花费（万）
  alive: boolean;
}

/** 月供 = 贷款额 × 3%（含本息，约 36 期）。 */
export function monthlyPayment(s: Shop): number {
  return s.loan > 0 ? Math.round(s.loan * 0.03 * 10000) / 10000 : 0;
}

export interface ShopResult {
  A: number;
  zone: string;
  share: number;
  flow: number;
  isPlayer: boolean;
  potential?: number;
  capacity?: number;
  actual?: number;
  util?: number;
  revenue?: number;
  gross?: number;
  fixed?: number;
  payment?: number;
  spend?: number;
  profit?: number;
  cash?: number;
}
