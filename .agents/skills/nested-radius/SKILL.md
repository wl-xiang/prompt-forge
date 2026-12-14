---
name: nested-radius
description: 审查并修正界面里相邻的嵌套圆角，让内外两道弧共用圆心。适用于"某些卡片/标签/按钮的圆角看起来和容器对不上""弹窗里的卡片圆角偏方""表头左上角的 Tab 和岛弧不贴合"这类视觉打磨，也适用于把固定圆角档位改成分段公式驱动的设计系统。不用于改布局、配色、描边宽度或组件尺寸，也不替代整体视觉改版。
---

# 嵌套圆角（同心弧）审查与修正

只调**需要匹配的内圆角**。布局、颜色、描边宽度、组件尺寸一律保持原样；如果非改不可（例如表头内距上下不一致），必须先说明这是为了让 `d` 相等，再动手。

## 一、四个输入

| 记号 | 含义 | 怎么取 |
| --- | --- | --- |
| `R` | 父容器**外**圆角 | 父元素 `border-radius` 的计算值，不是设计稿档位 |
| `B` | 子组件**独立**使用时的圆角 | 该组件脱离父容器时的档位 |
| `d` | 父子两条外缘沿直边量的距离 | `d = 描边宽度 + 内间距`；已经量到外缘总距时，描边**只计一次** |
| `L` | 组件短边 | 用来封顶 `r ≤ L/2`；胶囊、圆形、头像走 `L/2` 上限 |

## 二、先判断这个角算不算"嵌套角"

1. **只看角**：子元素必须靠近父容器的某个角（`d < 2R`），中间位置的行、卡片不参与。
2. **等距角**：同一个角上两条边的 `d` 之差 ≤ 1.5px，直接套公式。
3. **同带角**：两边不相等，但**落在同一分段区间**（见下）——用该区间的结果，因为区间内 `r` 与 `d` 无关。
4. **跨带角 / 非等距角**：两边落在不同区间（例如一边 6、一边 11），公式没有解。这时**保留组件自己的形状约束**，或者把内距改成相等再套公式——不要硬套出中间值。
5. **胶囊、圆形**：`rounded-full` 的计数、头像、状态点保持原样，它们不属于嵌套角。

## 三、分段公式

记 `h = 0.5R`：

- `d ≤ 0.5R` → `r = R - d`（两道弧真正同心，最紧）
- `0.5R < d ≤ 1.25R` → `r = 0.5R`（过渡起点，不再继续变小）
- `1.25R < d < 2R` → `r` 由 `0.5R` **线性**过渡到 `B`：`r = 0.5R + (B - 0.5R) × (d - 1.25R) / (0.75R)`
- `d ≥ 2R` → `r = B`（已经拉开，按独立圆角处理）
- 最后封顶：`r = min(r, L / 2)`

```ts
export function nestedRadius(R: number, d: number, B: number): number {
  const half = R / 2
  if (d <= half) return R - d
  if (d <= R * 1.25) return half
  if (d < R * 2) return half + (B - half) * ((d - R * 1.25) / (R * 0.75))
  return B
}
```

为什么要分段：只写 `r = R - d`，在 `d ≥ R` 时结果 ≤ 0，圆角会算出零甚至负数；分段后既避免负数，也在间距变大时平稳回到 `B`。

## 四、审查流程

### 1. 量真实几何（不要看稿子猜）

打开页面，把要审的弹窗、菜单、抽屉**先打开**，再在 `page.evaluate` 里量：

```js
// A. 找出「等距角」里圆角不合公式的元素
const nested = (R, d, B) => {
  const half = R / 2
  if (d <= half) return R - d
  if (d <= R * 1.25) return half
  if (d < R * 2) return half + (B - half) * ((d - R * 1.25) / (R * 0.75))
  return B
}
const rows = []
for (const el of document.querySelectorAll('*')) {
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.visibility === 'hidden') continue
  const rad = parseFloat(cs.borderTopLeftRadius)
  if (!rad || rad <= 0 || rad >= 300) continue   // 跳过胶囊和圆
  const r = el.getBoundingClientRect()
  if (r.width < 12 || r.height < 12) continue
  let p = el.parentElement
  while (p && !(parseFloat(getComputedStyle(p).borderTopLeftRadius) > 0)) p = p.parentElement
  if (!p) continue
  const pr = p.getBoundingClientRect()
  const R = parseFloat(getComputedStyle(p).borderTopLeftRadius)
  if (R === rad) continue
  const dl = r.left - pr.left, dr = pr.right - r.right
  const dt = r.top - pr.top, db = pr.bottom - r.bottom
  const pick = (a, b) => (Math.abs(a - b) <= 1.5 && Math.min(a, b) >= 0 && Math.min(a, b) < 40 ? Math.min(a, b) : null)
  const d = pick(dl, dt) ?? pick(dr, dt) ?? pick(dl, db) ?? pick(dr, db)
  if (d === null) continue
  const expected = Math.round(nested(R, d, 12) * 10) / 10
  if (Math.abs(rad - expected) < 1.5) continue
  rows.push({ el: String(el.className).slice(0, 40), R, d, actual: rad, expected, diff: rad - expected })
}
rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
```

```js
// B. 找出「贴在容器角上但两边内距不等」的元素（最容易被漏掉的一类）
for (const isl of document.querySelectorAll('.pf-island')) {
  const ir = isl.getBoundingClientRect()
  const IR = parseFloat(getComputedStyle(isl).borderTopLeftRadius)
  for (const el of isl.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none') continue
    if (!(parseFloat(cs.borderTopLeftRadius) > 0)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 14 || r.height < 14 || r.width > ir.width - 20) continue
    // 四个角分别算 dH / dV，任何一个角两边都在 16px 内但差值 > 1.5 就报出来
  }
}
```

### 2. 分成三类处理

| 情况 | 处理 |
| --- | --- |
| 等距角 | 按公式改内圆角 |
| 同带非等距 | 用该带的 `r`（区间内与 `d` 无关，安全） |
| 跨带非等距 | 先看能不能把内距改相等（调 padding / 表头高度）；不能就保留 `B`，并在结论里写明原因 |

### 3. 落成变量，而不是散落的像素

- 把 `d` 收敛成一个间距变量（例如 `--pf-gap: 6px`）：卡片 `1px 描边 + 5px 内距`、行内 `5px` 内距都取它，于是绝大多数嵌套关系落在 `d ≤ 0.5R`，只需要 `r = R - d`。
- 在主题初始化里**算出** CSS 变量，组件只引用变量或语义类（`.pf-dialog-surface`、`.pf-corner-tl`），不要在 JSX 里写 `rounded-lg`。
- 同一容器里挨着不同角的元素，用**单角**覆盖：`border-top-left-radius: …` / `*-r-[…]`，不要整组改圆角。
- 只对**首个/末个**元素生效的规则用 `:first-child` / `:last-child`，或给容器加一个语义类（`.pf-sidebar-head > :last-child`）。

### 4. 复核

改完**再量一次**，并额外确认三件事：
- 把用户可调的圆角档位拉到最小 4px 和最大 24px，公式没算出负数、没超过短边一半；
- 深浅两种模式都看一眼（深色下圆角差异会被背景吃掉）；
- 弹窗、菜单、Toast、下拉层逐个打开过一次。

## 五、坑位清单

1. **表头内距上下不等**是最大的漏网原因：`px-5 / py-10` 会让角上控件的 `dH ≠ dV`，公式无解。要么把表头高度收到 `控件高 + 2×内距`（例如 32 + 10 = 42），要么承认它是非等距角。标题栏"看起来太高"往往就是这个问题的症状。
   - 同一行里混用不同高度的按钮（32 与 36 并排，`items-center` 会把矮的那个抬高 2px）同样会让角上按钮的 `dV ≠ dH`。先把这一行的按钮高度对齐（统一 `h-9`），`d` 才会在两个方向相等，公式才有解。
2. **描边重复计**：`d` 已量到外缘总距时不要再加一次 border，否则 `r` 会小 1px，整排都偏。
3. **拿 `B` 当 `r` 用**：子组件独立圆角（12）不等于它嵌进容器后的圆角（10 或 14），两者混用会出现"某个角明显更方"。
4. **给整组元素改圆角**：只有贴着容器角的那个元素需要改，同排其它元素照旧。
5. **非等距角硬套**：`dH=6 / dV=11` 取平均或取小值都会让弧看起来"断掉"，宁可不改。
6. **绝对定位控件**只对贴着的那一个角成立，其余三个角保留原值。

## 六、结论怎么给

按组件列**修改前后对比**，每行都要有 `R`、`描边`、`内间距（或 dH/dV）`、`d`、`修改前 r`、`修改后 r`，并注明依据哪一档公式；差异 < 1.5px 的不列。改动了布局（表头高度、内距）要单独说明原因：为了让 `d` 相等。