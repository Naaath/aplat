import { readFileSync } from 'node:fs'
import { expect } from 'bun:test'
import { z } from 'zod'
import { serve } from '../../cli/src/main.ts'
import fc from 'fast-check'

export const model = [readFileSync, expect, z, serve, fc]
