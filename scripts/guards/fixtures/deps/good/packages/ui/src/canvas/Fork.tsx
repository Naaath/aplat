import { decide } from '../commands/table.ts'
import { store } from '../sync/store.ts'
import { Branch } from './Branch.tsx'

export const Fork = () => [decide, store, Branch]
