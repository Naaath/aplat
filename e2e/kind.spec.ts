// The user corrects the agent's category: one click turns a note into a danger, and a danger back into a note.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const NOTE = 'Two funders out of five publish an API.'
const SUBJECT = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
  { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'f1' } },
]

/** The attachment line's colour, and the colour of the kind its box writes. */
const colours = (page: Page, name: string) =>
  Promise.all([
    page
      .locator('.react-flow__edge[data-id="n1.on"] path')
      .first()
      .evaluate((el) => getComputedStyle(el).stroke),
    box(page, name)
      .getByText(/^(Note|Danger)$/)
      .evaluate((el) => getComputedStyle(el).color),
  ])

test('one click turns an agent’s note into a danger, kept by the owner, and the keyboard turns it back', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Kinds', SUBJECT))
    await box(page, `Note: ${NOTE}`).hover()
    await page.getByRole('button', { name: `Make “${NOTE}” a danger` }).click()

    const danger = box(page, `Danger: ${NOTE}`)
    await expect(danger).toBeVisible()
    await expect(danger.getByText('Danger', { exact: true })).toBeVisible()
    await expect.poll(() => colours(page, `Danger: ${NOTE}`).then(([line, kind]) => line === kind)).toBe(true)

    // The owner wrote it: a reload draws a danger. Turning it back takes the keyboard as well.
    await page.reload()
    await box(page, `Danger: ${NOTE}`).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: `Make “${NOTE}” a note` })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(box(page, `Note: ${NOTE}`)).toBeVisible()
    await expect.poll(() => colours(page, `Note: ${NOTE}`).then(([line, kind]) => line === kind)).toBe(true)
  } finally {
    owner.stop()
  }
})

type Rect = { x: number; y: number; width: number; height: number }
const apart = (a?: Rect | null, b?: Rect | null) =>
  !!a && !!b && (a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)

test('the swap button never covers a note’s text, its creator or its New mark, and New never touches its kind', async ({
  page,
}) => {
  const texts = [
    'One line.',
    'Batch needs a nightly job.',
    'Two funders out of five publish an API, the other three send spreadsheets by email every month.',
  ]
  const owner = agent()
  try {
    // Notes the agent adds after a Done are marked New.
    await page.goto(owner.start('Kinds', SUBJECT.slice(0, 3)))
    await page.getByRole('button', { name: 'Done · send this round to the agent' }).click()
    const notes = texts.map((text, i) => ({ type: 'create', id: `n${i + 1}`, item: { kind: 'note', text, on: 'f1' } }))
    expect(owner.apply(notes).code).toBe(0)
    await settled(page)
    // The button keeps its place while hidden, so where it is drawn is where hover or focus shows it.
    const clear = await Promise.all(
      texts.map(async (text) => {
        const note = box(page, `Note: ${text}`)
        const [button, kind, ...others] = await Promise.all(
          [
            note.getByRole('button', { name: `Make “${text}” a danger` }),
            note.getByText('Note', { exact: true }),
            note.getByText(text),
            note.getByText('by the agent'),
            note.getByText('New'),
          ].map((one) => one.boundingBox()),
        )
        return [text, others.every((other) => apart(button, other)) && apart(kind, others.at(-1) ?? null)]
      }),
    )
    expect(clear).toEqual(texts.map((text) => [text, true]))
  } finally {
    owner.stop()
  }
})
