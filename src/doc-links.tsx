import { useContext } from 'react'
import { FileText, Link2 } from 'lucide-react'
import { bus } from './lib/bus'
import { DocumentIndex, sameTarget, type DocLink } from './lib/documents'

export function DocumentLinks({ target, onLeave }: { target: DocLink; onLeave?: () => void }) {
  const docs = useContext(DocumentIndex)
  const open = (id?: string) => {
    onLeave?.()
    bus.emit('nav', 'docs')
    bus.emit('docs:open', id ? { id } : { target })
  }
  return (
    <div className="doc-backlinks">
      {docs
        .filter((d) => d.links.some((l) => sameTarget(l, target)))
        .map((d) => (
          <button className="dv-btn" key={d.id} onClick={() => open(d.id)}>
            <FileText size={14} />
            {d.title || 'Untitled document'}
          </button>
        ))}
      <button className="dv-btn" onClick={() => open()}>
        <Link2 size={14} />
        Link document
      </button>
    </div>
  )
}
