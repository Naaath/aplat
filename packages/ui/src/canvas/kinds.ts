// One component per item kind: a new kind in the engine fails to compile here until the canvas draws it.
import type { Item } from '@aplat/engine'
import type { EdgeTypes, NodeProps } from '@xyflow/react'
import type { ComponentType } from 'react'
import { Attachment } from './Attachment.tsx'
import type { BoxNode } from './boxes.ts'
import { Branch } from './Branch.tsx'
import { Danger } from './Danger.tsx'
import { Fork } from './Fork.tsx'
import { Frame } from './Frame.tsx'
import { Note } from './Note.tsx'
import { Outcome } from './Outcome.tsx'

export const nodeTypes = {
  fork: Fork,
  outcome: Outcome,
  note: Note,
  danger: Danger,
  frame: Frame,
} satisfies Record<Item['kind'], ComponentType<NodeProps<BoxNode>>>

export const edgeTypes = { branch: Branch, attachment: Attachment } satisfies EdgeTypes
