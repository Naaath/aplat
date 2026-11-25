import { readFile } from 'node:fs/promises'
import { live } from '../../engine/src/model.ts'

export const serve = [readFile, live]
