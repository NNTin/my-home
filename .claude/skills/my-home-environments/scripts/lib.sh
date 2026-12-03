# shellcheck shell=bash disable=SC2034 # variables here are used by the sourcing scripts

AUTH_HOST=auth.nntin.xyz
SITE_TOKEN_REFRESH_SECONDS=${SITE_TOKEN_REFRESH_SECONDS:-300}
SITE_AUTH_CACHE_DIR=${SITE_AUTH_CACHE_DIR:-${XDG_RUNTIME_DIR:-$HOME/.cache}/my-home-agent-auth}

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

auth_header() {
  printf 'Authorization: Bearer %s\n' "$1"
}

ensure_cache_dir() {
  (umask 077 && mkdir -p "$SITE_AUTH_CACHE_DIR") || die "cannot create $SITE_AUTH_CACHE_DIR"
  chmod 700 "$SITE_AUTH_CACHE_DIR"
}

redact() {
  local text secret
  text=$(sed -E \
    -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/[redacted-jwt]/g' \
    -e 's/(gh[opsur]_|github_pat_)[A-Za-z0-9_]+/[redacted-github-token]/g')
  for secret in "${GH_TOKEN:-}" "${GITHUB_TOKEN:-}" "${GITHUB_AUTH_TOKEN:-}" "${SITE_TOKEN:-}"; do
    [[ ${#secret} -ge 8 ]] && text=${text//"$secret"/[redacted]}
  done
  printf '%s\n' "$text"
}
