import { LayoutStore, MAX_SLOTS } from "../src/utils/layoutstore"

beforeEach(() => {
  localStorage.clear()
})

describe("LayoutStore", () => {
  test("保存、读取、改名、覆盖与删除", () => {
    const slot = LayoutStore.save("九球", [{ label: 0, x: 1, y: 2 }])
    expect(slot).toBeTruthy()
    expect(LayoutStore.list()).toHaveLength(1)
    expect(LayoutStore.get(slot!.id)?.balls).toEqual([{ label: 0, x: 1, y: 2 }])

    expect(LayoutStore.rename(slot!.id, "新名字")).toBe(true)
    expect(LayoutStore.get(slot!.id)?.name).toBe("新名字")

    expect(
      LayoutStore.overwrite(slot!.id, [{ label: 1, x: 3, y: 4 }])
    ).toBe(true)
    expect(LayoutStore.get(slot!.id)?.balls[0].label).toBe(1)

    expect(LayoutStore.remove(slot!.id)).toBe(true)
    expect(LayoutStore.get(slot!.id)).toBeUndefined()
  })

  test("超过 MAX_SLOTS 时淘汰最旧槽位", () => {
    let now = 1_000_000
    const spy = jest.spyOn(Date, "now").mockImplementation(() => (now += 1000))
    for (let i = 0; i < MAX_SLOTS + 2; i++) {
      LayoutStore.save(`布局${i}`, [{ label: 0, x: i, y: 0 }])
    }
    spy.mockRestore()
    const list = LayoutStore.list()
    expect(list).toHaveLength(MAX_SLOTS)
    // 最新保存的在前，最旧的 布局0 / 布局1 被淘汰
    expect(list[0].name).toBe(`布局${MAX_SLOTS + 1}`)
    expect(list.some((s) => s.name === "布局0")).toBe(false)
  })

  test("脏数据安全回落为空列表", () => {
    localStorage.setItem("billiards_cn_layouts_v1", "{bad json")
    expect(LayoutStore.list()).toEqual([])
    localStorage.setItem(
      "billiards_cn_layouts_v1",
      JSON.stringify({ slots: [{ id: "x" }, null] })
    )
    expect(LayoutStore.list()).toEqual([])
  })

  test("clear 清空全部槽位", () => {
    LayoutStore.save("a", [])
    LayoutStore.clear()
    expect(LayoutStore.list()).toEqual([])
  })
})
