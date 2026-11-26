import { expect, test } from 'bun:test'
import fc from 'fast-check'
import { model } from './model.ts'

test('the model holds what is live', () => fc.assert(fc.property(fc.boolean(), () => expect(model).toEqual([true]))))
