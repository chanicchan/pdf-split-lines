import { useEffect, useRef, useState, type ReactNode } from 'react'
import { loadPdf, renderPageToCanvas, type PDFDocumentProxy } from './pdfjs'

type Props = {
  pdf: PDFDocumentProxy
  pageNumber: number
  children?: (size: {
    width: number
    height: number
    pdfHeight: number
  }) => ReactNode
}

export function PdfPageCanvas({ pdf, pageNumber, children }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<{
    width: number
    height: number
    pdfHeight: number
  } | null>(null)
  const [aspect, setAspect] = useState<string | undefined>(undefined)
  const [visible, setVisible] = useState(false)
  const [loading, setLoading] = useState(true)
  const renderPendingRef = useRef(true)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setVisible(true)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return

    let cancelled = false

    const setPageAspect = async () => {
      const page = await pdf.getPage(pageNumber)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const ratio = `${base.width} / ${base.height}`
      wrap.style.aspectRatio = ratio
      setAspect(ratio)
    }

    void setPageAspect()
    return () => {
      cancelled = true
    }
  }, [pdf, pageNumber])

  useEffect(() => {
    if (!visible) return
    const wrap = wrapRef.current
    if (!wrap) return

    renderPendingRef.current = true
    let cancelled = false
    let lastWidth = 0
    let cancelRender: (() => void) | undefined
    let renderGeneration = 0

    const draw = async () => {
      const canvas = canvasRef.current
      if (!canvas) return
      const page = await pdf.getPage(pageNumber)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const ratio = `${base.width} / ${base.height}`
      wrap.style.aspectRatio = ratio
      setAspect(ratio)
      const cssWidth = Math.max(1, Math.floor(wrap.clientWidth))
      if (cssWidth === lastWidth && !renderPendingRef.current) return

      renderPendingRef.current = true
      setLoading(true)
      cancelRender?.()

      const generation = ++renderGeneration
      const result = renderPageToCanvas(page, canvas, cssWidth)
      cancelRender = result.cancel
      try {
        const next = await result.promise
        if (cancelled || generation !== renderGeneration) return
        lastWidth = cssWidth
        renderPendingRef.current = false
        setSize({
          width: next.cssWidth,
          height: next.cssHeight,
          pdfHeight: next.pdfHeight,
        })
        setLoading(false)
      } catch (err) {
        if (cancelled || generation !== renderGeneration) return
        const name = err instanceof Error ? err.name : ''
        if (name === 'RenderingCancelledException' || name === 'AbortException') {
          requestAnimationFrame(() => {
            if (!cancelled) void draw()
          })
          return
        }
        renderPendingRef.current = false
        setLoading(false)
        throw err
      }
    }

    const observer = new ResizeObserver(() => {
      void draw()
    })
    observer.observe(wrap)
    void draw()

    return () => {
      cancelled = true
      cancelRender?.()
      observer.disconnect()
    }
  }, [pdf, pageNumber, visible])

  return (
    <div className="page-frame" ref={wrapRef} style={aspect ? { aspectRatio: aspect } : undefined}>
      {loading ? (
        <div className="page-loading" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          Loading page {pageNumber}…
        </div>
      ) : null}
      <canvas ref={canvasRef} className={loading ? 'is-pending' : 'is-ready'} />
      {size ? children?.(size) : null}
    </div>
  )
}

export function usePdfFromBytes(bytes: Uint8Array | null) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!bytes) {
      setPdf(null)
      return
    }

    let cancelled = false
    let loaded: PDFDocumentProxy | null = null
    const data = bytes.slice()
    loadPdf(data)
      .then((doc) => {
        loaded = doc
        if (cancelled) {
          void doc.cleanup()
          return
        }
        setPdf(doc)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPdf(null)
          setError(err instanceof Error ? err.message : 'Failed to load PDF')
        }
      })

    return () => {
      cancelled = true
      if (loaded) void loaded.cleanup()
    }
  }, [bytes])

  return { pdf, error }
}
