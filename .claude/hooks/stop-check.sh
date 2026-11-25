#!/bin/sh
# Claude Code Stop hook: exit 2 keeps the agent working, and stderr becomes its next instruction.
# When the agent is already continuing because of this hook (stop_hook_active), report without
# blocking, so a check it cannot fix never traps it in a loop.
input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
if output=$(mise run check 2>&1); then
  exit 0
fi
{
  echo "mise run check is red: fix it before ending the turn. Last lines:"
  printf '%s\n' "$output" | tail -n 40
} >&2
if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi
exit 2
