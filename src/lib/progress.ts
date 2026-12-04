import { dueState } from './cards'

/**
 * The room's progress overview: who is on which cards, what's done, and who changed what lately.
 * Everything here is worked out from data room members can already read (cards, the activity log
 * and comments); nothing new is stored.
 */

export interface ProgressCard {
  id: string
  title: string
  listName: string
  memberIds: string[]
  dueDate: string | null
  done: boolean
  /** When it was last marked done, if known. */
  doneAt?: string | null
}

export interface ProgressPerson {
  id: string
  name: string
  avatarUrl: string | null
}

/** One entry in the room's history: an activity log row or a comment. */
export interface ProgressEvent {
  id: string
  taskId: string
  actorId: string | null
  actorName: string
  /** An activity kind (moved, created, …) or 'comment'. */
  kind: string
  detail: Record<string, unknown>
  /** The comment text, for comments. */
  body: string
  at: string
}

export interface PersonSummary {
  person: ProgressPerson
  /** Cards they're on: unfinished first, then done. */
  cards: ProgressCard[]
  done: number
  overdue: number
  /** Changes and comments they made in the loaded period. */
  changes: number
  /** Their latest change or comment in the loaded period. */
  lastAt: string | null
}

export const isOverdue = (c: ProgressCard) =>
  !!c.dueDate && dueState(c.dueDate, c.done) === 'overdue'

const byName = (a: PersonSummary, b: PersonSummary) =>
  a.person.name.localeCompare(b.person.name, undefined, { sensitivity: 'base' })

/**
 * One row per person: everyone who can be put on cards, plus anyone else who changed something
 * (guests), in name order.
 */
export const summarize = (
  people: ProgressPerson[],
  cards: ProgressCard[],
  events: ProgressEvent[],
) => {
  const all = new Map(people.map((p) => [p.id, p]))
  for (const e of events)
    if (e.actorId && !all.has(e.actorId))
      all.set(e.actorId, { id: e.actorId, name: e.actorName, avatarUrl: null })

  const rows: PersonSummary[] = [...all.values()].map((person) => {
    const theirs = cards.filter((c) => c.memberIds.includes(person.id))
    const mine = events.filter((e) => e.actorId === person.id)
    return {
      person,
      cards: [...theirs.filter((c) => !c.done), ...theirs.filter((c) => c.done)],
      done: theirs.filter((c) => c.done).length,
      overdue: theirs.filter(isOverdue).length,
      changes: mine.length,
      lastAt: mine.reduce<string | null>((latest, e) => (!latest || e.at > latest ? e.at : latest), null),
    }
  })

  return {
    rows: rows.sort(byName),
    totals: {
      all: cards.length,
      done: cards.filter((c) => c.done).length,
      overdue: cards.filter(isOverdue).length,
      unassigned: cards.filter((c) => c.memberIds.length === 0).length,
    },
  }
}

/** A CSV cell. Text that a spreadsheet would run as a formula (=, +, -, @) is kept as text. */
const cell = (value: string) => {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Every card, one row each, for a spreadsheet. */
export const cardsCsv = (cards: ProgressCard[], people: ProgressPerson[]) => {
  const names = new Map(people.map((p) => [p.id, p.name]))
  const rows = [
    ['Card', 'List', 'People', 'Done', 'Finished on', 'Due date', 'Overdue'],
    ...cards.map((c) => [
      c.title,
      c.listName,
      c.memberIds.map((id) => names.get(id) ?? 'Someone').join(', '),
      c.done ? 'Yes' : 'No',
      c.done && c.doneAt ? c.doneAt.slice(0, 10) : '',
      c.dueDate ?? '',
      isOverdue(c) ? 'Yes' : 'No',
    ]),
  ]
  // The byte order mark makes Excel read it as UTF-8.
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
