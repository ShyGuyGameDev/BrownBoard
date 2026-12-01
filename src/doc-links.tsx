import { useContext, useState } from 'react'
import { FileText, Link2, X } from 'lucide-react'
import { bus } from './lib/bus'
import { DocumentIndex, sameTarget, type DocLink } from './lib/documents'

export function DocumentLinks({
  target,
  onLeave,
  compact = false,
}: {
  target: DocLink
  onLeave?: () => void
  compact?: boolean
}) {
  const docs = useContext(DocumentIndex)
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const linked = docs.filter((d) => d.links.some((l) => sameTarget(l, target)))
  const choices = docs.filter(
    (d) =>
      !linked.includes(d) &&
      (d.title || 'Untitled document').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function open(id: string) {
    onLeave?.()
    bus.emit('nav', 'docs')
    bus.emit('docs:open', { id })
  }
  if (compact && !linked.length) return null
  return (
    <div className={compact ? 'doc-card-badges' : 'doc-backlinks'}>
      {linked.map((d) => (
        <button
          className={compact ? 'doc-card-badge' : 'dv-btn'}
          key={d.id}
          title={'Open document · ' + (d.title || 'Untitled document')}
          onClick={() => open(d.id)}
        >
          <FileText size={14} />
          <span>{d.title || 'Untitled document'}</span>
        </button>
      ))}
      {!compact && (
        <button
          className="dv-btn"
          aria-expanded={picking}
          onClick={() => {
            setPicking(!picking)
            setQuery('')
          }}
        >
          <Link2 size={14} />
          Link document
        </button>
      )}
      {picking && (
        <div
          className="doc-inline-picker"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setPicking(false)
            }
          }}
        >
          <div>
            <input
              className="dv-input"
              autoFocus
              aria-label="Find document"
              placeholder="Find document…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              className="dv-iconbtn"
              aria-label="Close document picker"
              onClick={() => setPicking(false)}
            >
              <X size={14} />
            </button>
          </div>
          {choices.map((d) => (
            <button
              key={d.id}
              className="dv-menu-item"
              onClick={() => {
                bus.emit('docs:attach', { id: d.id, target })
                setPicking(false)
              }}
            >
              <FileText size={14} />
              {d.title || 'Untitled document'}
            </button>
          ))}
          {!choices.length && <span>No matching documents</span>}
          <button
            className="dv-btn"
            onClick={() => {
              onLeave?.()
              bus.emit('nav', 'docs')
              bus.emit('docs:create-linked', target)
              setPicking(false)
            }}
          >
            Create linked document
          </button>
        </div>
      )}
    </div>
  )
}
