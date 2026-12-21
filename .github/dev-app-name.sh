#!/usr/bin/env bash
# The name of a branch's dev app: feature/Goals_page is goals-page. Shared by the workflows that make
# and delete it, so that they always mean the same one.
set -euo pipefail
name=$(printf '%s' "${1#feature/}" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | sed 's/^-*//; s/-*$//')
test -n "$name"
printf '%s\n' "$name"
