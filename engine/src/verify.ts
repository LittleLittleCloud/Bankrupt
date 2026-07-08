// 迁移校验：加载全部 YAML，检查数量，抽样若干 (商圈,铺面,品牌) 组合的月1结果与适配。
import { loadBrands, loadStorefronts, loadAreas } from './loader.js';
import { buildArea, placePlayer, settleMonth, fitScore } from './model.js';

const brands = loadBrands();
const stores = loadStorefronts();
const areas = loadAreas();

console.log(`加载：商圈 ${areas.size} / 铺面 ${stores.size} / 品牌 ${brands.size}`);
const fitName: Record<number, string> = { 100: '良配', 60: '勉强', 30: '错配', 5: '死配' };

function one(areaName: string, storeName: string, brandKey: string) {
  const area = buildArea(areas.get(areaName)!);
  const b = brands.get(brandKey)!;
  const st = stores.get(storeName)!;
  const { player, info } = placePlayer(area, b, st);
  const p = settleMonth(area).get(player.name)!;
  console.log(`  ${areaName}/${storeName.split('·')[1]}/${brandKey}: ` +
    `${fitName[info.fit]} A=${p.A!.toFixed(0)} 份额=${(p.share * 100).toFixed(1)}% ` +
    `付费=${p.actual!.toFixed(0)} 利润=${p.profit! >= 0 ? '+' : ''}${p.profit!.toFixed(2)}万 ` +
    `现金=${info.startCash.toFixed(1)}万`);
}

console.log('\n【抽样组合 · 月1】');
one('成熟社区', '社区·沿街正铺', '胖娃老灶火锅');
one('成熟社区', '社区·菜市场口', '老碗面');
one('写字楼商圈', '写字楼·大堂商铺', '好食光简餐');
one('购物中心', '商场·主力店旁黄金铺', '炙手可热');
one('购物中心', '商场·负一层美食广场', '好食光简餐');
one('高端商圈', '高端·艺术街区独栋', '素心斋');
one('高端商圈', '高端·高街临街旗舰位', '米其印象');
one('临街商业带', '临街·路口转角旺铺', '潮牌小吃铺');
console.log('\n【死配检查（应基本必亏）】');
one('大学城', '大学城·入口旺铺', '素心斋');   // 学生价敏 vs 精品素食 死配
one('大学城', '大学城·入口旺铺', '米其印象'); // 学生 死配
