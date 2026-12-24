#!/bin/sh
# See main.swift. Needs Xcode on a Mac.
set -e
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
out=${1:-$work/pictures}
mkdir -p "$out"
cd targets/watch
xcrun -sdk macosx swiftc -target arm64-apple-macos14.0 -swift-version 5 -o "$work/check" \
    ../../scripts/watch-check/main.swift Protocol.swift Theme.swift PlayerView.swift MessageView.swift TempoView.swift TapViews.swift
"$work/check" "$PWD/Fonts" "$out"
