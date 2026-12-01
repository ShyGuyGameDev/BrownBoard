import { baseOps, editSequence, opSchema, renderOps, unionOps, type TextOp } from './doc-sequence'
import { createContext } from 'react'
import { z } from 'zod'
import { supabase } from './supabase'

const linkSchema = z.object({
  kind: z.enum(['task', 'drawing']),
  pin: z.boolean().optional(),
  id: z.string(),
  label: z.string(),
})
const schema = z.object({
  id: z.string(),
  title: z.string(),
  revision: z.number().int().nonnegative(),
  tabs: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        html: z.string(),
        ops: z.array(opSchema).optional(),
      }),
    )
    .min(1),
  links: z.array(linkSchema),
})
export type RoomDocument = z.infer<typeof schema>
export type DocLink = z.infer<typeof linkSchema>
export const newTab = (title: string) => ({
  id: crypto.randomUUID(),
  title,
  html: '',
})
export const sameTarget = (a: DocLink, b: DocLink) => a.kind === b.kind && a.id === b.id
type DocumentSummary = Pick<RoomDocument, 'id' | 'title' | 'links'>
export const DocumentIndex = createContext<DocumentSummary[]>([])

// An inert template plus a formatting-only allowlist keeps the saved rich text portable.
// Copy only text and known HTML elements. Never copy attributes, URLs or embedded content.
export function cleanDocumentHtml(html: string) {
  const template = document.createElement('template')
  template.innerHTML = html
  const allowed = new Set(
    'P DIV BR B STRONG I EM U S STRIKE H1 H2 H3 BLOCKQUOTE UL OL LI TABLE THEAD TBODY TR TH TD HR PRE CODE'.split(
      ' ',
    ),
  )
  const copy = (source: Node, parent: Node) => {
    if (source.nodeType === Node.TEXT_NODE)
      parent.appendChild(document.createTextNode(source.textContent ?? ''))
    if (source.nodeType !== Node.ELEMENT_NODE) return
    const el = source as Element
    if (
      el.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      ['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT'].includes(el.tagName)
    )
      return
    const dest = allowed.has(el.tagName)
      ? parent.appendChild(document.createElement(el.tagName.toLowerCase()))
      : parent
    el.childNodes.forEach((child) => copy(child, dest))
  }
  const out = document.createElement('div')
  template.content.childNodes.forEach((child) => copy(child, out))
  return out.innerHTML
}

type DocTab = RoomDocument['tabs'][number]
export const tabOps = (tab: DocTab) => tab.ops ?? baseOps(tab.html)
const combineContent = (tab: DocTab, ops: TextOp[]): DocTab => {
  const merged = unionOps(tabOps(tab), ops)
  return { ...tab, ops: merged, html: renderOps(merged) }
}
export const liveEditSchema = z.object({
  docId: z.string(),
  tabId: z.string(),
  ops: z.array(opSchema),
})
type LiveEdit = z.infer<typeof liveEditSchema>

export class DocumentStore {
  docs: RoomDocument[] = []
  private summaries: DocumentSummary[] = []
  get index() {
    if (
      this.summaries.length !== this.docs.length ||
      this.docs.some((d, i) => {
        const prev = this.summaries[i]
        return d.id !== prev.id || d.title !== prev.title || d.links !== prev.links
      })
    )
      this.summaries = this.docs.map(({ id, title, links }) => ({ id, title, links }))
    return this.summaries
  }
  pending = new Set<string>()
  errors = new Map<string, string>()
  loadError = ''
  loaded = false
  private originals = new Map<string, RoomDocument>()
  private running = new Set<string>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private generation = 0
  private room: string
  private key: string
  private notify: () => void
  private broadcast: () => void
  private sendEdit: (update: LiveEdit) => void
  constructor(
    room: string,
    key: string,
    notify: () => void,
    broadcast: () => void,
    sendEdit: (update: LiveEdit) => void = () => {},
  ) {
    this.sendEdit = sendEdit
    this.room = room
    this.key = key
    this.notify = notify
    this.broadcast = broadcast
    try {
      const raw = JSON.parse(sessionStorage.getItem(key) || '[]')
      if (Array.isArray(raw)) this.docs = schema.array().parse(raw)
      else {
        this.docs = schema.array().parse(raw.drafts)
        this.originals = new Map(
          schema
            .array()
            .parse(raw.originals)
            .map((d) => [d.id, d]),
        )
      }
      this.docs.forEach((doc) => this.pending.add(doc.id))
    } catch {
      /* Storage is optional. Server saves still work. */
    }
  }

  async load() {
    const generation = ++this.generation
    const { data, error } = await supabase
      .from('room_documents')
      .select('*')
      .eq('room_id', this.room)
      .order('created_at')
    if (generation !== this.generation) return
    const result = schema.array().safeParse(data)
    if (error || !result.success)
      this.loadError = error?.message || 'Could not read the room documents.'
    else {
      // Keep edits (and writes acknowledged while this read was in flight).
      const remote = new Map(result.data.map((d) => [d.id, d]))
      for (const d of this.docs) {
        if (this.pending.has(d.id) || d.revision > (remote.get(d.id)?.revision ?? -1))
          remote.set(d.id, d)
      }
      this.docs = [...remote.values()].map((server) => {
        const local = this.docs.find((d) => d.id === server.id)
        if (!local || local === server) return server
        return {
          ...server,
          tabs: server.tabs.map((t) => {
            const current = local.tabs.find((item) => item.id === t.id)
            return current?.ops ? combineContent(t, current.ops) : t
          }),
        }
      })
      this.loadError = ''
      this.loaded = true
    }
    this.notify()
  }

  private changed() {
    try {
      const drafts = this.docs.filter((d) => this.pending.has(d.id))
      if (drafts.length)
        sessionStorage.setItem(
          this.key,
          JSON.stringify({
            drafts,
            originals: drafts.flatMap((d) => this.originals.get(d.id) ?? []),
          }),
        )
      else sessionStorage.removeItem(this.key)
    } catch {
      /* The in-memory draft remains available. */
    }
    this.notify()
  }

  edit(d: RoomDocument) {
    const original = this.docs.find((v) => v.id === d.id)
    if (original && !this.pending.has(d.id)) this.originals.set(d.id, original)
    if (original) this.docs = this.docs.map((v) => (v.id === d.id ? d : v))
    else this.docs = [...this.docs, d]
    this.pending.add(d.id)
    this.errors.delete(d.id)
    if (!this.timers.has(d.id))
      this.timers.set(
        d.id,
        setTimeout(() => void this.save(d.id), 650),
      )
    this.changed()
  }

  write(docId: string, tabId: string, html: string, basis?: TextOp[]) {
    const doc = this.docs.find((d) => d.id === docId)
    const tab = doc?.tabs.find((t) => t.id === tabId)
    if (!doc || !tab) return
    const changes = editSequence(basis ?? tabOps(tab), html)
    if (!changes.length) return
    this.edit({ ...doc, tabs: doc.tabs.map((t) => (t === tab ? combineContent(t, changes) : t)) })
    this.sendEdit({ docId, tabId, ops: changes })
  }

  receive(payload: unknown) {
    const result = liveEditSchema.safeParse(payload)
    if (!result.success) return
    const { docId, tabId, ops } = result.data
    const doc = this.docs.find((d) => d.id === docId)
    const tab = doc?.tabs.find((t) => t.id === tabId)
    if (!doc || !tab || ops.every((op) => tab.ops?.some((o) => o.id === op.id))) return
    this.docs = this.docs.map((d) =>
      d !== doc
        ? d
        : { ...doc, tabs: doc.tabs.map((t) => (t !== tab ? t : combineContent(t, ops))) },
    )
    this.notify()
  }

  // Rebase local changes onto a committed revision before retrying a conditional save.
  private merge(latest: RoomDocument, local: RoomDocument) {
    const base = this.originals.get(local.id)
    const title = local.title === base?.title ? latest.title : local.title
    const tabs = new Map(latest.tabs.map((t) => [t.id, t]))
    for (const t of local.tabs) {
      const remote = tabs.get(t.id)
      if (!remote) tabs.set(t.id, t)
      else {
        const merged = combineContent(remote, tabOps(t))
        if (t.title !== base?.tabs.find((b) => b.id === t.id)?.title) merged.title = t.title
        tabs.set(t.id, merged)
      }
    }
    const links = latest.links.filter(
      (l) =>
        !base?.links.some((b) => sameTarget(b, l)) || local.links.some((b) => sameTarget(b, l)),
    )
    for (const l of local.links)
      if (!links.some((b) => sameTarget(b, l)) && !base?.links.some((b) => sameTarget(b, l)))
        links.push(l)
    return { ...local, title, revision: latest.revision, tabs: [...tabs.values()], links }
  }

  async save(id: string) {
    if (this.running.has(id) || !this.pending.has(id)) return
    const doc = this.docs.find((d) => d.id === id)!
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.errors.delete(id)
    this.running.add(id)
    const patch = {
      title: doc.title,
      tabs: doc.tabs,
      links: doc.links,
      revision: doc.revision + 1,
    }
    try {
      const query = doc.revision
        ? supabase
            .from('room_documents')
            .update(patch)
            .eq('room_id', this.room)
            .eq('id', id)
            .eq('revision', doc.revision)
        : supabase.from('room_documents').insert({ ...patch, room_id: this.room, id })
      const { data, error } = await query.select('id').maybeSingle()
      if (error) throw Error(error.message)
      if (!data) {
        const result = await supabase
          .from('room_documents')
          .select('*')
          .eq('room_id', this.room)
          .eq('id', id)
          .maybeSingle()
        const remote = schema.safeParse(result.data)
        if (!remote.success || remote.data.revision <= doc.revision)
          throw Error(result.error?.message || 'Could not merge the latest document.')
        const current = this.docs.find((d) => d.id === id)!
        const base = this.originals.get(id)
        if (
          base &&
          base.title !== current.title &&
          base.title !== remote.data.title &&
          current.title !== remote.data.title
        )
          throw Error('Two people renamed this document. Keep your version as a copy.')
        this.docs = this.docs.map((d) => (d.id === id ? this.merge(remote.data, current) : d))
        this.originals.set(id, remote.data)
      } else {
        const current = this.docs.find((d) => d.id === id)!
        this.docs = this.docs.map((d) => (d.id === id ? { ...d, revision: patch.revision } : d))
        if (current === doc) this.pending.delete(id)
        this.errors.delete(id)
        this.originals.set(id, { ...doc, revision: patch.revision })
        this.broadcast()
      }
    } catch (e) {
      this.errors.set(id, e instanceof Error ? e.message : 'Save failed')
    } finally {
      this.running.delete(id)
      this.changed()
    }
    if (!this.errors.has(id) && this.pending.has(id)) await this.save(id)
  }

  async recover(id: string) {
    const original = this.docs.find((d) => d.id === id)!
    const copy = {
      ...original,
      id: crypto.randomUUID(),
      revision: 0,
      title: (original.title.slice(0, 145) || 'Untitled') + ' (copy)',
    }
    this.edit(copy)
    await this.save(copy.id)
    if (!this.pending.has(copy.id) && this.docs.find((d) => d.id === id) === original) {
      this.pending.delete(id)
      this.errors.delete(id)
      this.docs = this.docs.filter((d) => d.id !== id)
      this.changed()
      await this.load()
    }
    return copy.id
  }
}
