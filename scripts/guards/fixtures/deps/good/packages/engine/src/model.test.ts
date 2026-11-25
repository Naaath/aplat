import { expect, test } from 'bun:test'
import { model } from './model.ts'

test('the model holds what is live', () => expect(model).toEqual([true]))
