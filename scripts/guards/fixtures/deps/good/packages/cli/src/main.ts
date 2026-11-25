import { readFile } from 'node:fs/promises'
import { file } from 'bun'
import { live } from '@aplat/engine'

export const serve = [readFile, file, live]
