#!/bin/sh
# Claude Code Stop hook: exit 2 keeps the agent working, and stderr becomes its next instruction.
input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
if output=$(mise run check 2>&1); then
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
