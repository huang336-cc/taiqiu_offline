import { R, setmu } from "../model/physics/constants"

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
    setmu(0.0141)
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
    } else {
      TableGeometry.tableX = R * 43 * sizeScale
      TableGeometry.tableY = R * 21 * sizeScale
      TableGeometry.hasPockets = true
      // v1.3.65：0.0066 → 0.0141。等效滚动阻力系数 μr = mu/√2 由 0.0047 提到
      // ≈0.0100（真实台呢量级），慢滚距离减半。详见 constants.ts 顶部注释。
      setmu(0.0141)
    }
    TableGeometry.X = TableGeometry.tableX + R
    TableGeometry.Y = TableGeometry.tableY + R
  }
}
