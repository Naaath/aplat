import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import { PORTS, branchState, type BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { BranchLabel } from './Branch.tsx'
import { reopen } from './gestures.ts'
import { useBox } from './useBox.ts'
import { Warnings } from './Warnings.tsx'

/**
 * A fork: a square the user decides, or a circle the world decides. Each branch label sits at its port, where it
 * never meets a neighbour: the two ports are further apart than a label is tall, and the next column further off
 * than a label is wide.
 */
export function Fork({ data, selected }: NodeProps<BoxNode>) {
  const { item: fork, rejected, fresh, warnings } = useBox(data.id)
  const stopped = useSync((sync) => sync.link === 'stopped')
  if (fork?.kind !== 'fork') return null
  const world = fork.decidedBy === 'world'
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
      <span className={styles.text}>{fork.text}</span>
      {fresh && <span className={styles.new}>New</span>}
      {fork.irreversible && <span className={styles.flag}>Irreversible</span>}
      {fork.branches.map((branch, index) => {
        const b = index === 0 ? 0 : 1
        return (
          <div key={b}>
            <Handle
              id={`b${b}`}
              type="source"
              position={Position.Right}
              style={{ top: PORTS[b] }}
              isConnectable={false}
            />
            <div className={`${styles.port} ${branch.to === null ? styles.stub : ''}`} style={{ top: PORTS[b] }}>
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
      {fork.chosen !== null && (
        <button
          type="button"
          className={`${styles.reopen} nodrag`}
          aria-label={`Reopen “${fork.text}”`}
          disabled={stopped}
          onClick={() => reopen(data.id)}
        >
          Reopen
        </button>
      )}
      <Warnings item={fork} warnings={warnings} />
    </div>
  )
}
