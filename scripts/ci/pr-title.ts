import process from 'node:process'

// PRs are squash-merged: the title becomes the commit subject on main.
export const TYPES = ['feat', 'fix', 'refactor', 'perf', 'test', 'docs', 'ci', 'chore']

const TITLE = new RegExp(`^(${TYPES.join('|')})\\([a-z0-9-]+\\): \\S`)

export const isConventional = (title: string) => TITLE.test(title)

// CI passes the title in PR_TITLE: as an argument, mise would take a title like `-h` for its own flag.
if (import.meta.main) {
  const title = process.env.PR_TITLE ?? process.argv[2] ?? ''
  if (isConventional(title)) {
    console.log(`PR title follows type(scope): summary.`)
  } else {
    console.log(
      `::error title=PR title::"${title}" is not type(scope): summary. Fix: edit the PR title, with a type among ${TYPES.join(', ')} and a lowercase scope, then re-run the job.`,
    )
    process.exit(1)
  }
}
