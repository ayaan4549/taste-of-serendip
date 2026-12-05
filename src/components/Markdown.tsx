// Tiny, safe markdown renderer for owner-edited pages: paragraphs, **bold**, *italic*, [links](/page), lists and ## headings.
// All text is escaped first, so no HTML from the database can run in the page.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const inline = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Links only to pages on this site (/...) or secure websites (https://...)
    .replace(/\[([^\]]+)\]\((\/(?!\/)[^\s)]*|https:\/\/[^\s)]+)\)/g, (_m, text: string, href: string) =>
      `<a href="${href}"${href.startsWith('/') ? '' : ' target="_blank" rel="noopener noreferrer"'} class="underline">${text}</a>`)

export function renderMarkdown(md: string): string {
  const blocks = md.replace(/\r\n/g, '\n').split(/\n{2,}/)
  return blocks
    .map((b) => {
      const lines = b.split('\n')
      if (lines.every((l) => /^\d+\.\s/.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\.\s/, ''))}</li>`).join('')}</ol>`
      if (lines.every((l) => /^[-*]\s/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^[-*]\s/, ''))}</li>`).join('')}</ul>`
      if (/^##\s/.test(b)) return `<h2>${inline(b.replace(/^##\s/, ''))}</h2>`
      return `<p>${lines.map(inline).join('<br>')}</p>`
    })
    .join('')
}

export function Markdown({ source, className = '' }: { source: string; className?: string }) {
  return <div className={`prose-tos ${className}`} dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}
