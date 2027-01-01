import { Settings } from "../src/utils/settings"

function resetSettings(raw: Record<string, unknown>) {
  localStorage.clear()
  if (Object.keys(raw).length) {
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(raw))
  }
  ;(Settings as unknown as { cache: unknown }).cache = null
}

describe("Settings 白名单与迁移", () => {
  afterEach(() => resetSettings({}))

  test("瞄准灵敏度脏数据回落标准档，合法档位保留", () => {
    resetSettings({ aimSensitivity: 99 })
    expect(Settings.get().aimSensitivity).toBe(1)
    resetSettings({ aimSensitivity: 0.6 })
    expect(Settings.get().aimSensitivity).toBe(0.6)
    resetSettings({ aimSensitivity: 1.4 })
    expect(Settings.get().aimSensitivity).toBe(1.4)
  })

  test("旧主题名与已下线场景迁移", () => {
    resetSettings({ uiTheme: "paper", scene: "snow", cueTheme: "auto" })
    const s = Settings.get()
    expect(s.uiTheme).toBe("ivory")
    expect(s.scene).toBe("min")
    expect(s.cueTheme).toBe("natural")
  })

  test("透明度与帧率上限白名单", () => {
    resetSettings({ cuePopupOpacity: 0, spinDotOpacity: 0.05, fpsCap: 77 })
    const s = Settings.get()
    expect(s.cuePopupOpacity).toBe(0.2)
    expect(s.spinDotOpacity).toBe(0.1)
    expect(s.fpsCap).toBe(60)
  })

  test("音效开关恒为 true，瞄准滑杆恒开", () => {
    resetSettings({ sound: false, aimSlider: false })
    const s = Settings.get()
    expect(s.sound).toBe(true)
    expect(s.aimSlider).toBe(true)
  })

  test("辅助线档位：旧长度档迁移与白名单（v2.19.0）", () => {
    // 旧存档 0 = 关闭辅助线 → off
    resetSettings({ targetLineLength: 0 })
    expect(Settings.get().aimLineMode).toBe("off")
    // 旧存档 1/2/3（长度档）→ 标准「对准+进球线」
    resetSettings({ targetLineLength: 3 })
    expect(Settings.get().aimLineMode).toBe("pot")
    resetSettings({ targetLineLength: 1 })
    expect(Settings.get().aimLineMode).toBe("pot")
    // 合法新档位保留
    resetSettings({ aimLineMode: "walk" })
    expect(Settings.get().aimLineMode).toBe("walk")
    resetSettings({ aimLineMode: "full" })
    expect(Settings.get().aimLineMode).toBe("full")
    // 脏数据回落标准档
    resetSettings({ aimLineMode: "pro" })
    expect(Settings.get().aimLineMode).toBe("pot")
    // 无任何旧字段的新存档 → 默认标准档
    resetSettings({})
    expect(Settings.get().aimLineMode).toBe("pot")
  })

  test("操作方式白名单：仅 classic / immersive，脏数据回落经典", () => {
    resetSettings({ controlScheme: "pro" })
    expect(Settings.get().controlScheme).toBe("classic")
    resetSettings({ controlScheme: "immersive" })
    expect(Settings.get().controlScheme).toBe("immersive")
    resetSettings({})
    expect(Settings.get().controlScheme).toBe("classic")
  })

  test("Settings.set 持久化后可回读", () => {
    resetSettings({})
    Settings.set("aimSensitivity", 1.4)
    expect(Settings.get().aimSensitivity).toBe(1.4)
  })
})
