import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { Docs, DocumentsProvider } from './docs'
import { DocumentLinks } from './doc-links'
import { DocumentStore, cleanDocumentHtml, newTab, type RoomDocument } from './lib/documents'
import { RoomContext, type RoomContextValue } from './lib/room-context'
import { bus } from './lib/bus'

const rows = new Map<string, RoomDocument & { room_id: string }>()
vi.mock('./lib/supabase', () => ({
  supabase: {
    from: () => {
      const filters = new Map<string, unknown>()
      let patch: Partial<RoomDocument & { room_id: string }>
      const query = {
        select: () => query,
        eq: (k: string, v: unknown) => {
          filters.set(k, v)
          return query
        },
        order: async () => ({
          data: [...rows.values()].filter((row) => row.room_id === filters.get('room_id')),
        }),
        insert: (value: typeof patch) => {
          patch = value
          return query
        },
        update: (value: typeof patch) => {
          patch = value
          return query
        },
        maybeSingle: async () => {
          if (!patch) return { data: rows.get(String(filters.get('id'))) ?? null }
          const id = patch.id ?? String(filters.get('id'))
          const old = rows.get(id)
          if (
            !patch.id &&
            (!old ||
              old.revision !== filters.get('revision') ||
              old.room_id !== filters.get('room_id'))
          )
            return { data: null }
          rows.set(id, { ...old, ...patch } as RoomDocument & { room_id: string })
          return { data: { id } }
        },
      }
      return query
    },
  },
}))

beforeEach(() => {
  rows.clear()
  window.sessionStorage.clear()
  vi.stubGlobal('sessionStorage', window.sessionStorage)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

it('keeps the supported formatting and removes attributes and embedded content', () => {
  expect(
    cleanDocumentHtml(
      '<h2 style="color:red">A</h2><ul><li><b>B</b></li></ul><table><tr><td>C</td></tr></table><iframe></iframe>',
    ),
  ).toBe('<h2>A</h2><ul><li><b>B</b></li></ul><table><tbody><tr><td>C</td></tr></tbody></table>')
})

it('retains a conflicting draft across reload and saves it separately', async () => {
  const store = new DocumentStore('room', 'test', vi.fn(), vi.fn())
  const d = { id: 'one', revision: 0, title: 'Original', tabs: [newTab('First')], links: [] }
  store.edit(d)
  await store.save(d.id)
  const other = new DocumentStore('room', 'other', vi.fn(), vi.fn())
  await other.load()
  other.edit({ ...other.docs[0], title: 'Teammate' })
  await other.save(d.id)
  store.edit({ ...store.docs[0], title: 'My draft' })
  await store.save(d.id)
  expect(store.errors.has(d.id)).toBe(true)
  const reload = new DocumentStore('room', 'test', vi.fn(), vi.fn())
  await reload.load()
  expect(reload.docs[0].title).toBe('My draft')
  const copy = await reload.recover(d.id)
  expect(rows.get(copy)?.title).toBe('My draft (copy)')
  expect(rows.get(d.id)?.title).toBe('Teammate')
})

it('keeps tab content and bidirectional links when a room reopens', async () => {
  const mount = document.createElement('div')
  document.body.append(mount)
  const root = createRoot(mount)
  const room = {
    roomId: 'room',
    status: 'live',
    me: { id: 'user', name: 'User', color: '#6677cc' },
    peers: [],
    send: vi.fn(),
    on: () => () => {},
  } as unknown as RoomContextValue
  const task = { kind: 'task' as const, id: 't', label: 'Write spec' }
  const drawing = { kind: 'drawing' as const, id: 'd', label: 'Sketch' }
  const opened = vi.fn()
  const off = bus.on('docs:list-targets', (reply: (items: (typeof drawing)[]) => void) =>
    reply([drawing]),
  )
  const offDraw = bus.on('canvas:open-drawing', opened)
  const render = () =>
    act(async () =>
      root.render(
        <RoomContext.Provider value={room}>
          <DocumentsProvider userId="user">
            <Docs />
            <DocumentLinks target={task} />
            <DocumentLinks compact target={task} />
          </DocumentsProvider>
        </RoomContext.Provider>,
      ),
    )
  const click = async (label: string) => {
    const el = [...mount.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === label || b.textContent === label,
    )
    expect(el, label).toBeDefined()
    await act(async () => el!.click())
  }
  try {
    await render()
    await click('Create document')
    const body = mount.querySelector<HTMLElement>('[contenteditable]')!
    await act(async () => {
      body.innerHTML = '<h2>Release</h2><ul><li>Review</li></ul>'
      body.dispatchEvent(new Event('input', { bubbles: true }))
    })
    window.getSelection()?.collapse(body.querySelector('h2')!.firstChild, 7)
    await act(async () => {
      body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    })
    expect(body.querySelector('h2 + p')).toBeTruthy()
    expect(window.getSelection()?.anchorNode?.nodeName).toBe('P')
    await click('Add document tab')
    expect(mount.querySelector('[contenteditable]')?.textContent).toBe('')
    await click('Overview')
    expect(mount.querySelector('h2:last-child, h2')).toBeTruthy()
    await click('Link document')
    await act(async () =>
      mount.querySelector<HTMLButtonElement>('.doc-inline-picker .dv-menu-item')!.click(),
    )
    expect(mount.querySelector('.doc-card-badge')?.textContent).toBe('Untitled document')
    await click('Link drawing')
    await click('Canvas · Sketch')
    await click('Canvas · Sketch')
    expect(opened).toHaveBeenCalledWith('d')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 750))
    })
    await act(async () => root.render(null))
    await render()
    expect(mount.querySelector('[contenteditable] h2')?.textContent).toBe('Release')
    expect(mount.querySelector('[contenteditable] li')?.textContent).toBe('Review')
    expect(mount.querySelector('.doc-backlinks')?.textContent).toContain('Untitled document')
    expect(mount.querySelector('.doc-tabs')?.textContent).toContain('Tab 2')
  } finally {
    off()
    offDraw()
    await act(async () => root.unmount())
    mount.remove()
  }
})

it('streams typing before autosave and merges simultaneous edits after a missed broadcast', async () => {
  const emitA = vi.fn(),
    emitB = vi.fn()
  const a = new DocumentStore('room', 'A', vi.fn(), vi.fn(), emitA)
  const b = new DocumentStore('room', 'B', vi.fn(), vi.fn(), emitB)
  const tab = { ...newTab('Notes'), html: '<p>Team plan</p>' }
  a.edit({ id: 'live', revision: 0, title: 'Brief', links: [], tabs: [tab] })
  await a.save('live')
  await b.load()
  a.write('live', tab.id, '<p>Our Team plan</p>')
  b.receive(emitA.mock.lastCall![0])
  expect(b.docs[0].tabs[0].html).toBe('<p>Our Team plan</p>')
  expect(rows.get('live')?.tabs[0].html).toBe('<p>Team plan</p>')
  // B formats while A types. Each client saves before hearing the other's operation.
  b.write('live', tab.id, '<h1>Our Team plan</h1>')
  a.write('live', tab.id, '<p>Our Team launch plan</p>')
  await a.save('live')
  await b.save('live')
  await a.load()
  expect(a.docs[0].tabs[0].html).toBe('<h1>Our Team launch plan</h1>')
  expect(b.docs[0].tabs[0].html).toBe(a.docs[0].tabs[0].html)
  expect(b.pending.size).toBe(0)
  a.receive(emitB.mock.lastCall![0])
  expect(a.docs[0].tabs[0].html).toBe(rows.get('live')?.tabs[0].html)
})

it('shows another editor’s text and named caret before saving, then hides the caret on exit', async () => {
  const tab = newTab('Overview')
  rows.set('doc', {
    id: 'doc',
    room_id: 'room',
    revision: 1,
    title: 'Shared',
    tabs: [tab],
    links: [],
  })
  const peers = ['Ada', 'Sam'].map((id) => ({ id, name: id, color: '#6655aa' }))
  const handlers = peers.map(() => new Map<string, Set<(data: unknown) => void>>())
  const rooms = peers.map(
    (me, i) =>
      ({
        roomId: 'room',
        status: 'live',
        me,
        peers: [peers[1 - i]],
        send: (event: string, data: unknown) =>
          handlers[1 - i].get(event)?.forEach((fn) => fn(data)),
        on: (event: string, fn: (data: unknown) => void) => {
          if (!handlers[i].has(event)) handlers[i].set(event, new Set())
          handlers[i].get(event)!.add(fn)
          return () => handlers[i].get(event)!.delete(fn)
        },
      }) as unknown as RoomContextValue,
  )
  const mount = document.createElement('div')
  document.body.append(mount)
  const root = createRoot(mount)
  // jsdom has no layout. Give rendered cursor ranges a visible line box.
  const original = Range.prototype.getBoundingClientRect
  Range.prototype.getBoundingClientRect = () => new DOMRect(18, 12, 0, 20)
  const render = (active: boolean) =>
    act(async () =>
      root.render(
        rooms.map((room, i) => (
          <RoomContext.Provider key={i} value={room}>
            <DocumentsProvider userId={room.me.id}>
              <Docs active={i === 1 || active} />
            </DocumentsProvider>
          </RoomContext.Provider>
        )),
      ),
    )
  try {
    await render(true)
    const [a, b] = mount.querySelectorAll<HTMLElement>('[contenteditable]')
    await act(async () => {
      a.tabIndex = 0
      a.focus()
      a.textContent = 'Writing together'
      window.getSelection()!.collapse(a.firstChild!, 7)
      a.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(b.textContent).toBe('Writing together')
    expect(rows.get('doc')!.tabs[0].html).toBe('')
    await act(async () => {
      document.dispatchEvent(new Event('selectionchange'))
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(b.parentElement!.querySelector('.doc-remote-cursor')?.textContent).toBe('Ada')
    await render(false)
    expect(b.parentElement!.querySelector('.doc-remote-cursor')).toBeNull()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    expect(rows.get('doc')!.tabs[0].html).toBe('Writing together')
  } finally {
    await act(async () => root.unmount())
    Range.prototype.getBoundingClientRect = original
    mount.remove()
  }
})
