import { expect, test } from 'bun:test'
import { replay } from './patch.ts'
import { FILING, path, session } from './testing.ts'

test('replaying from a subject continues it with the entries that follow, as the owner does', () => {
  const s = session(FILING)
  s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Filing' }])
  expect(replay(s.log.slice(-1), replay(s.log.slice(0, -1)))).toEqual(replay(s.log))
})

test('replaying from a snapshot skips the entries it already holds, so the subject never goes back', () => {
  const s = session(FILING)
  s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Filing' }])
  s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Automatic filing' }])
  const snapshot = replay(s.log)
  expect(replay(s.log.slice(-2, -1), snapshot)).toEqual(snapshot)
  expect(replay(s.log, replay(s.log.slice(0, 2)))).toEqual(snapshot)
})
