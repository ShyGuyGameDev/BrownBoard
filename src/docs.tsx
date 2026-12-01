import { useRoom } from './lib/room-context'
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { FileText, ListTodo, PenTool, Pencil, Plus, X } from 'lucide-react'
import { bus, toast } from './lib/bus'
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
    const attach = bus.on('docs:attach', ({ id, target }: { id: string; target: DocLink }) => {
      const doc = store.docs.find((d) => d.id === id)
      if (doc && !doc.links.some((l) => sameTarget(l, target)))
        store.edit({ ...doc, links: [...doc.links, target] })
    })
    const follow = bus.on('docs:follow-pin', (id: string) => {
      const doc = store.docs.find((d) => d.links.some((l) => l.kind === 'drawing' && l.id === id))
      if (!doc) return toast('This pin has no linked document.')
      bus.emit('nav', 'docs')
      bus.emit('docs:open', { id: doc.id })
    })
    return () => {
      attach()
      follow()
      off()
      offEdit()
    }
  }, [store, on, status])
  return (
    <DocumentIndex.Provider value={store.index}>
      <StoreContext.Provider value={{ store }}>{children}</StoreContext.Provider>
    </DocumentIndex.Provider>
  )
}

export function Docs({ active = true }: { active?: boolean }) {
  const { store } = useContext(StoreContext)!

  const titleInput = useRef<HTMLInputElement>(null)
  const [docId, selectDoc] = useState('')
  const [sections, setSections] = useState<Record<string, string>>({})
  const [renamingTab, setRenamingTab] = useState(false)
  const [kind, setKind] = useState<DocLink['kind']>('task')
  const [options, setOptions] = useState<DocLink[] | null>(null)
  const [search, setSearch] = useState('')
  const doc = store.docs.find((d) => d.id === docId) ?? store.docs[0]
  const tab = doc?.tabs.find((t) => t.id === sections[doc.id]) ?? doc?.tabs[0]
  const selectTab = (id: string) => {
    if (doc) setSections((prev) => ({ ...prev, [doc.id]: id }))
  }
  const open = useCallback((id: string) => {
    selectDoc(id)
    setOptions(null)
    setRenamingTab(false)
  }, [])
  const create = useCallback(
    (target?: DocLink) => {
      const d = {
        id: crypto.randomUUID(),
        revision: 0,
        title: 'Untitled document',
        tabs: [newTab('Overview')],
        links: target ? [target] : [],
      }
      store.edit(d)
      open(d.id)
      requestAnimationFrame(() => {
        const input = titleInput.current
        input?.focus()
        input?.select()
      })
    },
    [store, open],
  )
  useEffect(() => {
    const off = bus.on('docs:open', ({ id }: { id: string }) => open(id))
    const newLinked = bus.on('docs:create-linked', (target: DocLink) => create(target))
    return () => {
      off()
      newLinked()
    }
  }, [create, open])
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
            className="dv-iconbtn"
            aria-label="New document"
            title="New document"
            onClick={() => create()}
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
        {doc && tab ? (
          <>
            <header className="doc-heading">
              <input
                ref={titleInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget
                      .closest('.doc-main')
                      ?.querySelector<HTMLElement>('[contenteditable]')
                      ?.focus()
                  }
                }}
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
              <div className="doc-actions">
                <button
                  className="dv-btn"
                  onClick={() => {
                    bus.emit('nav', 'canvas')
                    bus.emit('canvas:pin-document', {
                      title: doc.title || 'Untitled document',
                      links: doc.links,
                      done: (target: DocLink) => bus.emit('docs:attach', { id: doc.id, target }),
                    })
                  }}
                >
                  <PenTool size={15} />
                  {doc.links.some((l) => l.pin) ? 'Show on canvas' : 'Pin to canvas'}
                </button>
                {(['task', 'drawing'] as const).map((k) => (
                  <button
                    key={k}
                    className="dv-btn"
                    aria-expanded={!!options && kind === k}
                    onClick={() => {
                      if (options && kind === k) return setOptions(null)
                      setSearch('')
                      setKind(k)
                      bus.emit('docs:list-targets', (items: DocLink[]) =>
                        setOptions(
                          items.filter(
                            (l) => l.kind === k && !doc.links.some((other) => sameTarget(l, other)),
                          ),
                        ),
                      )
                    }}
                  >
                    {k === 'task' ? <ListTodo size={15} /> : <PenTool size={15} />}Link {k}
                  </button>
                ))}
              </div>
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
              <div
                className="doc-picker"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOptions(null)
                }}
              >
                <input
                  className="dv-input"
                  autoFocus
                  aria-label={kind === 'task' ? 'Find a task' : 'Find a drawing'}
                  placeholder={kind === 'task' ? 'Search tasks…' : 'Search drawings…'}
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
                {!options.some((l) =>
                  (l.kind + ' ' + l.label).toLowerCase().includes(search.toLowerCase()),
                ) && (
                  <span>
                    No matching {kind === 'task' ? 'tasks' : 'drawings'} available to link.
                  </span>
                )}
                <button className="dv-btn" onClick={() => setOptions(null)}>
                  Close
                </button>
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
                  onClick={() => {
                    selectTab(t.id)
                    setRenamingTab(false)
                  }}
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
              <button
                aria-label="Rename selected tab"
                title="Rename selected tab"
                onClick={() => setRenamingTab(true)}
              >
                <Pencil size={14} />
              </button>
            </div>
            {renamingTab && (
              <div className="doc-section-heading">
                <input
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  aria-label="Tab title"
                  placeholder="Untitled tab"
                  maxLength={120}
                  value={tab.title}
                  onChange={(e) => patchTab({ title: e.target.value })}
                  onBlur={() => setRenamingTab(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') setRenamingTab(false)
                  }}
                />
              </div>
            )}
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
              <button className="dv-btn primary" onClick={() => create()}>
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
