// flock(2) through bun:ffi: Bun has no flock (ADR 0001). The kernel holds the lock for the life of the open file
// and drops it however the process ends, in any PID namespace.
import { dlopen, FFIType } from 'bun:ffi'
import { closeSync, openSync } from 'node:fs'
import process from 'node:process'

// The C library that exports flock on each platform. LOCK_EX and LOCK_NB have the same values on Linux and macOS.
const LIBC: Partial<Record<NodeJS.Platform, string>> = { linux: 'libc.so.6', darwin: 'libSystem.B.dylib' }
const LOCK_EX = 2
const LOCK_NB = 4

let libc: { symbols: { flock: (fd: number, operation: number) => number } } | undefined

function flock(fd: number, operation: number): number {
  const name = LIBC[process.platform]
  if (!name) throw new Error(`aplat has no flock on ${process.platform}: add its C library to LIBC in flock.ts`)
  libc ??= dlopen(name, { flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } })
  return libc.symbols.flock(fd, operation)
}

/** Takes the exclusive lock on `file` without waiting: the open descriptor that holds it, or `null` if it is held. */
export function tryLock(file: string): number | null {
  const fd = openSync(file, 'a', 0o600)
  if (flock(fd, LOCK_EX | LOCK_NB) === 0) return fd
  closeSync(fd)
  return null
}

/** Closing the descriptor releases the lock. */
export function unlock(fd: number): void {
  closeSync(fd)
}
