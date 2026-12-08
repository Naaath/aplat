// The page: the top bar, then three columns, what is left to decide, the canvas and the sheet of what is selected; what
// the agent changed, and what went wrong. The one place that composes the features.
import { useEffect } from 'react'
import { Canvas } from '../canvas/Canvas.tsx'
import { Verdict } from '../canvas/Verdict.tsx'
import { Tools } from '../controls/Toolbar.tsx'
import { Left } from '../panels/Left.tsx'
import { Sheet } from '../panels/Sheet.tsx'
import { useLocale } from '../sync/locale.ts'
import { useSync } from '../sync/page.ts'
import styles from './app.module.css'
import { Changes } from './Changes.tsx'
import { Notice, Stopped } from './Notice.tsx'
import { TopBar } from './TopBar.tsx'
import { WORDS } from './words.ts'

export function App() {
  const lang = useLocale((state) => state.locale)
  const link = useSync((state) => state.link)
  const hint = useSync((state) => state.refusal?.hint)
  const title = useSync((state) => state.display.title)
  useEffect(() => {
    document.title = WORDS.page(title)
    document.documentElement.lang = lang
  }, [title, lang])
  // Leaving the page while a gesture is unsent loses it: the browser asks first.
  const unsent = useSync((state) => state.unsaved.length > 0 || state.pending.some((one) => one.v === null))
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsent) event.preventDefault()
    }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [unsent])
  if (link === 'refused') {
    return (
      <main className={styles.locked} aria-label={WORDS.canvas}>
        <h1>{WORDS.locked}</h1>
        <p>{hint}</p>
      </main>
    )
  }
  return (
    <div key={lang} className={`${styles.app} ${link === 'stopped' ? styles.halted : ''}`}>
      <TopBar />
      {link === 'stopped' && <Stopped />}
      <div className={styles.body}>
        <div className={styles.stage}>
          <Canvas />
          <Tools />
          <Verdict />
          <Notice />
        </div>
        <Left />
        <Sheet />
      </div>
      <Changes />
    </div>
  )
}
