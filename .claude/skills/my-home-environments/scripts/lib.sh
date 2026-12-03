# shellcheck shell=bash disable=SC2034 # variables here are used by the sourcing scripts

die() {
  printf '%s: %s\n' "${0##*/}" "$*" >&2
  exit 1
}

warn() {
  printf '%s: %s\n' "${0##*/}" "$*" >&2
}

require_tools() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null 2>&1 || die "missing dependency: $tool"
  done
}

resolve_env() {
  case "${1:-}" in
    staging | stg) SITE_ENV=staging SITE_HOST=home-staging.nntin.xyz ;;
    production | prod) SITE_ENV=production SITE_HOST=home.nntin.xyz ;;
    preview)
      [[ -n ${PREVIEW_HOST:-} ]] ||
        die "the preview is a pull request's own cluster in CI: set PREVIEW_HOST to its host (docs/deployment.md)"
      SITE_ENV=preview SITE_HOST=$PREVIEW_HOST
      ;;
    *) die "unknown environment '${1:-}' (use staging or production)" ;;
  esac
  SITE_BASE="https://$SITE_HOST"
}
