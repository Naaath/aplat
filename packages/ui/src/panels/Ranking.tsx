// The ranking as a list beside the canvas: the open forks in the order to decide them, each decided from its row with
// a button per branch. The accessible way to decide (WAI-ARIA's tree does not fit a graph, docs/sources.md), and the
// quick one: a fork read and decided without finding it on the canvas.
import type { BranchIndex, Fork, Id } from '@aplat/engine'
import { useEffect, useRef } from 'react'
import { decide, useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { why } from '../commands/words.ts'
import { useSync } from '../sync/page.ts'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

function Row({
  id,
  fork,
  rank,
  reason,
  decided,
}: {
  id: Id
  fork: Fork
  rank: number
  reason: string
  decided: () => void
}) {
  const stopped = useSync((state) => state.link === 'stopped')
  const notes = [reason, fork.recommended === null ? WORDS.ranking.noRecommendation : '']
  const selected = useGestures((state) => state.selection.includes(id))
  return (
    <li className={`${styles.row} ${selected ? styles.picked : ''}`} aria-labelledby={`rank-${id}`}>
      <button
        type="button"
        className={styles.item}
        onClick={() => view.goTo(id)}
        aria-label={WORDS.ranking.show(fork.text)}
      >
        <span className={styles.rank}>{rank}</span>
        <span id={`rank-${id}`} className={styles.question}>
          {fork.text}
          <small>{notes.filter(Boolean).join(' · ')}</small>
        </span>
      </button>
      <div className={styles.branches} role="group" aria-labelledby={`rank-${id}`}>
        {fork.branches.map((branch, index) => {
          const b: BranchIndex = index === 0 ? 0 : 1
          return (
            <button
              key={b}
              type="button"
              className={`${styles.branch} ${fork.recommended === b ? styles.recommended : ''}`}
              disabled={stopped}
              onClick={() => {
                decided()
                decide(id, b)
              }}
            >
              {branch.label}
            </button>
          )
        })}
      </div>
    </li>
  )
}

export function Ranking() {
  const ranking = useSync((state) => state.ranking)
  const confirming = useGestures((state) => state.confirming !== null)
  const list = useRef<HTMLOListElement>(null)
  // A row that decides leaves the list: once nothing holds the focus any more, it goes to the row now in its place,
  // so the keyboard goes on down the list instead of starting over from the top of the page.
  const restore = useRef<number | null>(null)
  useEffect(() => {
    const at = restore.current
    if (at === null || confirming) return
    requestAnimationFrame(() => {
      restore.current = null
      if (document.activeElement && document.activeElement !== document.body) return
      const rows = list.current?.querySelectorAll<HTMLElement>(':scope > li > button') ?? []
      ;(rows[Math.min(at, rows.length - 1)] ?? panel.current)?.focus()
    })
  })
  const panel = useRef<HTMLElement>(null)
  const display = useSync((state) => state.display)
  const same = useSync((state) => state.changesNothing)
  const forks = (ids: Iterable<Id>) =>
    [...ids].flatMap((id) => {
      const fork = display.items[id]
      return fork?.kind === 'fork' ? [{ id, fork }] : []
    })
  const ranked = ranking.flatMap((one, index) => {
    const fork = display.items[one.fork]
    return fork?.kind === 'fork'
      ? [{ id: one.fork, fork, rank: index + 1, reason: why(one), decided: () => (restore.current = index) }]
      : []
  })
  return (
    <nav ref={panel} aria-label={WORDS.left.ranking} tabIndex={-1}>
      <h3>
        {WORDS.ranking.title} <span className={styles.count}>{ranked.length}</span>
      </h3>
      {ranked.length === 0 ? (
        <p className={styles.quiet}>{WORDS.ranking.none}</p>
      ) : (
        <ol ref={list} className={styles.list}>
          {ranked.map((row) => (
            <Row key={row.id} {...row} />
          ))}
        </ol>
      )}
      {same.size > 0 && (
        <>
          <h3 title={WORDS.ranking.sameWhy}>
            {WORDS.ranking.same} <span className={styles.count}>{same.size}</span>
          </h3>
          <ul className={styles.list}>
            {forks(same).map(({ id, fork }) => (
              <li key={id}>
                <button
                  type="button"
                  className={styles.item}
                  onClick={() => view.goTo(id)}
                  aria-label={WORDS.ranking.show(fork.text)}
                >
                  <span className={styles.question}>
                    {fork.text}
                    <small>{WORDS.ranking.sameWhy}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>{WORDS.ranking.shortcuts}</h3>
      <p className={styles.quiet}>{WORDS.ranking.keys}</p>
    </nav>
  )
}
