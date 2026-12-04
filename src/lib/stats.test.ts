import { describe, expect, it } from 'vitest'
import {
  activityByDay,
  burnUp,
  daysBetween,
  finishedBetween,
  finishedByPerson,
  niceMax,
  readRoomStats,
  type StatsTask,
} from './stats'
import type { ProgressEvent } from './progress'

const crossoffs = [{ field: 'status', value: 'completed' }]
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString()

const task = (id: string, extra: Partial<StatsTask> = {}): StatsTask => ({
  id,
  title: id,
  list: 'To do',
  listArchived: false,
  createdAt: local(2026, 12, 1),
  archivedAt: null,
  memberIds: [],
  dueDate: null,
  done: false,
  doneAt: null,
  ...extra,
})

const ev = (taskId: string, at: string, extra: Partial<ProgressEvent> = {}): ProgressEvent => ({
  id: `${taskId}${at}`,
  taskId,
  actorId: 'a',
  actorName: 'Ali',
  kind: 'field',
  detail: { field: 'status', value: 'completed' },
  body: '',
  at,
  ...extra,
})

describe('daysBetween', () => {
  it('lists every local day, inclusive', () => {
    expect(daysBetween(new Date(2026, 10, 29), new Date(2026, 11, 2))).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ])
  })
})

describe('burnUp', () => {
  it('counts cards from creation to archiving, and done from when they were finished', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03']
    const out = burnUp(
      [
        task('a'),
        task('b', { createdAt: local(2026, 12, 2), done: true, doneAt: local(2026, 12, 3) }),
        task('c', { archivedAt: local(2026, 12, 3) }),
      ],
      days,
    )
    expect(out.map((d) => [d.total, d.done])).toEqual([
      [2, 0],
      [3, 0],
      [2, 1],
    ])
  })
})

describe('activityByDay', () => {
  it('splits changes from comments', () => {
    const out = activityByDay(
      [ev('a', local(2026, 12, 2)), ev('a', local(2026, 12, 2), { kind: 'comment' }), ev('a', local(2026, 11, 1))],
      ['2026-12-01', '2026-12-02'],
    )
    expect(out).toEqual([
      { day: '2026-12-01', changes: 0, comments: 0 },
      { day: '2026-12-02', changes: 1, comments: 1 },
    ])
  })
})

describe('finished', () => {
  const events = [
    ev('a', local(2026, 12, 2)),
    ev('a', local(2026, 12, 3)), // ticked off again: still one card
    ev('b', local(2026, 12, 3), { detail: { field: 'status', value: 'in_progress' } }),
    ev('c', local(2026, 11, 20)),
  ]
  it('counts each card once inside the window', () => {
    const from = new Date(2026, 11, 1).getTime()
    expect(finishedBetween(events, crossoffs, from, Infinity)).toEqual(new Set(['a']))
  })
  it('credits the people on the card, or whoever finished it', () => {
    const out = finishedByPerson(
      [...events, ev('d', local(2026, 12, 2), { actorId: 'z', actorName: 'Zoe' })],
      [task('a', { memberIds: ['m1', 'm2'] }), task('d')],
      crossoffs,
      new Date(2026, 11, 1).getTime(),
    )
    expect(out).toEqual([
      { id: 'm1', fallbackName: '', count: 1 },
      { id: 'm2', fallbackName: '', count: 1 },
      { id: 'z', fallbackName: 'Zoe', count: 1 },
    ])
  })
})

describe('niceMax', () => {
  it('rounds up to an axis that splits into five whole steps', () => {
    expect([0, 3, 6, 11, 23, 26, 140].map((v) => niceMax(v))).toEqual([5, 5, 10, 20, 25, 50, 200])
  })
})

describe('readRoomStats', () => {
  it('drops malformed rows instead of crashing', () => {
    const s = readRoomStats({ tasks: [null, { id: 't', member_ids: ['x', 3] }], crossoffs: [{ field: 1 }] })
    expect(s.tasks).toHaveLength(1)
    expect(s.tasks[0].memberIds).toEqual(['x'])
    expect(s.crossoffs).toEqual([])
    expect(s.events).toEqual([])
  })
})
