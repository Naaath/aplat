// Assets embedded into the compiled standalone binary by scripts/build-binary.ts.
// Undefined when running directly from a source checkout with `bun packages/cli/src/main.ts`.
export type Embedded = {
  /** URL pathname (e.g. `/index.html`, `/assets/index-xxx.js`) -> `$bunfs` file path. */
  page: ReadonlyMap<string, string>
  /** Full text of `plugin/skills/aplat/SKILL.md`. */
  skill: string
}

declare global {
  var aplatEmbedded: Embedded | undefined
}

export function embedded(): Embedded | undefined {
  return globalThis.aplatEmbedded
}
