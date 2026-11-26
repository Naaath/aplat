import { test } from 'bun:test'
import { z } from 'zod'

test('a test imports a package the engine does not declare', () => z.parse())
