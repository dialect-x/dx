#!/usr/bin/env bash
# Captures the diagnostic on the process host's output channel and keeps stdout separate.
exec "$1" check "$2" 2>&1 >"$3"
