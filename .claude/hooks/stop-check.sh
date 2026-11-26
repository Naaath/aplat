#!/bin/sh
# Claude Code Stop hook: exit 2 keeps the agent working, and stderr becomes its next instruction.
input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

# The working tree as git sees it: HEAD, the status, the diff of tracked files and the content of untracked ones.
# A turn that changed none of it since the last green check ends at once.
fingerprint() {
  {
    git rev-parse HEAD
    git status --porcelain=v1 -z
    git diff HEAD --binary
    git ls-files -z --others --exclude-standard | xargs -0 git hash-object --
  } 2>/dev/null | git hash-object --stdin
}
stamp=$(git rev-parse --git-path aplat-stop-check)
current=$(fingerprint)
if [ "$current" = "$(cat "$stamp" 2>/dev/null)" ]; then
  exit 0
fi

if output=$(mise run check 2>&1); then
  printf '%s\n' "$current" >"$stamp"
  exit 0
fi
{
  echo "mise run check is red: fix it before ending the turn. Last lines:"
  printf '%s\n' "$output" | tail -n 40
} >&2
# stop_hook_active: Claude Code is already continuing because of this hook; blocking again could loop forever.
if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi
exit 2
