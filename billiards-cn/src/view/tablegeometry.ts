import {
  R,
  setrollOffsetD,
  setnapStrength,
  setcushionNoseRatio,
} from "../model/physics/constants"

export class TableGeometry {
  static tableX: number
  static tableY: number
  static X: number
  static Y: number
  static hasPockets: boolean = true

  static {
    TableGeometry.scaleToRadius(R)
  }

  static scaleToRadius(R: number) {
    TableGeometry.tableX = R * 43
    TableGeometry.tableY = R * 21
    TableGeometry.X = TableGeometry.tableX + R
    TableGeometry.Y = TableGeometry.tableY + R
  }

  /**
   * v1.22.0 · 真实 12 尺斯诺克玩区：3569 × 1778 mm（库边内表面口径）。
   * 这是 WPBSA 标准台面的实测内沿尺寸；此前用 R×43 × R×21 的八球比例，
   * 换上真实 Ø52.5mm 球后台面严重偏小（2.26×1.10 vs 3.57×1.78）。
   * X/Y 是库边内表面，tableX/tableY 是球心可达边界（= X/Y − R）。
   */
  private static configureForSnooker(): void {
    const PLAY_X = 3.569 // 3569 mm 玩区长边（库边内表面之间）
    const PLAY_Y = 1.778 // 1778 mm 玩区短边
    TableGeometry.X = PLAY_X / 2
    TableGeometry.Y = PLAY_Y / 2
    TableGeometry.tableX = TableGeometry.X - R
    TableGeometry.tableY = TableGeometry.Y - R
    TableGeometry.hasPockets = true
    // 斯诺克：小球 R=26.25mm + 有绒毛台呢（略慢），D=0.60mm；
    // 绒毛方向从开球区(−X)指向黑球点(+X)，慢球顺毛更快、逆毛更慢
    setrollOffsetD(0.0006)
    setnapStrength(0.08)
    // 斯诺克库边鼻高 37mm / 球径 52.5mm
    setcushionNoseRatio(0.705)
  }

  static configureForRule(ruleType: string, tableSize: number = 10): void {
    if (ruleType === "snooker") {
      // v1.22.0：真实尺寸，不再走 sizeScale 比例（URL 上残留的 tableSize 忽略）
      TableGeometry.configureForSnooker()
      return
    }
    const sizeScale = tableSize / 10
    if (ruleType === "threecushion" || ruleType === "sagu") {
      const UMB_TABLE_X = 92.36
      const UMB_TABLE_Y = 46.18
      TableGeometry.tableX = R * (UMB_TABLE_X / 2 - 1) * sizeScale
      TableGeometry.tableY = R * (UMB_TABLE_Y / 2 - 1) * sizeScale
      TableGeometry.hasPockets = false
      // 开伦/三库：台呢加热、更快，D=0.40mm（μr≈0.009）
      setrollOffsetD(0.0004)
      setnapStrength(0)
      // 开伦库边鼻高 37mm / 球径 61.5mm（UMB 37±1mm）
      setcushionNoseRatio(0.602)
    } else {
      TableGeometry.tableX = R * 43 * sizeScale
      TableGeometry.tableY = R * 21 * sizeScale
      TableGeometry.hasPockets = true
      // 八球/九球：标准台呢 D=0.55mm（μr≈0.012）
      setrollOffsetD(0.00055)
      setnapStrength(0)
      // 池球库边鼻高 = 球径的 63.5%（WPA 62.5%~64.5%）
      setcushionNoseRatio(0.635)
    }
    TableGeometry.X = TableGeometry.tableX + R
    TableGeometry.Y = TableGeometry.tableY + R
  }
}
