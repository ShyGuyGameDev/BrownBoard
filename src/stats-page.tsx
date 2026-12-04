import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChartColumnIncreasing,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Download,
} from 'lucide-react'
import { useRoom } from './lib/room-context'
import { useAuth } from './lib/auth-context'
import { colorFor } from './lib/room-links'
import { bus } from './lib/bus'
import { useBackToClose } from './lib/back-to-close'
import { describeActivity, dueLabel, type ActivityNames } from './lib/cards'
import { saveBlob } from './lib/files'
import { cardsCsv, isOverdue, summarize } from './lib/progress'
import {
  DAY,
  activePeople,
  activityByDay,
  burnUp,
  currentCards,
  daysBetween,
  finishedBetween,
  finishedByPerson,
  loadRoomStats,
  shortDay,
  type RoomStats,
} from './lib/stats'
import { fullDate, relative } from './lib/time'
import { Avatar } from './avatar'
import { BarList, ChartCard, ColumnChart, LineChart } from './stats-charts'

const RANGES = [
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
  { key: 'all', label: 'All time', days: null },
] as const
type RangeKey = (typeof RANGES)[number]['key']

const FEED_PAGE = 25
const S1 = 'var(--dv-series-1)'
const S2 = 'var(--dv-series-2)'
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** A headline number, with how it compares to the period before when there is one. */
const StatTile: React.FC<{
  label: string
  value: string
  sub: string
  delta?: { change: number; vs: string; upIsGood: boolean } | null
  tone?: 'danger'
}> = ({ label, value, sub, delta, tone }) => (
  <div className="dv-stat-tile">
    <span className="dv-stat-label">{label}</span>
    <span className="dv-stat-value" data-tone={tone}>
      {value}
    </span>
    <span className="dv-stat-sub">{sub}</span>
    {delta && (
      <span
        className="dv-stat-delta"
        data-good={delta.change === 0 ? undefined : delta.change > 0 === delta.upIsGood}
      >
        {delta.change > 0 ? (
          <ArrowUp size={12} aria-hidden />
        ) : delta.change < 0 ? (
          <ArrowDown size={12} aria-hidden />
        ) : null}
        {delta.change === 0
          ? `Same as the ${delta.vs}`
          : `${delta.change > 0 ? '+' : '−'}${Math.abs(delta.change)} vs the ${delta.vs}`}
      </span>
    )}
  </div>
)

/**
 * The room owner's Stats page: how the work is going, trends over time, who's on what, and the
 * recent history. Opened from the chart button in the room header; Back returns to the room.
 * The data comes from room_stats, which only answers the owner.
 */
export const StatsPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { roomId, roomName, on } = useRoom()
  const { user } = useAuth()
  useBackToClose(onBack)
  const [range, setRange] = useState<RangeKey>('30')
  const days = RANGES.find((r) => r.key === range)!.days
  const [data, setData] = useState<{
    key: RangeKey
    stats: RoomStats | null
    error: string | null
    at: number
  } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [shown, setShown] = useState(FEED_PAGE)

  // Twice the period, so the tiles can compare it with the one before. State is set after the
  // fetch, never synchronously inside the effect below.
  const load = useCallback(() => {
    const at = Date.now()
    return loadRoomStats(roomId, days ? new Date(at - 2 * days * DAY) : null).then(
      (stats) => setData({ key: range, stats, error: null, at }),
      (e: unknown) =>
        setData((prev) => ({
          key: range,
          stats: prev?.stats ?? null,
          error: e instanceof Error ? e.message : 'Could not load the stats.',
          at,
        })),
    )
  }, [roomId, days, range])

  useEffect(() => {
    load()
    let timer = 0
    const off = on('board', () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(load, 600)
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [load, on])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack])

  const stats = data?.stats ?? null
  const stale = !data || data.key !== range
  const view = useMemo(() => {
    if (!stats || !data) return null
    const at = data.at
    const firstSeen = Math.min(
      ...[stats.roomCreatedAt, ...stats.tasks.map((t) => t.createdAt)]
        .filter((d): d is string => !!d)
        .map((d) => new Date(d).getTime()),
      at,
    )
    const from = days ? at - days * DAY : firstSeen
    const dayList = daysBetween(new Date(from), new Date(at))
    const windowEvents = stats.events.filter((e) => new Date(e.at).getTime() >= from)
    const cards = currentCards(stats.tasks)
    // Everyone in the room now, plus anyone who left but did something in this period.
    const actors = new Set(windowEvents.map((e) => e.actorId))
    const people = stats.people.filter((p) => p.isMember || actors.has(p.id))
    const { rows, totals } = summarize(people, cards, windowEvents)
    const finished = finishedBetween(stats.events, stats.crossoffs, from, at + 1).size
    const active = activePeople(stats.events, from, at + 1).size
    const before = days
      ? {
          finished: finishedBetween(stats.events, stats.crossoffs, from - days * DAY, from).size,
          active: activePeople(stats.events, from - days * DAY, from).size,
        }
      : null
    const names = new Map(stats.people.map((p) => [p.id, p]))
    const byPerson = finishedByPerson(windowEvents, stats.tasks, stats.crossoffs, from).map((r) => ({
      ...r,
      person: names.get(r.id) ?? { id: r.id, name: r.fallbackName || 'Someone', avatarUrl: null },
    }))
    const fieldNames: ActivityNames = {
      fieldName: (field) => stats.fields.find((f) => f.field === field)?.name ?? null,
      valueLabel: (field, value) =>
        stats.fields.find((f) => f.field === field)?.options.find((o) => o.value === value)
          ?.label ?? value,
    }
    return {
      dayList,
      burn: burnUp(stats.tasks, dayList),
      activity: activityByDay(windowEvents, dayList),
      windowEvents,
      cards,
      people,
      rows,
      totals,
      finished,
      active,
      before,
      byPerson,
      fieldNames,
      cut:
        stats.events.filter((e) => e.kind === 'comment').length >= stats.limit ||
        stats.events.filter((e) => e.kind !== 'comment').length >= stats.limit,
      titles: new Map(stats.tasks.map((t) => [t.id, t])),
      memberCount: stats.people.filter((p) => p.isMember).length,
    }
  }, [stats, data, days])

  const periodText = days ? `last ${days} days` : 'all time'
  const vs = days ? `previous ${days} days` : ''

  const openCard = (taskId: string) => {
    onBack()
    bus.emit('nav', 'board')
    window.setTimeout(() => bus.emit('board:open-card', { taskId }), 40)
  }

  const exportCsv = () => {
    if (!view) return
    const base = roomName.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'Room'
    saveBlob(
      new Blob([cardsCsv(view.cards, stats?.people ?? [])], { type: 'text/csv;charset=utf-8' }),
      `${base} cards.csv`,
    )
  }

  const feed = view
    ? selected
      ? view.windowEvents.filter((e) => e.actorId === selected)
      : view.windowEvents
    : []
  const selectedName = view?.rows.find((r) => r.person.id === selected)?.person.name

  return (
    <div className="dv-stats-page dv-scroll" role="region" aria-label={`Stats for ${roomName}`}>
      <header className="dv-stats-bar">
        <button type="button" className="dv-btn ghost -ml-2 shrink-0" onClick={onBack}>
          <ArrowLeft size={15} />
          <span className="dv-hide-mobile">Back to room</span>
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <ChartColumnIncreasing size={16} aria-hidden style={{ color: 'var(--dv-muted)' }} />
          <h1 className="truncate">
            Stats <span className="dv-stats-room">· {roomName}</span>
          </h1>
        </div>
        <div className="flex-1" />
        <button
          type="button"
          className="dv-btn !h-8 shrink-0"
          disabled={!view || view.cards.length === 0}
          title="Every card with its list, people, due date, and whether and when it was finished"
          onClick={exportCsv}
        >
          <Download size={13} />
          <span className="dv-hide-mobile">Download CSV</span>
        </button>
      </header>

      <main className="dv-stats-main" data-stale={stale && !!view}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="dv-seg" role="radiogroup" aria-label="Time range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                role="radio"
                aria-checked={range === r.key}
                data-active={range === r.key}
                onClick={() => {
                  setRange(r.key)
                  setShown(FEED_PAGE)
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
          <span className="text-xs" style={{ color: 'var(--dv-muted)' }}>
            Only you can see this page, because you own this room.
          </span>
        </div>

        {data?.error && (
          <p className="dv-progress-empty" role="alert">
            {data.error}
          </p>
        )}

        {!view ? (
          !data?.error && <p className="dv-progress-empty">Loading stats…</p>
        ) : (
          <>
            {/* Headline numbers */}
            <div className="dv-stat-tiles">
              <StatTile
                label="Cards done"
                value={view.totals.all ? `${Math.round((view.totals.done / view.totals.all) * 100)}%` : '–'}
                sub={`${view.totals.done} of ${plural(view.totals.all, 'card')} on the board`}
              />
              <StatTile
                label="Finished"
                value={view.finished.toLocaleString()}
                sub={`cards, ${periodText}`}
                delta={view.before ? { change: view.finished - view.before.finished, vs, upIsGood: true } : null}
              />
              <StatTile
                label="Overdue"
                value={view.totals.overdue.toLocaleString()}
                sub={view.totals.overdue ? 'unfinished cards past their due date' : 'nothing past its due date'}
                tone={view.totals.overdue ? 'danger' : undefined}
              />
              <StatTile
                label="Active people"
                value={view.active.toLocaleString()}
                sub={`of ${plural(view.memberCount, 'person', 'people')} in the room, ${periodText}`}
                delta={view.before ? { change: view.active - view.before.active, vs, upIsGood: true } : null}
              />
            </div>

            <div className="dv-stats-grid">
              <ChartCard
                title="Progress over time"
                subtitle="Cards on the board, and how many of them were done, at the end of each day"
                legend={[
                  { label: 'Cards', color: S1, kind: 'line' },
                  { label: 'Done', color: S2, kind: 'line' },
                ]}
                table={{
                  head: ['Day', 'Cards', 'Done'],
                  rows: view.burn.map((b) => [shortDay(b.day), b.total, b.done]),
                }}
              >
                <LineChart
                  days={view.dayList}
                  label={`Progress over time: ${view.burn.at(-1)?.done ?? 0} of ${view.burn.at(-1)?.total ?? 0} cards done now`}
                  series={[
                    { label: 'Cards', color: S1, values: view.burn.map((b) => b.total) },
                    { label: 'Done', color: S2, values: view.burn.map((b) => b.done) },
                  ]}
                />
              </ChartCard>

              <ChartCard
                title="Activity per day"
                subtitle="Changes to cards (moves, people, due dates, statuses) and comments"
                legend={[
                  { label: 'Changes', color: S1, kind: 'rect' },
                  { label: 'Comments', color: S2, kind: 'rect' },
                ]}
                table={{
                  head: ['Day', 'Changes', 'Comments'],
                  rows: view.activity.map((a) => [shortDay(a.day), a.changes, a.comments]),
                }}
              >
                <ColumnChart
                  days={view.dayList}
                  label={`Activity per day: ${view.activity.reduce((n, a) => n + a.changes, 0)} changes and ${view.activity.reduce((n, a) => n + a.comments, 0)} comments`}
                  series={[
                    { label: 'Changes', color: S1, values: view.activity.map((a) => a.changes) },
                    { label: 'Comments', color: S2, values: view.activity.map((a) => a.comments) },
                  ]}
                />
              </ChartCard>

              <ChartCard
                title="Cards finished, by person"
                subtitle={`Finished in the ${periodText}, counted for everyone on the card`}
                table={{
                  head: ['Person', 'Cards finished'],
                  rows: view.byPerson.map((r) => [r.person.name, r.count]),
                }}
              >
                <BarList
                  empty={`No cards finished in the ${periodText}.`}
                  rows={view.byPerson.map((r) => ({
                    key: r.id,
                    name: r.person.name,
                    value: r.count,
                    label: (
                      <>
                        <Avatar name={r.person.name} color={colorFor(r.person.id)} src={r.person.avatarUrl} size={20} />
                        <span className="truncate">{r.person.name}</span>
                      </>
                    ),
                  }))}
                />
              </ChartCard>

              <ChartCard
                title="Where the cards are"
                subtitle="Cards on the board now, by list"
                table={{
                  head: ['List', 'Cards', 'Done'],
                  rows: [...new Set(view.cards.map((c) => c.listName))].map((list) => [
                    list,
                    view.cards.filter((c) => c.listName === list).length,
                    view.cards.filter((c) => c.listName === list && c.done).length,
                  ]),
                }}
              >
                <BarList
                  empty="No cards on the board yet."
                  rows={[...new Set(view.cards.map((c) => c.listName))].map((list) => ({
                    key: list,
                    name: list,
                    value: view.cards.filter((c) => c.listName === list).length,
                    label: <span className="truncate">{list}</span>,
                  }))}
                />
              </ChartCard>
            </div>

            {/* People */}
            <section className="flex flex-col gap-2">
              <h2 className="dv-progress-head">People</h2>
              {view.rows.length === 0 ? (
                <p className="dv-progress-empty">
                  No one here yet. Share the room's link, and once people put themselves on cards
                  you'll see their work here.
                </p>
              ) : (
                <ul className="dv-progress-people">
                  {view.rows.map((r) => {
                    const open = selected === r.person.id
                    const meta = view.people.find((p) => p.id === r.person.id)
                    return (
                      <li key={r.person.id} data-open={open}>
                        <button
                          type="button"
                          className="dv-progress-person"
                          aria-expanded={open}
                          onClick={() => {
                            setSelected(open ? null : r.person.id)
                            setShown(FEED_PAGE)
                          }}
                        >
                          <Avatar name={r.person.name} color={colorFor(r.person.id)} src={r.person.avatarUrl} size={26} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {r.person.name}
                              {r.person.id === user?.id && <span className="dv-stats-tag">you</span>}
                              {meta?.isGuest && <span className="dv-stats-tag">guest</span>}
                              {meta && !meta.isMember && <span className="dv-stats-tag">left</span>}
                            </span>
                            <span className="block truncate text-xs" style={{ color: 'var(--dv-muted)' }}>
                              {r.cards.length === 0
                                ? 'Not on any cards'
                                : `On ${plural(r.cards.length, 'card')} · ${r.done} done`}
                              {r.overdue > 0 && (
                                <>
                                  {' · '}
                                  <span className="dv-progress-late">{r.overdue} overdue</span>
                                </>
                              )}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-xs" style={{ color: 'var(--dv-muted)' }}>
                            <span className="block">{plural(r.changes, 'change')}</span>
                            <span className="block" title={r.lastAt ? fullDate(r.lastAt) : undefined}>
                              {r.lastAt ? relative(r.lastAt) : `none, ${periodText}`}
                            </span>
                          </span>
                          {open ? (
                            <ChevronDown size={14} style={{ color: 'var(--dv-muted)' }} />
                          ) : (
                            <ChevronRight size={14} style={{ color: 'var(--dv-muted)' }} />
                          )}
                        </button>
                        {open && r.cards.length > 0 && (
                          <ul className="dv-progress-cards">
                            {r.cards.map((c) => (
                              <li key={c.id}>
                                <button type="button" onClick={() => openCard(c.id)}>
                                  {c.done ? (
                                    <Check size={13} style={{ color: 'var(--dv-success)' }} aria-label="Done" />
                                  ) : (
                                    <Circle size={13} style={{ color: 'var(--dv-muted)' }} aria-label="Not done" />
                                  )}
                                  <span className="min-w-0 flex-1 truncate" data-done={c.done}>
                                    {c.title}
                                  </span>
                                  <span className="shrink-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
                                    {c.listName}
                                    {c.dueDate && !c.done && (
                                      <>
                                        {' · '}
                                        <span className={isOverdue(c) ? 'dv-progress-late' : undefined}>
                                          {dueLabel(c.dueDate)}
                                        </span>
                                      </>
                                    )}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
              {view.totals.unassigned > 0 && (
                <p className="m-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
                  {plural(view.totals.unassigned, 'card')} on the board{' '}
                  {view.totals.unassigned === 1 ? 'has' : 'have'} no one on{' '}
                  {view.totals.unassigned === 1 ? 'it' : 'them'}, so{' '}
                  {view.totals.unassigned === 1 ? "it doesn't" : "they don't"} count for anyone.
                </p>
              )}
            </section>

            {/* Recent changes */}
            <section className="flex flex-col gap-2">
              <h2 className="dv-progress-head flex items-center gap-2">
                {selectedName ? `Changes by ${selectedName}` : 'Recent changes'}
                {selectedName && (
                  <button
                    type="button"
                    className="dv-link text-xs normal-case tracking-normal"
                    onClick={() => {
                      setSelected(null)
                      setShown(FEED_PAGE)
                    }}
                  >
                    Show everyone
                  </button>
                )}
              </h2>
              {feed.length === 0 ? (
                <p className="dv-progress-empty">No changes in the {periodText}.</p>
              ) : (
                <ul className="dv-progress-feed">
                  {feed.slice(0, shown).map((e) => {
                    const task = view.titles.get(e.taskId)
                    const live = !!task && !task.archivedAt && !task.listArchived
                    const person = view.people.find((p) => p.id === e.actorId)
                    return (
                      <li key={e.id}>
                        <Avatar
                          name={e.actorName}
                          color={colorFor(e.actorId ?? e.actorName)}
                          src={person?.avatarUrl ?? null}
                          size={20}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm">
                            <strong>{e.actorName}</strong>{' '}
                            {e.kind === 'comment' ? (
                              <>
                                commented:{' '}
                                <span style={{ color: 'var(--dv-muted)' }}>
                                  “{e.body.length > 140 ? `${e.body.slice(0, 140)}…` : e.body}”
                                </span>
                              </>
                            ) : (
                              describeActivity(e.kind, e.detail, view.fieldNames)
                            )}
                          </div>
                          <div className="truncate text-xs" style={{ color: 'var(--dv-muted)' }}>
                            {live ? (
                              <button
                                type="button"
                                className="dv-progress-cardlink"
                                onClick={() => openCard(e.taskId)}
                              >
                                {task.title}
                              </button>
                            ) : (
                              <span>
                                {task?.title ?? 'A card'}
                                {task && ' (archived)'}
                              </span>
                            )}
                            {' · '}
                            <span title={fullDate(e.at)}>{relative(e.at)}</span>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {feed.length > shown && (
                <button
                  type="button"
                  className="dv-btn ghost self-center"
                  onClick={() => setShown((n) => n + FEED_PAGE)}
                >
                  Show more
                </button>
              )}
            </section>

            <p className="m-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
              Cards count as done when they match the board's Crossoffs (Kanban settings).
              {view.cut && ' This room has a lot of history, so only the most recent changes are counted.'}
            </p>
          </>
        )}
      </main>
    </div>
  )
}
