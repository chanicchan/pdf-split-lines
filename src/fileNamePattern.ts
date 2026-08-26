export function formatNumberedFileName(pattern: string, n: number): string {
  const trimmed = pattern.trim() || 'page_###.jpeg'
  const hashes = trimmed.match(/#+/)
  if (hashes) {
    return trimmed.replace(/#+/, String(n).padStart(hashes[0].length, '0'))
  }
  const pad = String(n).padStart(3, '0')
  const dot = trimmed.lastIndexOf('.')
  if (dot > 0) {
    return `${trimmed.slice(0, dot)}_${pad}${trimmed.slice(dot)}`
  }
  return `${trimmed}_${pad}.jpeg`
}
