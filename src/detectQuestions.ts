/** Find A. B. C. D. option blocks. Works on scans via ink layout, not fonts. */

const MIN_EDGE = 4
const QNUM_TOL = 28
const LETTERS = ['A', 'B', 'C', 'D'] as const
type Letter = (typeof LETTERS)[number]

type Run = { a: number; b: number; h: number }
type Pack = { aTop: number; dBottom: number; after: number; mean: number }

function otsuThreshold(data: Uint8ClampedArray, width: number, height: number) {
  const hist = new Float64Array(256)
  let total = 0
  const step = 3
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4
      const g = Math.round((data[i] + data[i + 1] + data[i + 2]) / 3)
      hist[g] += 1
      total += 1
    }
  }
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let maxVar = 0
  let thresh = 160
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > maxVar) {
      maxVar = between
      thresh = t
    }
  }
  return Math.min(210, Math.max(110, thresh + 12))
}

function rowStats(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  dark: number,
) {
  const firstX = new Int16Array(height)
  const rowInk = new Float64Array(height)
  const leftInk = new Float64Array(height)
  firstX.fill(-1)
  const leftMax = Math.max(8, Math.floor(width * 0.16))
  for (let y = 0; y < height; y++) {
    let n = 0
    let leftN = 0
    let first = -1
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const g = (data[i] + data[i + 1] + data[i + 2]) / 3
      if (g < dark) {
        n += 1
        if (first < 0) first = x
        if (x < leftMax) leftN += 1
      }
    }
    rowInk[y] = n / width
    leftInk[y] = leftN / leftMax
    if (n >= 2) firstX[y] = first
  }
  return { firstX, rowInk, leftInk }
}

function columnHistogram(
  firstX: Int16Array,
  width: number,
  y0: number,
  y1: number,
) {
  const bin = 4
  const hist = new Map<number, number>()
  for (let y = y0; y < y1; y++) {
    const x = firstX[y]
    if (x < 8) continue
    const key = Math.round(x / bin) * bin
    hist.set(key, (hist.get(key) ?? 0) + 1)
  }
  return [...hist.entries()]
    .filter(
      ([x, n]) => n >= 8 && x >= width * 0.1 && x <= width * 0.45,
    )
    .sort((a, b) => b[1] - a[1])
}

function runsInColumn(
  firstX: Int16Array,
  x0: number,
  y0: number,
  y1: number,
  tol = 20,
): Run[] {
  const runs: Run[] = []
  let a = -1
  let b = -1
  for (let y = y0; y < y1; y++) {
    const hit = firstX[y] >= 0 && Math.abs(firstX[y] - x0) <= tol
    if (hit) {
      if (a < 0) a = y
      b = y
    } else if (a >= 0) {
      runs.push({ a, b, h: b - a + 1 })
      a = -1
      b = -1
    }
  }
  if (a >= 0) runs.push({ a, b, h: b - a + 1 })
  return runs
}

/** Formula lists / instruction lists: many even rows, no question-sized gaps. */
function isDenseEvenList(runs: Run[], lineH: number): boolean {
  const short = runs.filter((r) => r.h >= 4 && r.h <= lineH * 2.6)
  if (short.length < 5) return false
  let large = 0
  for (let i = 1; i < short.length; i++) {
    const g = short[i].a - short[i - 1].b
    if (g > lineH * 7) large += 1
  }
  return large === 0
}

function packsOfFour(runs: Run[], lineH: number, height: number): Pack[] {
  const short = runs.filter((r) => r.h >= 4 && r.h <= lineH * 2.6)
  const packs: Pack[] = []
  for (let i = 0; i <= short.length - 4; i++) {
    const pack = short.slice(i, i + 4)
    const gaps = [1, 2, 3].map((k) => pack[k].a - pack[k - 1].b)
    const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length
    if (mean < lineH * 0.2 || mean > lineH * 3.5) continue
    if (!gaps.every((g) => Math.abs(g - mean) <= mean * 0.85 + 8)) continue
    const after =
      i + 4 < short.length ? short[i + 4].a - pack[3].b : height - pack[3].b
    packs.push({
      aTop: pack[0].a,
      dBottom: pack[3].b,
      after,
      mean,
    })
  }
  return packs
}

function packsOfGrid(
  runs: Run[],
  lineH: number,
  height: number,
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  dark: number,
): Pack[] {
  const optionRuns = runs.filter((r) => r.h >= 4 && r.h <= lineH * 14)
  const packs: Pack[] = []
  for (let i = 0; i <= optionRuns.length - 2; i++) {
    const top = optionRuns[i]
    const bot = optionRuns[i + 1]
    const gap = bot.a - top.b
    if (gap < lineH * 0.25 || gap > lineH * 5) continue
    const y1 = Math.floor((top.a + top.b) / 2)
    const y2 = Math.floor((bot.a + bot.b) / 2)
    if (!rowHasSecondLabel(data, width, y1, x0, dark)) continue
    if (!rowHasSecondLabel(data, width, y2, x0, dark)) continue
    const after =
      i + 2 < optionRuns.length
        ? optionRuns[i + 2].a - bot.b
        : height - bot.b
    const next = optionRuns[i + 2]
    const gapToNext = next ? next.a - bot.b : Infinity
    if (
      next &&
      next.h <= lineH * 2.8 &&
      Math.abs(gapToNext - gap) <= gap * 0.9 + 8
    ) {
      continue
    }
    packs.push({
      aTop: top.a,
      dBottom: bot.b,
      after,
      mean: gap,
    })
    i += 1
  }
  return packs
}

function rowHasSecondLabel(
  data: Uint8ClampedArray,
  width: number,
  y: number,
  optionX: number,
  dark: number,
): boolean {
  const xStart = optionX + Math.max(28, Math.floor(width * 0.12))
  const xEnd = Math.floor(width * 0.78)
  let seenGap = false
  let blob = 0
  for (let x = optionX + 8; x < xEnd; x++) {
    const i = (y * width + x) * 4
    const g = (data[i] + data[i + 1] + data[i + 2]) / 3
    const ink = g < dark
    if (x < xStart) {
      if (!ink) seenGap = true
      continue
    }
    if (!seenGap && !ink) seenGap = true
    if (seenGap && ink) blob += 1
    if (blob >= 6) return true
  }
  return false
}

function pickPacks(packs: Pack[], lineH: number): Pack[] {
  const scored = [...packs].sort((a, b) => {
    const sa = a.after / Math.max(4, a.mean)
    const sb = b.after / Math.max(4, b.mean)
    return sb - sa
  })
  const chosen: Pack[] = []
  for (const pack of scored) {
    const overlaps = chosen.some(
      (c) => !(pack.dBottom < c.aTop - lineH || pack.aTop > c.dBottom + lineH),
    )
    if (overlaps) continue
    chosen.push(pack)
  }
  return chosen.sort((a, b) => a.dBottom - b.dBottom)
}

function smoothRowInk(src: Float64Array, radius: number) {
  const out = new Float64Array(src.length)
  for (let i = 0; i < src.length; i++) {
    let s = 0
    let n = 0
    for (let j = i - radius; j <= i + radius; j++) {
      if (j < 0 || j >= src.length) continue
      s += src[j]
      n += 1
    }
    out[i] = s / n
  }
  return out
}

function questionNumberX(
  firstX: Int16Array,
  width: number,
  optionX: number,
  y0: number,
  y1: number,
): number | null {
  const bin = 4
  const hist = new Map<number, number>()
  const xMin = Math.floor(width * 0.045)
  const xMax = Math.min(
    Math.floor(width * 0.16),
    optionX - Math.floor(width * 0.035),
  )
  if (xMax <= xMin + 4) return Math.floor(width * 0.1)
  for (let y = y0; y < y1; y++) {
    const x = firstX[y]
    if (x < xMin || x > xMax) continue
    const key = Math.round(x / bin) * bin
    hist.set(key, (hist.get(key) ?? 0) + 1)
  }
  const peaks = [...hist.entries()]
    .filter(([, n]) => n >= 6)
    .sort((a, b) => a[0] - b[0])
  return peaks[0]?.[0] ?? Math.floor((xMin + xMax) / 2)
}

function isInkAt(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  dark: number,
): boolean {
  const i = (y * width + x) * 4
  return (data[i] + data[i + 1] + data[i + 2]) / 3 < dark
}

function columnHasInk(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  yTop: number,
  yBot: number,
  dark: number,
): boolean {
  for (let y = yTop; y <= yBot; y++) {
    if (isInkAt(data, width, x, y, dark)) return true
  }
  return false
}

/** True for labels like 1. / 15. / *9. — not (1) or (2). */
function isDigitDotNumber(
  data: Uint8ClampedArray,
  width: number,
  yTop: number,
  yBot: number,
  xLeft: number,
  dark: number,
): boolean {
  const h = yBot - yTop + 1
  const xMax = Math.min(width - 1, xLeft + Math.max(28, Math.floor(h * 3.2)))
  const xMin = Math.max(0, xLeft - 2)
  let minX = xMax
  let maxX = xMin
  for (let y = yTop; y <= yBot; y++) {
    for (let x = xMin; x <= xMax; x++) {
      if (!isInkAt(data, width, x, y, dark)) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
  }
  if (maxX < minX) return false
  if (maxX - minX + 1 > Math.floor(width * 0.11)) return false

  let xR = maxX
  while (xR > minX && !columnHasInk(data, width, xR, yTop, yBot, dark)) xR -= 1
  let xL = xR
  while (xL > minX && columnHasInk(data, width, xL, yTop, yBot, dark)) xL -= 1
  const gL = xL + 1
  if (gL > xR) return false

  let gTop = yBot
  let gBot = yTop
  let n = 0
  for (let y = yTop; y <= yBot; y++) {
    for (let x = gL; x <= xR; x++) {
      if (!isInkAt(data, width, x, y, dark)) continue
      n += 1
      if (y < gTop) gTop = y
      if (y > gBot) gBot = y
    }
  }
  if (n < 2) return false
  const gh = gBot - gTop + 1
  if (gh > h * 0.5) return false
  const cy = (gTop + gBot) / 2
  return cy >= yTop + h * 0.42
}

function isNarrowNumberBlob(
  data: Uint8ClampedArray,
  width: number,
  y: number,
  qNumX: number,
  dark: number,
): boolean {
  const x0 = Math.max(0, qNumX - 8)
  const xLimit = Math.min(width, qNumX + Math.floor(width * 0.1))
  let start = -1
  let end = -1
  for (let x = x0; x < xLimit; x++) {
    const i = (y * width + x) * 4
    const g = (data[i] + data[i + 1] + data[i + 2]) / 3
    if (g < dark) {
      if (start < 0) start = x
      end = x
    } else if (start >= 0 && x - end > 4) {
      break
    }
  }
  if (start < 0 || end < start) return false
  const w = end - start + 1
  return w >= 6 && w <= Math.floor(width * 0.085)
}

function countNarrowLeftNumbers(
  firstX: Int16Array,
  data: Uint8ClampedArray,
  width: number,
  dark: number,
  lineH: number,
  y0: number,
  y1: number,
): number {
  const xMin = Math.floor(width * 0.04)
  const xMax = Math.floor(width * 0.16)
  let n = 0
  let a = -1
  let b = -1
  const flush = () => {
    if (a < 0) return
    const h = b - a + 1
    if (h >= 4 && h <= lineH * 2.8) {
      const mid = a + Math.floor(h / 2)
      const x = firstX[mid]
      if (x >= xMin && x <= xMax && isNarrowNumberBlob(data, width, mid, x, dark)) {
        n += 1
      }
    }
    a = -1
    b = -1
  }
  for (let y = y0; y < y1; y++) {
    const x = firstX[y]
    if (x >= xMin && x <= xMax) {
      if (a < 0) a = y
      b = y
    } else {
      flush()
    }
  }
  flush()
  return n
}

function numberColumnRunTop(
  firstX: Int16Array,
  qNumX: number,
  yStart: number,
  yEnd: number,
  lineH: number,
): number | null {
  const tol = QNUM_TOL
  const lo = Math.min(yStart, yEnd)
  const hi = Math.max(yStart, yEnd)
  const downward = yEnd >= yStart
  let a = -1
  let b = -1
  const consider = (top: number, bot: number) => {
    const h = bot - top + 1
    return h >= 4 && h <= lineH * 2.8
  }
  const hitAt = (y: number) => {
    const x = firstX[y]
    return x >= 0 && Math.abs(x - qNumX) <= tol
  }
  if (downward) {
    for (let y = lo; y < hi; y++) {
      if (hitAt(y)) {
        if (a < 0) a = y
        b = y
      } else if (a >= 0) {
        if (consider(a, b)) return a
        a = -1
        b = -1
      }
    }
    if (a >= 0 && consider(a, b)) return a
  } else {
    for (let y = hi - 1; y >= lo; y--) {
      if (hitAt(y)) {
        if (b < 0) b = y
        a = y
      } else if (b >= 0) {
        if (consider(a, b)) return a
        a = -1
        b = -1
      }
    }
    if (b >= 0 && consider(a, b)) return a
  }
  return null
}

function allQuestionNumberTops(
  firstX: Int16Array,
  qNumX: number,
  lineH: number,
  y1: number,
  data: Uint8ClampedArray,
  width: number,
  dark: number,
): number[] {
  const tops: number[] = []
  let a = -1
  let b = -1
  const flush = () => {
    if (a < 0) return
    const h = b - a + 1
    if (h >= 4 && h <= lineH * 2.8) {
      const x = firstX[a] >= 0 ? firstX[a] : qNumX
      if (isDigitDotNumber(data, width, a, b, x, dark)) tops.push(a)
    }
    a = -1
    b = -1
  }
  for (let y = 0; y < y1; y++) {
    const x = firstX[y]
    if (x >= 0 && Math.abs(x - qNumX) <= QNUM_TOL) {
      if (a < 0) a = y
      b = y
    } else {
      flush()
    }
  }
  flush()
  return tops
}

function cutSoonAfterD(
  fromY: number,
  rowInk: Float64Array,
  leftInk: Float64Array,
  height: number,
  lineH: number,
): number | null {
  const isInk = (y: number) => rowInk[y] > 0.008 || leftInk[y] > 0.025
  const afterDPad = Math.max(8, Math.floor(lineH * 0.7))
  const maxWalk = Math.min(
    fromY + Math.max(lineH * 5, Math.floor(height * 0.05)),
    height - 8,
  )
  const smallGap = Math.max(lineH * 0.8, 8)

  let y = fromY
  let dEnd = fromY
  while (y < maxWalk) {
    while (y < maxWalk && isInk(y)) y += 1
    const gapTop = y
    while (y < maxWalk && !isInk(y)) y += 1
    dEnd = gapTop
    if (y - gapTop >= smallGap || y >= maxWalk - 1) break
  }

  const cut = Math.min(
    dEnd + afterDPad,
    height - Math.max(6, Math.floor(height * 0.02)),
  )
  if (cut <= fromY + 1) return null
  return cut
}

/** Cut just above a question number, including when it sits at the top of the page. */
function cutAboveQuestion(qTop: number, lineH: number, height: number): number | null {
  const pad = Math.max(6, Math.floor(lineH * 0.55))
  const cut = Math.min(qTop - 1, Math.max(1, qTop - pad))
  if (cut < 1 || cut >= qTop) return null
  if (cut >= height - 1) return null
  return cut
}

function isCoverPage(
  firstX: Int16Array,
  width: number,
  height: number,
  sawMcFourPacks: boolean,
): boolean {
  if (sawMcFourPacks) return false

  const headerEnd = Math.floor(height * 0.18)
  let centered = 0
  let left = 0
  for (let y = 0; y < headerEnd; y++) {
    const x = firstX[y]
    if (x < 8) continue
    if (x >= width * 0.17) centered += 1
    else if (x <= width * 0.15) left += 1
  }
  const titleHeader = centered > 20 && centered > left * 1.15

  const xMin = Math.floor(width * 0.04)
  const xMax = Math.floor(width * 0.2)
  const lineH = Math.max(9, Math.round(height * 0.014))
  const tops: number[] = []
  let a = -1
  let b = -1
  const flush = () => {
    if (a < 0) return
    const h = b - a + 1
    if (h >= 4 && h <= lineH * 2.8) tops.push(a)
    a = -1
    b = -1
  }
  const y1 = Math.floor(height * 0.88)
  for (let y = 0; y < y1; y++) {
    const x = firstX[y]
    if (x >= xMin && x <= xMax) {
      if (a < 0) a = y
      b = y
    } else {
      flush()
    }
  }
  flush()
  let paraGaps = 0
  for (let i = 1; i < tops.length; i++) {
    const g = tops[i] - tops[i - 1]
    if (g > lineH * 5 && g < height * 0.28) paraGaps += 1
  }
  const instructionList = paraGaps >= 3 && tops.length >= 4
  return titleHeader && instructionList
}

/**
 * Cut Ys from the top of the bitmap, in the whitespace after each A–D block.
 */
export function detectCutYsFromImage(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): number[] {
  const dark = otsuThreshold(data, width, height)
  const { firstX, rowInk: rawInk, leftInk: rawLeft } = rowStats(
    data,
    width,
    height,
    dark,
  )
  const rowInk = smoothRowInk(rawInk, 3)
  const leftInk = smoothRowInk(rawLeft, 2)
  const y0 = Math.floor(height * 0.02)
  const y1 = Math.floor(height * 0.96)
  const lineH = Math.max(9, Math.round(height * 0.014))
  const cols = columnHistogram(firstX, width, y0, y1)

  let best: { x0: number; packs: Pack[]; lastBottom: number } | null = null
  let sawMcFourPacks = false
  for (const [x0] of cols) {
    const runs = runsInColumn(firstX, x0, y0, y1)
    if (isDenseEvenList(runs, lineH)) continue
    const four = packsOfFour(runs, lineH, height)
    if (four.some((p) => p.after > Math.max(p.mean * 2, lineH * 3))) {
      sawMcFourPacks = true
    }
    const grid = packsOfGrid(
      runs,
      lineH,
      height,
      data,
      width,
      x0,
      dark,
    ).filter(
      (g) =>
        !four.some(
          (f) =>
            !(g.dBottom < f.aTop - lineH || g.aTop > f.dBottom + lineH),
        ),
    )
    const packs = pickPacks(four.length > 0 ? four : grid, lineH)
    if (packs.length === 0) continue
    const lastBottom = packs[packs.length - 1].dBottom
    if (
      !best ||
      packs.length > best.packs.length ||
      (packs.length === best.packs.length && lastBottom > best.lastBottom)
    ) {
      best = { x0, packs, lastBottom }
    }
  }
  if (isCoverPage(firstX, width, height, sawMcFourPacks)) return []
  if (!best) return []
  if (countNarrowLeftNumbers(firstX, data, width, dark, lineH, 1, y1) < 1) {
    return []
  }

  const qNumX =
    questionNumberX(firstX, width, best.x0, 1, y1) ??
    Math.floor(width * 0.1)

  const footerY = Math.floor(height * 0.88)
  const qTops = allQuestionNumberTops(
    firstX,
    qNumX,
    lineH,
    y1,
    data,
    width,
    dark,
  ).filter((y) => y < footerY)
  const spaced: number[] = []
  let i = 0
  while (i < qTops.length) {
    let j = i + 1
    while (j < qTops.length && qTops[j] - qTops[j - 1] < lineH * 2.6) j += 1
    if (j - i < 3) {
      for (let k = i; k < j; k++) spaced.push(qTops[k])
    }
    i = j
  }
  if (spaced.length === 0) return []

  const optionPacks: Pack[] = []
  for (let qi = 0; qi < spaced.length; qi++) {
    const q0 = spaced[qi]
    const q1 =
      qi + 1 < spaced.length ? spaced[qi + 1] : height - 8
    const inQuestion = best.packs.filter(
      (p) => p.aTop > q0 - lineH && p.dBottom < q1 + lineH && p.aTop < q1,
    )
    if (inQuestion.length === 0) continue
    inQuestion.sort((a, b) => b.dBottom - a.dBottom)
    optionPacks.push(inQuestion[0])
  }

  const cuts: number[] = []
  for (const qTop of spaced) {
    const above = cutAboveQuestion(qTop, lineH, height)
    if (above != null && above < footerY) cuts.push(above)
  }

  const lastPack = optionPacks[optionPacks.length - 1]
  if (lastPack != null) {
    const laterQ = spaced.some((q) => q > lastPack.dBottom + lineH)
    if (!laterQ) {
      const endCut = cutSoonAfterD(
        lastPack.dBottom,
        rowInk,
        leftInk,
        height,
        lineH,
      )
      if (endCut != null) cuts.push(endCut)
    }
  }

  const uniq: number[] = []
  for (const y of cuts.sort((a, b) => a - b)) {
    const last = uniq[uniq.length - 1]
    if (last != null && y - last < lineH) continue
    if (y < 1 || y >= height - 6) continue
    uniq.push(y)
  }
  return uniq
}

export function optionEndsFromTextItems(
  items: { str: string; x: number; y: number; height: number }[],
  visH: number,
): number[] {
  const hits: { letter: Letter; y: number; x: number }[] = []
  for (const item of items) {
    const text = item.str.trim()
    const m = text.match(/^([A-D])(?:[.)]|\s|$)/)
    if (!m || (text.length > 3 && !/^[A-D][.)]\s/.test(text))) continue
    hits.push({ letter: m[1] as Letter, y: item.y, x: item.x })
  }
  hits.sort((a, b) => b.y - a.y || a.x - b.x)
  const maxStep = visH * 0.06
  const dYs: number[] = []
  const used = new Set<number>()
  for (let i = 0; i < hits.length; i++) {
    if (used.has(i) || hits[i].letter !== 'A') continue
    const chain = [i]
    for (const need of ['B', 'C', 'D'] as const) {
      const prev = hits[chain[chain.length - 1]]
      let found = -1
      for (let j = chain[chain.length - 1] + 1; j < hits.length; j++) {
        if (used.has(j)) continue
        const hit = hits[j]
        if (prev.y - hit.y > maxStep) break
        if (hit.letter === need && Math.abs(hit.x - prev.x) <= 36) {
          found = j
          break
        }
      }
      if (found < 0) {
        chain.length = 0
        break
      }
      chain.push(found)
    }
    if (chain.length !== 4) continue
    for (const j of chain) used.add(j)
    dYs.push(Math.max(0, hits[chain[3]].y - 10))
  }
  return dYs
}
