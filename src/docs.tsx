import { useRoom } from './lib/room-context'
import { createContext, useContext, useEffect, useReducer, useState, type ReactNode } from 'react'
import { FileText, Link2, Plus, X } from 'lucide-react'
import { bus } from './lib/bus'
import {
  DocumentIndex,
  DocumentStore,
  newTab,
  sameTarget,
  tabOps,
  type RoomDocument,
  type DocLink,
} from './lib/documents'
import { DocumentEditor } from './document-editor'
import './docs.css'

const StoreContext = createContext<{ store: DocumentStore } | null>(null)

export function DocumentsProvider({ children, userId }: { children: ReactNode; userId: string }) {
  const { roomId, on, send, status } = useRoom()
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [store] = useState(
    () =>
      new DocumentStore(
        roomId,
        'bb:docs:' + roomId + ':' + userId,
        redraw,
        () => send('docs:changed', {}),
        (update) => send('docs:edit', update),
      ),
  )
  useEffect(() => {
    void store.load()
    for (const id of store.pending) void store.save(id)
    const off = on('docs:changed', () => void store.load())
    const offEdit = on('docs:edit', (update) => store.receive(update))
    return () => {
      off()
      offEdit()
    }
  }, [store, on, status])
  return (
    <DocumentIndex.Provider value={store.docs}>
      <StoreContext.Provider value={{ store }}>{children}</StoreContext.Provider>
    </DocumentIndex.Provider>
  )
}

export function Docs({ active = true }: { active?: boolean }) {
  const { store } = useContext(StoreContext)!

  const [docId, selectDoc] = useState('')
  const [tabId, selectTab] = useState('')
  const [target, setTarget] = useState<DocLink | null>(null)
  const [options, setOptions] = useState<DocLink[] | null>(null)
  const [search, setSearch] = useState('')
  const doc = store.docs.find((d) => d.id === docId) ?? store.docs[0]
  const tab = doc?.tabs.find((t) => t.id === tabId) ?? doc?.tabs[0]
  const open = (id: string) => {
    selectDoc(id)
    selectTab('')
    setOptions(null)
  }
  useEffect(
    () =>
      bus.on('docs:open', ({ id, target }: { id?: string; target?: DocLink }) => {
        if (id) open(id)
        setTarget(target ?? null)
      }),
    [],
  )
  const create = () => {
    const d = {
      id: crypto.randomUUID(),
      revision: 0,
      title: 'Untitled document',
      tabs: [newTab('Overview')],
      links: target ? [target] : [],
    }
    store.edit(d)
    open(d.id)
    setTarget(null)
  }
  const patch = (values: Partial<RoomDocument>) => {
    const current = store.docs.find((d) => d.id === doc?.id)
    if (current) store.edit({ ...current, ...values })
  }
  const patchTab = (values: { html?: string; title?: string }) => {
    if (doc && tab)
      patch({
        tabs: doc.tabs.map((t) => (t.id === tab.id ? { ...t, ...values } : t)),
      })
  }
  const link = (l: DocLink) => {
    if (doc && !doc.links.some((other) => sameTarget(l, other))) patch({ links: [...doc.links, l] })
    setOptions(null)
    setTarget(null)
  }
  const openTarget = (l: DocLink) => {
    bus.emit('nav', l.kind === 'task' ? 'board' : 'canvas')
    if (l.kind === 'task') bus.emit('board:open-card', { taskId: l.id })
    else bus.emit('canvas:open-drawing', l.id)
  }
  return (
    <div className="doc-workspace">
      <aside className="doc-library">
        <header>
          <h2>Documents</h2>
          <button
            className="dv-icon"
            aria-label="New document"
            title="New document"
            onClick={create}
          >
            <Plus size={18} />
          </button>
        </header>
        <div className="doc-file-list">
          {store.docs.map((d) => (
            <button key={d.id} data-active={d.id === doc?.id} onClick={() => open(d.id)}>
              <FileText size={16} />
              <span>{d.title || 'Untitled document'}</span>
            </button>
          ))}
        </div>
      </aside>
      <section className="doc-main">
        {store.loadError && (
          <div className="doc-notice" role="alert">
            {store.loadError}{' '}
            <button className="dv-btn" onClick={() => void store.load()}>
              Retry loading
            </button>
          </div>
        )}
        {target && (
          <div className="doc-notice">
            Link “{target.label}” to {doc ? 'the selected document' : 'a new document'}.
            {doc && (
              <button className="dv-btn" onClick={() => link(target)}>
                Link here
              </button>
            )}
            <button className="dv-btn" onClick={create}>
              New document
            </button>
            <button className="dv-icon" aria-label="Cancel linking" onClick={() => setTarget(null)}>
              <X size={16} />
            </button>
          </div>
        )}
        {doc && tab ? (
          <>
            <header className="doc-heading">
              <input
                aria-label="Document title"
                maxLength={160}
                placeholder="Untitled document"
                value={doc.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
              <span aria-live="polite">
                {store.errors.has(doc.id)
                  ? 'Unsaved'
                  : store.pending.has(doc.id)
                    ? 'Saving…'
                    : 'Saved'}
              </span>
              <button
                className="dv-btn"
                onClick={() => {
                  if (options) return setOptions(null)
                  setSearch('')
                  bus.emit('docs:list-targets', (items: DocLink[]) => setOptions(items))
                }}
              >
                <Link2 size={14} />
                Link item
              </button>
            </header>
            {store.errors.has(doc.id) && (
              <div className="doc-notice" role="alert">
                {store.errors.get(doc.id)}
                <button className="dv-btn" onClick={() => void store.save(doc.id)}>
                  Retry
                </button>
                <button className="dv-btn" onClick={async () => open(await store.recover(doc.id))}>
                  Save a copy
                </button>
              </div>
            )}
            {options && (
              <div className="doc-picker">
                <input
                  className="dv-input"
                  autoFocus
                  aria-label="Find a task or drawing"
                  placeholder="Find a task or drawing…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {options
                  .filter((l) =>
                    (l.kind + ' ' + l.label).toLowerCase().includes(search.toLowerCase()),
                  )
                  .map((l) => (
                    <button className="dv-btn" key={l.kind + l.id} onClick={() => link(l)}>
                      {l.kind === 'task' ? 'Board' : 'Canvas'} · {l.label}
                    </button>
                  ))}
                {!options.length && <span>No tasks or drawings in this room yet.</span>}
              </div>
            )}
            {!!doc.links.length && (
              <div className="doc-linked">
                {doc.links.map((l) => (
                  <div key={l.kind + l.id}>
                    <button onClick={() => openTarget(l)}>
                      {l.kind === 'task' ? 'Board' : 'Canvas'} · {l.label}
                    </button>
                    <button
                      aria-label={'Unlink ' + l.label}
                      onClick={() =>
                        patch({
                          links: doc.links.filter((other) => !sameTarget(l, other)),
                        })
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="doc-tabs" role="tablist" aria-label="Document sections">
              {doc.tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={t.id === tab.id}
                  onClick={() => selectTab(t.id)}
                >
                  {t.title || 'Untitled tab'}
                </button>
              ))}
              <button
                disabled={doc.tabs.length >= 100}
                aria-label="Add document tab"
                title="Add document tab"
                onClick={() => {
                  const next = newTab('Tab ' + (doc.tabs.length + 1))
                  patch({ tabs: [...doc.tabs, next] })
                  selectTab(next.id)
                }}
              >
                <Plus size={15} />
              </button>
            </div>
            <div className="doc-section-heading">
              <input
                aria-label="Tab title"
                placeholder="Untitled tab"
                maxLength={120}
                value={tab.title}
                onChange={(e) => patchTab({ title: e.target.value })}
              />
            </div>
            <DocumentEditor
              key={doc.id + tab.id}
              html={tab.html}
              ops={tabOps(tab)}
              section={doc.id + '/' + tab.id}
              active={active}
              change={(html) => store.write(doc.id, tab.id, html, tabOps(tab))}
            />
          </>
        ) : (
          <div className="doc-empty">
            <FileText size={36} />
            <h2>
              {store.loaded
                ? 'Your room documents'
                : store.loadError
                  ? 'Documents unavailable'
                  : 'Loading documents…'}
            </h2>
            {store.loaded && (
              <button className="dv-btn primary" onClick={create}>
                <Plus size={16} aria-hidden="true" />
                Create document
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
