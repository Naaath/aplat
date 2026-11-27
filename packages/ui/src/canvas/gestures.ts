// The user's decisions as the canvas takes them: a branch hovered or focused shows what deciding it would reject,
// an irreversible fork asks a second gesture that quotes its pre-mortem, and each decision is announced with what it
// rejected.
import type { BranchIndex, Id, Subject } from '@aplat/engine'
import { create } from 'zustand'
import { send, syncState } from '../sync/page.ts'

type Gestures = {
  /** The irreversible decision waiting for its second gesture. */
  confirming: { fork: Id; branch: BranchIndex } | null
  /** The last announcement, read out by the canvas's live region. */
  said: string
  /** The branch label under the pointer or the focus: the canvas shows its projection. */
  projecting: { fork: Id; branch: BranchIndex } | null
}

export const useGestures = create<Gestures>(() => ({ confirming: null, said: '', projecting: null }))

export const project = (fork: Id, branch: BranchIndex) => useGestures.setState({ projecting: { fork, branch } })

/** Leaving a label restores the canvas, unless the pointer or the focus already moved to another one. */
export const unproject = (fork: Id, branch: BranchIndex) => {
  const { projecting } = useGestures.getState()
  if (projecting?.fork === fork && projecting.branch === branch) useGestures.setState({ projecting: null })
}

const outcomes = (subject: Subject, ids: Iterable<Id>) =>
  [...ids].filter((id) => subject.items[id]?.kind === 'outcome').length

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Decides a fork; on an irreversible one, the first call asks and the second, with `confirmed`, decides. */
export function decide(id: Id, branch: BranchIndex, confirmed = false): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.decidedBy === 'world' || fork.chosen === branch) return
  if (fork.irreversible && !confirmed) {
    useGestures.setState({ confirming: { fork: id, branch } })
    return
  }
  useGestures.setState({ confirming: null })
  const saved = send([{ type: 'decide', fork: id, branch }])
  const after = syncState().live
  const fell = outcomes(
    display,
    [...before].filter((one) => !after.has(one)),
  )
  // Said once the owner holds it: a refused decision is never announced as made.
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? `Decided “${fork.text}”: ${fork.branches[branch].label}. ${plural(fell, 'outcome')} rejected.`
        : `Not decided: “${fork.text}” stays as it was.`,
    }),
  )
}

export function reopen(id: Id): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.chosen === null) return
  const saved = send([{ type: 'reopen', fork: id }])
  const after = syncState()
  const back = outcomes(
    after.display,
    [...after.live].filter((one) => !before.has(one)),
  )
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? `Reopened “${fork.text}”. ${plural(back, 'outcome')} back in play.`
        : `Not reopened: “${fork.text}” stays decided.`,
    }),
  )
}

/** Turns a note into a danger or a danger into a note, keeping its text, attachment and place. */
export function swapKind(id: Id): void {
  const { display, link } = syncState()
  const item = display.items[id]
  if (link === 'stopped' || (item?.kind !== 'note' && item?.kind !== 'danger')) return
  const kind = item.kind === 'note' ? 'danger' : 'note'
  const saved = send([{ type: 'set', path: `${id}.kind`, value: kind }])
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted ? `“${item.text}” is now a ${kind}.` : `Not changed: “${item.text}” stays a ${item.kind}.`,
    }),
  )
}

export const cancel = () => useGestures.setState({ confirming: null })
