import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { getPagePreviewImage, type PDFDocumentProxy } from './pdfjs'

export type PreviewSlice = {
  id: number
  sourcePage: number
  visTop: number
  visBottom: number
  visH: number
  visW: number
}

type Props = {
  pdf: PDFDocumentProxy
  slices: PreviewSlice[]
  removed: Set<number>
  headerText: string
  onRemove: (id: number) => void
}

export function PreviewPages({
  pdf,
  slices,
  removed,
  headerText,
  onRemove,
}: Props) {
  const visibleSlices = slices.filter((slice) => !removed.has(slice.id))

  return (
    <div className="pages">
      {visibleSlices.map((slice, index) => (
        <section className="page-block" key={slice.id}>
          <div className="page-label-row">
            <div className="page-label">Split page {index + 1}</div>
            <button type="button" onClick={() => onRemove(slice.id)}>
              Delete page
            </button>
          </div>
          <SlicePreview pdf={pdf} slice={slice} headerText={headerText} />
        </section>
      ))}
    </div>
  )
}

function SlicePreview({
  pdf,
  slice,
  headerText,
}: {
  pdf: PDFDocumentProxy
  slice: PreviewSlice
  headerText: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const sliceRatio = (slice.visTop - slice.visBottom) / slice.visH
  const offsetRatio = (slice.visH - slice.visTop) / slice.visH

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setVisible(true)
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    const wrap = wrapRef.current
    if (!wrap) return
    let cancelled = false

    const load = async () => {
      setLoading(true)
      const cssWidth = Math.max(1, Math.floor(wrap.clientWidth))
      const next = await getPagePreviewImage(pdf, slice.sourcePage + 1, cssWidth)
      if (cancelled) return
      setImageUrl(next.url)
      setLoading(false)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [pdf, slice.sourcePage, visible])

  return (
    <div
      className="page-frame slice-frame"
      ref={wrapRef}
      style={{
        aspectRatio: `${slice.visW} / ${slice.visTop - slice.visBottom}`,
        '--vis-w': slice.visW,
        '--slice-h': slice.visTop - slice.visBottom,
      } as CSSProperties}
    >
      {loading || !imageUrl ? (
        <div className="page-loading" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          Loading split page…
        </div>
      ) : (
        <div className="slice-window">
          <img
            className="slice-image"
            src={imageUrl}
            alt=""
            style={{
              top: `${-offsetRatio * (1 / sliceRatio) * 100}%`,
              height: `${(1 / sliceRatio) * 100}%`,
            }}
          />
          {headerText.trim() ? (
            <div className="slice-header">{headerText.trim()}</div>
          ) : null}
        </div>
      )}
    </div>
  )
}
