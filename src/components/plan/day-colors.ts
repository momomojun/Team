/** 整个行程的地图上每天一种颜色：砂岩红、松绿、石板蓝、赭黄、紫灰、苔绿、铁锈、湖蓝，和纸色底、墨色字相配 */
// 12-02：行程页整页是深藏青，颜色提亮、饱和一点（深底上看得清，打印回到白底也不发淡）
const DAY_COLORS = ["#e0855c", "#5fb38a", "#5f9fe0", "#e2b64a", "#b48ad4", "#93bd56", "#e0675a", "#4fbcc8"];

export function dayColor(day: number): string {
  return DAY_COLORS[day % DAY_COLORS.length];
}
