#!/bin/sh
# AGENTS.md §6 hygiene gate: staged diff must not add private keys or hardcoded addresses.
# Generated fixtures (deployments.json, *-test-vector.json) and test dirs hold public data and are exempt.
# README.md is exempt from the address check only: AGENTS.md §7 requires its Live Deployments table to mirror
# deployments.json.
set -u
found=0
if git diff --cached -U0 -- . ':!**/*-test-vector.json' ':!**/tests/**' ':!scripts/check-hygiene.sh' | grep -nE '^\+.*(0x[0-9a-fA-F]{64}|302e020100|3030020100|-----BEGIN)'; then
  echo "hygiene: staged diff adds what looks like a private key" >&2; found=1
fi
if git diff --cached -U0 -- . ':!packages/shared/deployments.json' ':!README.md' ':!**/*-test-vector.json' ':!**/test/**' ':!**/tests/**' \
  | grep -nE '^\+.*0x[0-9a-fA-F]{40}'; then
  echo "hygiene: staged diff hardcodes an address outside deployments.json, tests or vectors" >&2; found=1
fi
exit $found
