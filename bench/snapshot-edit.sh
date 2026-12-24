#!/usr/bin/env bash
exec bash "$(dirname -- "$0")/adapter-driver.sh" snapshot-edit "$@"
