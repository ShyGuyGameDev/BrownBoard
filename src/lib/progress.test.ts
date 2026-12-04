import { describe, expect, it } from 'vitest'
import { cardsCsv, summarize, type ProgressCard, type ProgressEvent } from './progress'

const card = (id: string, memberIds: string[], extra: Partial<ProgressCard> = {}): ProgressCard => ({
  id,
  title: `Card ${id}`,
  listName: 'To do',
  memberIds,
  dueDate: null,
  done: false,
  ...extra,
})

const event = (actorId: string | null, at: string, actorName = 'Someone'): ProgressEvent => ({
  id: at,
  taskId: 'c1',
  actorId,
  actorName,
  kind: 'moved',
  detail: {},
  body: '',
  at,
})

const people = [
  { id: 'b', name: 'bea', avatarUrl: null },
  { id: 'a', name: 'Ali', avatarUrl: null },
]

describe('summarize', () => {
  it('counts cards, done, overdue and changes per person', () => {
    const { rows, totals } = summarize(
      people,
      [
        card('c1', ['a'], { done: true }),
        card('c2', ['a', 'b'], { dueDate: '2000-01-01' }),
        card('c3', []),
      ],
      [event('a', '2026-12-01T10:00:00Z'), event('a', '2026-12-02T10:00:00Z'), event('b', '2026-11-30T10:00:00Z')],
    )
    expect(rows.map((r) => r.person.name)).toEqual(['Ali', 'bea'])
    const ali = rows[0]
    expect(ali.cards.map((c) => c.id)).toEqual(['c2', 'c1']) // unfinished first
    expect([ali.done, ali.overdue, ali.changes, ali.lastAt]).toEqual([1, 1, 2, '2026-12-02T10:00:00Z'])
    expect(totals).toEqual({ all: 3, done: 1, overdue: 1, unassigned: 1 })
  })

  it('adds people who made changes but are not in the room list (guests)', () => {
    const { rows } = summarize(people, [], [event('g', '2026-12-01T10:00:00Z', 'Anonymous Otter')])
    expect(rows.map((r) => r.person.name)).toEqual(['Ali', 'Anonymous Otter', 'bea'])
  })

  it('does not count a done card as overdue', () => {
    const { totals } = summarize(people, [card('c1', [], { done: true, dueDate: '2000-01-01' })], [])
    expect(totals.overdue).toBe(0)
  })
})

describe('cardsCsv', () => {
  it('quotes commas and quotes, and keeps formulas as text', () => {
    const csv = cardsCsv(
      [card('c1', ['a', 'b'], { title: '=SUM(A1)', listName: 'Doing, now', dueDate: '2026-12-10' })],
      people,
    )
    const lines = csv.replace('\uFEFF', '').trim().split('\r\n')
    expect(lines[0]).toBe('Card,List,People,Done,Finished on,Due date,Overdue')
    expect(lines[1]).toBe(`'=SUM(A1),"Doing, now","Ali, bea",No,,2026-12-10,No`)
  })
})
