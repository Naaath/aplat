import { Handle, Position, type NodeProps } from '@xyflow/react'
import { PORTS, branchState, type BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { BranchLabel } from './Branch.tsx'
import { useBox } from './useBox.ts'

/** A fork: a square the user decides, or a circle the world decides; an empty branch shows its label here. */
export function Fork({ data, selected }: NodeProps<BoxNode>) {
  const { item: fork, rejected, fresh } = useBox(data.id)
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
            {branch.to === null && (
              <div className={styles.port} style={{ top: PORTS[b] }}>
                <BranchLabel label={branch.label} state={branchState(fork, b)} dim={rejected} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
