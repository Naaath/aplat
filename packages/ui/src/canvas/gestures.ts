// The user's decisions as the canvas takes them: a branch hovered or focused shows what deciding it would reject,
// an irreversible fork asks a second gesture that quotes its pre-mortem, and each decision is announced with what it
// rejected.
import { verdict, type BranchIndex, type Id, type Subject } from '@aplat/engine'
import { create } from 'zustand'
import { send, syncState } from '../sync/page.ts'

type Gestures = {
  /** The irreversible decision waiting for its second gesture. */
  confirming: { fork: Id; branch: BranchIndex } | null
  /** The last announcement, read out by the canvas's live region. */
  said: string
  /** The branch label under the pointer, and the one with the focus: the canvas shows the first one's projection. */
  pointer: Projecting | null
  focus: Projecting | null
}

type Projecting = { fork: Id; branch: BranchIndex }

export const useGestures = create<Gestures>(() => ({ confirming: null, said: '', pointer: null, focus: null }))

/** The branch whose projection shows: the one under the pointer, else the one with the focus. */
export const projected = ({ pointer, focus }: Gestures) => pointer ?? focus

export const project = (by: 'pointer' | 'focus', fork: Id, branch: BranchIndex) =>
  useGestures.setState({ [by]: { fork, branch } })

export const unproject = (by: 'pointer' | 'focus') => useGestures.setState({ [by]: null })

const outcomes = (subject: Subject, ids: Iterable<Id>) =>
  [...ids].filter((id) => subject.items[id]?.kind === 'outcome').length

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The verdict as it is said when it appears: the one outcome, or how many are still possible. */
function decidedLine(subject: Subject): string {
  const found = verdict(subject)
  if (!found) return ''
  const [only, ...others] = found.outcomes
  const text = only && others.length === 0 ? subject.items[only]?.text : undefined
  return `Everything is decided: ${text ?? `${plural(found.outcomes.length, 'outcome')} still possible`}.`
}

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
  const { live: after, display: decided } = syncState()
  // The decision that leaves nothing open says so, since the verdict panel takes no focus.
  const verdictLine = verdict(display) ? '' : decidedLine(decided)
  const fell = outcomes(
    display,
    [...before].filter((one) => !after.has(one)),
  )
  // Said once the owner holds it: a refused decision is never announced as made.
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? `Decided “${fork.text}”: ${fork.branches[branch].label}. ${plural(fell, 'outcome')} rejected.${verdictLine ? ` ${verdictLine}` : ''}`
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
