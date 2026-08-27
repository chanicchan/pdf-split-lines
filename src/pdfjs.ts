import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export type { PDFDocumentProxy, PDFPageProxy }

const MAX_OUTPUT_SCALE = 1.5

function absoluteUrl(path: string) {
  return new URL(path, window.location.href).href
}

function pdfjsDirUrl(dir: string) {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`
  return absoluteUrl(`${base}pdfjs/${dir}/`)
}

pdfjs.GlobalWorkerOptions.workerSrc = absoluteUrl(workerUrl)

let renderChain: Promise<void> = Promise.resolve()

function enqueueRender<T>(task: () => Promise<T>): Promise<T> {
  const run = renderChain.then(task, task)
  renderChain = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

export function observeNearScroll(
  el: Element,
  onVisible: () => void,
  rootMargin = '800px 0px',
) {
  const root = el.closest('.workspace')
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry?.isIntersecting) onVisible()
    },
    {
      root: root instanceof Element ? root : null,
      rootMargin,
    },
  )
  observer.observe(el)
  return () => observer.disconnect()
}

export async function loadPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const loadingTask = pdfjs.getDocument({
    data: data.slice(),
    cMapUrl: pdfjsDirUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: pdfjsDirUrl('standard_fonts'),
    wasmUrl: pdfjsDirUrl('wasm'),
    iccUrl: pdfjsDirUrl('iccs'),
    useSystemFonts: true,
    useWasm: true,
    // Chromium ImageDecoder is buggy on some machines (blank JPEG/BMP pages).
    isImageDecoderSupported: false,
  })
  return loadingTask.promise
}

export function outputScale() {
  return Math.min(window.devicePixelRatio || 1, MAX_OUTPUT_SCALE)
}

export function renderPageToCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  cssWidth: number,
): { promise: Promise<{ cssWidth: number; cssHeight: number; pdfHeight: number }>; cancel: () => void } {
  let renderTask: { promise: Promise<unknown>; cancel: () => void } | undefined
  let cancelled = false

  const promise = enqueueRender(async () => {
    if (cancelled) {
      const err = new Error('Rendering cancelled')
      err.name = 'RenderingCancelledException'
      throw err
    }
    const base = page.getViewport({ scale: 1 })
    const scale = cssWidth / base.width
    const viewport = page.getViewport({ scale })
    const dpr = outputScale()
    const cssHeight = viewport.height

    canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
    canvas.style.width = '100%'
    canvas.style.height = '100%'

    const canvasContext = canvas.getContext('2d', { alpha: false })
    if (!canvasContext) {
      throw new Error('Could not get canvas context')
    }

    canvasContext.setTransform(1, 0, 0, 1, 0, 0)
    canvasContext.fillStyle = '#ffffff'
    canvasContext.fillRect(0, 0, canvas.width, canvas.height)

    const transform: number[] | undefined =
      dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined

    renderTask = page.render({
      canvasContext,
      canvas,
      viewport,
      transform,
      intent: 'display',
    })
    await renderTask.promise

    return { cssWidth, cssHeight, pdfHeight: base.height }
  })

  return {
    promise,
    cancel: () => {
      cancelled = true
      try {
        renderTask?.cancel()
      } catch {
        // Ignore cancellation of a render that has not started yet.
      }
    },
  }
}

export async function renderPageImageData(
  page: PDFPageProxy,
  scale = 1.5,
): Promise<{
  data: Uint8ClampedArray
  width: number
  height: number
  visH: number
}> {
  return enqueueRender(async () => {
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const canvasContext = canvas.getContext('2d', { alpha: false })
    if (!canvasContext) {
      throw new Error('Could not get canvas context')
    }
    canvasContext.fillStyle = '#ffffff'
    canvasContext.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({
      canvasContext,
      canvas,
      viewport,
      intent: 'display',
    }).promise
    const { data, width, height } = canvasContext.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    )
    return { data, width, height, visH: base.height }
  })
}

export async function renderPageToJpegBlob(
  page: PDFPageProxy,
  dpi: number,
  quality = 0.92,
): Promise<Blob> {
  return enqueueRender(async () => {
    const scale = dpi / 72
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const canvasContext = canvas.getContext('2d', { alpha: false })
    if (!canvasContext) {
      throw new Error('Could not get canvas context')
    }
    canvasContext.fillStyle = '#ffffff'
    canvasContext.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({
      canvasContext,
      canvas,
      viewport,
      intent: 'display',
    }).promise
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob)
          else reject(new Error('Could not encode JPEG'))
        },
        'image/jpeg',
        quality,
      )
    })
  })
}

export type PagePreviewImage = {
  url: string
  cssWidth: number
  cssHeight: number
  visH: number
}

const previewCache = new Map<string, Promise<PagePreviewImage>>()

export function getPagePreviewImage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  cssWidth: number,
): Promise<PagePreviewImage> {
  const width = Math.max(1, Math.round(cssWidth / 32) * 32)
  const key = `${pageNumber}:${width}`
  const cached = previewCache.get(key)
  if (cached) return cached

  const pending = (async () => {
    const page = await pdf.getPage(pageNumber)
    const canvas = document.createElement('canvas')
    const rendered = renderPageToCanvas(page, canvas, width)
    const size = await rendered.promise
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (next) => {
          if (next) resolve(next)
          else reject(new Error('Could not encode page preview'))
        },
        'image/jpeg',
        0.82,
      )
    })
    return {
      url: URL.createObjectURL(blob),
      cssWidth: size.cssWidth,
      cssHeight: size.cssHeight,
      visH: size.pdfHeight,
    }
  })()

  previewCache.set(key, pending)
  pending.catch(() => {
    previewCache.delete(key)
  })
  return pending
}

export function clearPreviewImageCache() {
  for (const pending of previewCache.values()) {
    void pending.then((image) => URL.revokeObjectURL(image.url)).catch(() => {})
  }
  previewCache.clear()
}
