import { supabase } from './supabase'
import type { DoneRule } from './options'
import type { ProgressCard, ProgressEvent, ProgressPerson } from './progress'

/**
 * The owner's Stats page: what room_stats returns (see 20261203_owner_controls_and_stats.sql),
 * read safely, and the series its charts draw. Everything here is pure except loadRoomStats.
 */

export interface StatsTask {
  id: string
  title: string
  list: string
  listArchived: boolean
  createdAt: string
  archivedAt: string | null
  memberIds: string[]
  dueDate: string | null
  done: boolean
  /** When it was last marked done (its creation, for cards made already done). */
  doneAt: string | null
}

export interface StatsPerson extends ProgressPerson {
  /** In the room now (the others have left it). */
  isMember: boolean
  isOwner: boolean
  isGuest: boolean
  lastSeenAt: string | null
}

export interface StatsField {
  field: string
  name: string
  options: { value: string; label: string }[]
}

export interface RoomStats {
  roomCreatedAt: string | null
  crossoffs: DoneRule[]
  /** Most changes (and comments) returned; reaching it means older ones were left out. */
  limit: number
  tasks: StatsTask[]
  events: ProgressEvent[]
  people: StatsPerson[]
  fields: StatsField[]
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null)
const rows = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export const readRoomStats = (data: unknown): RoomStats => {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return {
    roomCreatedAt: strOrNull(d.room_created_at),
    crossoffs: rows(d.crossoffs).flatMap((r) =>
      typeof r.field === 'string' && typeof r.value === 'string'
        ? [{ field: r.field, value: r.value }]
        : [],
    ),
    limit: typeof d.limit === 'number' ? d.limit : Infinity,
    tasks: rows(d.tasks).map((t) => ({
      id: str(t.id),
      title: str(t.title) || 'Untitled card',
      list: str(t.list),
      listArchived: t.list_archived === true,
      createdAt: str(t.created_at),
      archivedAt: strOrNull(t.archived_at),
      memberIds: ids(t.member_ids),
      dueDate: strOrNull(t.due_date),
      done: t.done === true,
      doneAt: strOrNull(t.done_at),
    })),
    events: rows(d.events).map((e) => ({
      id: str(e.id),
      taskId: str(e.task_id),
      actorId: strOrNull(e.actor_id),
      actorName: str(e.actor_name) || 'Someone',
      kind: str(e.kind),
      detail:
        e.detail && typeof e.detail === 'object' ? (e.detail as Record<string, unknown>) : {},
      body: str(e.body),
      at: str(e.at),
    })),
    people: rows(d.people).map((p) => ({
      id: str(p.id),
      name: str(p.name) || 'Someone',
      avatarUrl: strOrNull(p.avatar_url),
      isMember: p.is_member === true,
      isOwner: p.is_owner === true,
      isGuest: p.is_guest === true,
      lastSeenAt: strOrNull(p.last_seen_at),
    })),
    fields: rows(d.fields).map((f) => ({
      field: str(f.field),
      name: str(f.name),
      options: rows(f.options).map((o) => ({ value: str(o.value), label: str(o.label) })),
    })),
  }
}

/** Owner only. `since` null = all of the room's history. */
export async function loadRoomStats(roomId: string, since: Date | null): Promise<RoomStats> {
  const { data, error } = await supabase.rpc('room_stats', {
    p_room_id: roomId,
    p_since: since ? since.toISOString() : null,
  })
  if (error) throw new Error(error.message)
  const result = data as { ok?: boolean; error?: string } | null
  if (!result?.ok)
    throw new Error(
      result?.error === 'not_owner'
        ? 'Only the owner of this room can see its stats.'
        : 'Could not load the stats.',
    )
  return readRoomStats(data)
}

// ---------- days ----------

const DAY = 86_400_000

/** Local calendar day, "2026-12-03". */
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** Every day from `from` to `to`, oldest first (at most `max`, the latest ones). */
export const daysBetween = (from: Date, to: Date, max = 366) => {
  const out: string[] = []
  const end = startOfDay(to)
  let d = startOfDay(from)
  if (d > end) d = end
  while (d <= end) {
    out.push(dayKey(d))
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  }
  return out.slice(-max)
}

/** The end of a day key, for "as of that day" counts. */
const endOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + 1).getTime()
}

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : NaN)

/** "Dec 3" */
export const shortDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// ---------- series ----------

/** A change that marked a card done (it set a Crossoff status). */
export const isCompletion = (e: ProgressEvent, crossoffs: DoneRule[]) =>
  e.kind === 'field' &&
  crossoffs.some((r) => r.field === e.detail.field && r.value === e.detail.value)

/**
 * Burn-up: for each day, cards on the board by the end of it, and how many of those were done.
 * A card counts from when it was made until it was archived; done from when it was last finished.
 */
export const burnUp = (tasks: StatsTask[], days: string[]) =>
  days.map((day) => {
    const end = endOf(day)
    const live = tasks.filter(
      (t) => time(t.createdAt) < end && !(time(t.archivedAt) < end),
    )
    return {
      day,
      total: live.length,
      done: live.filter((t) => t.done && time(t.doneAt) < end).length,
    }
  })

/** Card changes and comments per day. */
export const activityByDay = (events: ProgressEvent[], days: string[]) => {
  const counts = new Map(days.map((d) => [d, { changes: 0, comments: 0 }]))
  for (const e of events) {
    const c = counts.get(dayKey(new Date(e.at)))
    if (!c) continue
    if (e.kind === 'comment') c.comments++
    else c.changes++
  }
  return days.map((day) => ({ day, ...counts.get(day)! }))
}

/** Cards finished in [from, to): each card once, however often it was ticked off. */
export const finishedBetween = (
  events: ProgressEvent[],
  crossoffs: DoneRule[],
  from: number,
  to: number,
) =>
  new Set(
    events
      .filter((e) => isCompletion(e, crossoffs))
      .filter((e) => time(e.at) >= from && time(e.at) < to)
      .map((e) => e.taskId),
  )

/**
 * Cards finished since `from`, credited to the people on each card (or to whoever finished it,
 * for a card with no one on it). Most first.
 */
export const finishedByPerson = (
  events: ProgressEvent[],
  tasks: StatsTask[],
  crossoffs: DoneRule[],
  from: number,
) => {
  const byTask = new Map(tasks.map((t) => [t.id, t]))
  const credit = new Map<string, { name: string; ids: Set<string> }>()
  for (const e of events) {
    if (!isCompletion(e, crossoffs) || time(e.at) < from) continue
    const people = byTask.get(e.taskId)?.memberIds ?? []
    const who = people.length ? people : e.actorId ? [e.actorId] : []
    for (const id of who) {
      const entry = credit.get(id) ?? { name: e.actorId === id ? e.actorName : '', ids: new Set() }
      entry.ids.add(e.taskId)
      credit.set(id, entry)
    }
  }
  return [...credit.entries()]
    .map(([id, v]) => ({ id, fallbackName: v.name, count: v.ids.size }))
    .sort((a, b) => b.count - a.count)
}

/** People who changed or commented on something in [from, to). */
export const activePeople = (events: ProgressEvent[], from: number, to: number) =>
  new Set(
    events
      .filter((e) => e.actorId && time(e.at) >= from && time(e.at) < to)
      .map((e) => e.actorId as string),
  )

/** The cards on the board now (not archived, not in an archived list), for the people table. */
export const currentCards = (tasks: StatsTask[]): ProgressCard[] =>
  tasks
    .filter((t) => !t.archivedAt && !t.listArchived)
    .map((t) => ({
      id: t.id,
      title: t.title,
      listName: t.list,
      memberIds: t.memberIds,
      dueDate: t.dueDate,
      done: t.done,
      doneAt: t.doneAt,
    }))

/** A clean upper bound for a y-axis: 1, 2, 5 × 10ⁿ steps, at least `min`. */
export const niceMax = (value: number, min = 4) => {
  const v = Math.max(value, min)
  const pow = 10 ** Math.floor(Math.log10(v))
  for (const step of [1, 2, 2.5, 5, 10]) if (step * pow >= v) return step * pow
  return 10 * pow
}

export { DAY }
