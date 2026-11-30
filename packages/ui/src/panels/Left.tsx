// The left column's three tabs: what is left to decide, every box of the subject as a tree, and the report so far.
import { useRef, useState, type KeyboardEvent } from 'react'
import { Layers } from './Layers.tsx'
import { Ranking } from './Ranking.tsx'
import { Report } from './Report.tsx'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const TABS = { ranking: Ranking, layers: Layers, report: Report }
type Tab = keyof typeof TABS
const ORDER: readonly Tab[] = ['ranking', 'layers', 'report']
const STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: ORDER.length - 1 }

export function Left() {
  const [tab, setTab] = useState<Tab>('ranking')
  const list = useRef<HTMLDivElement>(null)
  const Shown = TABS[tab]
  const move = (event: KeyboardEvent) => {
    const step = STEP[event.key]
    const next = step === undefined ? undefined : ORDER[(ORDER.indexOf(tab) + step) % ORDER.length]
    if (!next) return
    event.preventDefault()
    setTab(next)
    list.current?.querySelector<HTMLElement>(`#tab-${next}`)?.focus()
  }
  return (
    <div className={styles.left}>
      <div ref={list} className={styles.tabs} role="tablist" aria-label={WORDS.left.tabs} onKeyDown={move}>
        {ORDER.map((one) => (
          <button
            key={one}
            id={`tab-${one}`}
            type="button"
            role="tab"
            aria-selected={tab === one}
            aria-controls="tab-panel"
            tabIndex={tab === one ? 0 : -1}
            onClick={() => setTab(one)}
          >
            {WORDS.left[one]}
          </button>
        ))}
      </div>
      <div id="tab-panel" className={styles.panel} role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <Shown />
      </div>
    </div>
  )
}
