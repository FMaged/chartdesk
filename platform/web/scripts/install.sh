#!/usr/bin/env bash
# Installs the newest Chartdesk release for the current user on Linux, or goes back
# to the version before it. Your data in ~/.chartdesk is not touched.
# Usage: install.sh [--rollback]
# CHARTDESK_RELEASES can name another releases page, such as a copy in your network.
set -euo pipefail

releases=${CHARTDESK_RELEASES:-https://github.com/FMaged/chartdesk/releases}
root=$HOME/.local/share/chartdesk
command=$HOME/.local/bin/chartdesk
# Only a start command that this script wrote contains this text.
own_command=.local/share/chartdesk/current
# A release is about 40 MB packed and 130 MB unpacked.
needed_mb=500

usage() { printf 'Usage: %s [--rollback]\n' "${0##*/}"; }
say() { printf '%s\n' "$1" >&2; }
die() { say "${0##*/}: $1"; exit "${2:-1}"; }

installed_versions() {
  find "$root" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended \
    -regex '.*/[0-9]+\.[0-9]+\.[0-9]+' -printf '%f\n' | sort --version-sort
}

current_version() {
  if [ -L "$root/current" ]; then readlink "$root/current"; fi
}

# Renaming replaces the link in one step, so it always points to a full version.
switch_to() {
  ln -s "$1" "$work/current"
  mv --no-target-directory "$work/current" "$root/current"
}

check_computer() {
  local tool
  for tool in curl tar sha256sum node; do
    command -v "$tool" >/dev/null || die "$tool is missing, please install it"
  done
  node -e 'process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)' ||
    die "Chartdesk needs Node.js 24 or newer, this is $(node --version)"
  if [ -e "$command" ] && ! grep -qF "$own_command" "$command"; then
    die "$command belongs to another program, please move it away first"
  fi
}

download() {
  curl --fail --silent --show-error --location --retry 3 --output "$work/$2" \
    "$releases/download/v$1/$2" || die "could not download $2"
}

fetch_version() {
  local version=$1 file="chartdesk-$1.tar.gz" free_kb
  free_kb=$(df --output=avail -k "$root" | tail -n 1)
  [ "$free_kb" -ge $((needed_mb * 1024)) ] ||
    die "not enough disk space: $needed_mb MB needed, $((free_kb / 1024)) MB free"
  say "Downloading Chartdesk $version ..."
  download "$version" "$file"
  download "$version" "$file.sha256"
  (cd "$work" && sha256sum --check --status "$file.sha256") ||
    die "$file is damaged: its SHA-256 is wrong. Nothing was installed"
  mkdir "$work/app"
  tar -xzf "$work/$file" -C "$work/app" --no-same-owner || die "could not unpack $file"
  mv --no-target-directory "$work/app" "$root/$version"
}

write_command() {
  cat >"$work/chartdesk" <<'SCRIPT'
#!/bin/sh
# Starts Chartdesk. Written by its install.sh, which replaces this file.
exec node "$HOME/.local/share/chartdesk/current/server/main.js"
SCRIPT
  mkdir -p "${command%/*}"
  install -m 0755 "$work/chartdesk" "$command"
}

remove_other_versions() {
  local old
  while IFS= read -r old; do
    case "$old" in
      "$1" | "$2") ;;
      *)
        rm -rf -- "${root:?}/${old:?}"
        say "Removed the old version $old."
        ;;
    esac
  done < <(installed_versions)
}

install_newest() {
  local page version before
  check_computer
  page=$(curl --fail --silent --show-error --location --retry 3 --output /dev/null \
    --write-out '%{url_effective}' "$releases/latest") ||
    die "could not reach $releases"
  # The address ends with the tag of the newest release, e.g. ".../tag/v0.1.6".
  version=${page##*/v}
  [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "found no release at $releases"

  before=$(current_version)
  [ -d "$root/$version" ] || fetch_version "$version"
  write_command
  if [ "$before" = "$version" ]; then
    say "Chartdesk $version is already the newest version."
    return
  fi
  switch_to "$version"
  remove_other_versions "$version" "$before"
  say "Chartdesk $version is installed. Start it with: chartdesk"
  [ -z "$before" ] || say "If it is running now, stop it and start it again."
  case ":$PATH:" in
    *":${command%/*}:"*) ;;
    *) say "${command%/*} is not in your PATH, so use the full path: $command" ;;
  esac
}

roll_back() {
  local current version before=
  current=$(current_version)
  [ -n "$current" ] || die "Chartdesk is not installed"
  while IFS= read -r version; do
    [ "$version" != "$current" ] || break
    before=$version
  done < <(installed_versions)
  [ -n "$before" ] || die "there is no version older than $current here"
  switch_to "$before"
  say "Went back from Chartdesk $current to $before. Stop it and start it again."
  say "If $before cannot read the newer database, it does not start and changes nothing."
  say "Then run ${0##*/} without --rollback to return to the newest version."
}

action=install_newest
while [ "$#" -gt 0 ]; do
  case "$1" in
    --rollback) action=roll_back ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" 2 ;;
  esac
  shift
done

mkdir -p "$root"
# Inside the root, so that finished parts can be renamed into place.
work=$(mktemp -d "$root/.work.XXXXXX")
trap 'rm -rf "$work"' EXIT
"$action"
