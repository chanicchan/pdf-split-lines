import { PDFDocument, type PDFPage } from 'pdf-lib'

export const MIN_SLICE_PT = 2

type Box = { x: number; y: number; width: number; height: number }

export async function splitPdf(
  bytes: Uint8Array,
  cutsByPage: number[][],
  keepIndices?: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const pageCount = src.getPageCount()
  const keep = keepIndices ? new Set(keepIndices) : null
  let sliceIndex = 0

  for (let i = 0; i < pageCount; i++) {
    const srcPage = src.getPage(i)
    const crop = srcPage.getCropBox()
    const angle = normalizeAngle(srcPage.getRotation().angle)
    const visH = visualHeight(crop, angle)
    const uniqueCuts = uniqueSortedCuts(cutsByPage[i] ?? [], visH)
    const bounds = [visH, ...uniqueCuts, 0]

    const sliceBoxes: Box[] = []
    for (let b = 0; b < bounds.length - 1; b++) {
      const visTop = bounds[b]
      const visBottom = bounds[b + 1]
      if (visTop - visBottom < MIN_SLICE_PT) continue
      if (keep && !keep.has(sliceIndex)) {
        sliceIndex += 1
        continue
      }
      sliceIndex += 1
      sliceBoxes.push(visualSliceToPdfBox(crop, angle, visBottom, visTop))
    }

    if (sliceBoxes.length === 0) continue
    const copies = await out.copyPages(
      src,
      sliceBoxes.map(() => i),
    )
    for (let s = 0; s < copies.length; s++) {
      const page = out.addPage(copies[s])
      applyPageBox(page, sliceBoxes[s])
    }
  }

  return out.save()
}

export async function copyKeptPages(
  bytes: Uint8Array,
  keepIndices: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, keepIndices)
  for (const page of pages) {
    out.addPage(page)
  }
  return out.save()
}

function applyPageBox(page: PDFPage, box: Box) {
  const { x, y, width, height } = box
  page.setMediaBox(x, y, width, height)
  page.setCropBox(x, y, width, height)
  page.setBleedBox(x, y, width, height)
  page.setTrimBox(x, y, width, height)
  page.setArtBox(x, y, width, height)
}

function visualHeight(crop: Box, angle: number) {
  return angle === 90 || angle === 270 ? crop.width : crop.height
}

function visualWidth(crop: Box, angle: number) {
  return angle === 90 || angle === 270 ? crop.height : crop.width
}

function visualSliceToPdfBox(
  crop: Box,
  angle: number,
  visBottom: number,
  visTop: number,
): Box {
  const visW = visualWidth(crop, angle)
  const visH = visualHeight(crop, angle)
  const transform = viewportTransform(crop, angle)
  const corners = [
    [0, visH - visTop],
    [visW, visH - visTop],
    [0, visH - visBottom],
    [visW, visH - visBottom],
  ].map(([x, y]) => inverseTransform(x, y, transform))

  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  }
}

function viewportTransform(crop: Box, rotation: number): number[] {
  const viewBox = [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]
  const centerX = (viewBox[2] + viewBox[0]) / 2
  const centerY = (viewBox[3] + viewBox[1]) / 2
  let rotateA = 0
  let rotateB = 0
  let rotateC = 0
  let rotateD = 0

  switch (rotation) {
    case 180:
      rotateA = -1
      rotateB = 0
      rotateC = 0
      rotateD = 1
      break
    case 90:
      rotateA = 0
      rotateB = 1
      rotateC = 1
      rotateD = 0
      break
    case 270:
      rotateA = 0
      rotateB = -1
      rotateC = -1
      rotateD = 0
      break
    default:
      rotateA = 1
      rotateB = 0
      rotateC = 0
      rotateD = -1
      break
  }

  let offsetCanvasX: number
  let offsetCanvasY: number
  if (rotateA === 0) {
    offsetCanvasX = Math.abs(centerY - viewBox[1])
    offsetCanvasY = Math.abs(centerX - viewBox[0])
  } else {
    offsetCanvasX = Math.abs(centerX - viewBox[0])
    offsetCanvasY = Math.abs(centerY - viewBox[1])
  }

  return [
    rotateA,
    rotateB,
    rotateC,
    rotateD,
    offsetCanvasX - rotateA * centerX - rotateC * centerY,
    offsetCanvasY - rotateB * centerX - rotateD * centerY,
  ]
}

function inverseTransform(x: number, y: number, m: number[]): [number, number] {
  const det = m[0] * m[3] - m[1] * m[2]
  return [
    (m[3] * x - m[2] * y + m[2] * m[5] - m[4] * m[3]) / det,
    (m[0] * y - m[1] * x + m[4] * m[1] - m[5] * m[0]) / det,
  ]
}

function normalizeAngle(angle: number) {
  return ((Math.round(angle) % 360) + 360) % 360
}

function uniqueSortedCuts(cuts: number[], height: number): number[] {
  const sorted = [...cuts]
    .filter((y) => y > MIN_SLICE_PT && y < height - MIN_SLICE_PT)
    .sort((a, b) => b - a)

  const unique: number[] = []
  for (const y of sorted) {
    const last = unique[unique.length - 1]
    if (last === undefined || Math.abs(last - y) >= MIN_SLICE_PT) {
      unique.push(y)
    }
  }
  return unique
}

export function visualBands(
  cuts: number[],
  visH: number,
): { visTop: number; visBottom: number }[] {
  const uniqueCuts = uniqueSortedCuts(cuts, visH)
  const bounds = [visH, ...uniqueCuts, 0]
  const bands: { visTop: number; visBottom: number }[] = []
  for (let b = 0; b < bounds.length - 1; b++) {
    const visTop = bounds[b]
    const visBottom = bounds[b + 1]
    if (visTop - visBottom < MIN_SLICE_PT) continue
    bands.push({ visTop, visBottom })
  }
  return bands
}
