import { Handle, Position, useViewportStore, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import { branchState, forkShape, type BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { BranchLabel } from './Branch.tsx'
import { reopen } from '../commands/gestures.ts'
import { measured } from './measure.ts'
import { Text } from './Text.tsx'
import { useBox } from './useBox.ts'
import { Counts } from './Counts.tsx'
import { Warnings } from './Warnings.tsx'
import { fitting, growth } from './zoom.ts'
import { why } from '../commands/words.ts'
import { WORDS } from './words.ts'

/**
 * A fork: a square the user decides, or a circle the world decides. Each branch label sits at its port, where it
 * never meets a neighbour: the fork is as tall as its two labels and its ports centre them, and the next column is
 * further off than a label is wide.
 */
export function Fork({ data, selected, height }: NodeProps<BoxNode>) {
  const { item: fork, rejected, fresh, warnings, notes, dangers } = useBox(data.id)
  const grow = useViewportStore((sync) => growth(sync.transform[2]))
  const stopped = useSync((sync) => sync.link === 'stopped')
  const rank = useSync((sync) => sync.ranking.findIndex((one) => one.fork === data.id) + 1)
  const first = useSync((sync) => (sync.ranking[0]?.fork === data.id ? sync.ranking[0] : null))
  const same = useSync((sync) => sync.changesNothing.has(data.id))
  if (fork?.kind !== 'fork') return null
  const world = fork.decidedBy === 'world'
  const short = first ? why(first, true) : ''
  const { ports } = forkShape(fork, measured)
  const state = rejected ? styles.rejected : world ? '' : fork.chosen === null ? styles.open : styles.decided
  return (
    <div
      className={[
        styles.box,
        styles.fork,
        world ? styles.world : '',
        state,
        fork.irreversible ? styles.irreversible : '',
        selected ? styles.selected : '',
      ].join(' ')}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Text
        id={data.id}
        text={fork.text}
        className={styles.text}
        title={fork.text}
        style={{ '--lines': fitting(height ?? 64, 12 * grow + 2, 17 * grow) }}
      />
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
      {fork.irreversible && <span className={styles.flag}>{WORDS.fork.irreversible}</span>}
      {rank > 0 && <span className={styles.rank}>{rank}</span>}
      {fork.chosen !== null && (
        <button
          type="button"
          className={`${styles.reopen} nodrag`}
          aria-label={WORDS.fork.reopenFork(fork.text)}
          disabled={stopped}
          onClick={() => reopen(data.id)}
        >
          {WORDS.fork.reopen}
        </button>
      )}
      {fork.branches.map((branch, index) => {
        const b = index === 0 ? 0 : 1
        return (
          <div key={b}>
            <Handle
              id={`b${b}`}
              type="source"
              position={Position.Right}
              style={{ top: ports[b] }}
              isConnectable={false}
            />
            <div
              className={`${styles.port} ${branch.to === null ? styles.stub : ''}`}
              data-state={branchState(fork, b)}
              style={{ top: ports[b] }}
            >
              <BranchLabel
                fork={data.id}
                branch={b}
                label={branch.label}
                question={fork.text}
                state={branchState(fork, b)}
                dim={rejected}
              />
            </div>
          </div>
        )
      })}
      <div className={styles.rim}>
        <Warnings item={fork} warnings={warnings} />
        {first && (
          <span className={styles.next} title={WORDS.fork.nextWhy(first)}>
            {short ? (
              <>
                <span className={styles.lead}>{WORDS.fork.nextLead}</span>
                {short}
              </>
            ) : (
              WORDS.fork.next
            )}
          </span>
        )}
        <Counts notes={notes} dangers={dangers} />
        {same && (
          <span className={styles.same} title={WORDS.fork.same}>
            {WORDS.fork.changesNothing}
          </span>
        )}
      </div>
    </div>
  )
}
