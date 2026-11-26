// The dotted line from a note or a danger to the box it is attached to, centre to centre.
import { BaseEdge, useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react'
import type { AttachmentEdge } from './boxes.ts'
import styles from './branch.module.css'

const centre = (node: InternalNode) => ({
  x: node.internals.positionAbsolute.x + (node.measured.width ?? 0) / 2,
  y: node.internals.positionAbsolute.y + (node.measured.height ?? 0) / 2,
})

export function Attachment({ source, target, data }: EdgeProps<AttachmentEdge>) {
  const from = useInternalNode(source)
  const to = useInternalNode(target)
  if (!from || !to) return null
  const a = centre(from)
  const b = centre(to)
  const className = [styles.attachment, data?.danger ? styles.toDanger : '', data?.dim ? styles.dim : ''].join(' ')
  return <BaseEdge path={`M${a.x} ${a.y} L${b.x} ${b.y}`} className={className} interactionWidth={0} />
}
