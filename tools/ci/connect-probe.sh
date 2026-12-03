#!/usr/bin/env bash
set -uo pipefail

usage_text() {
  cat <<'USAGE'
connect-probe.sh <host>

Measures, from this machine, how many new TCP connections in a row one address accepts: the question behind a
check whose request got no answer from the edge after a run of answered ones. It prints paste-ready Markdown.
For <host> (its public /api/health/live) it opens, one after the other and each on a new connection:
1. 100 connections to the host's first IPv4 address, three a second;
2. at once 20 to its second address, and 20 to another site (www.google.com);
3. after 75 s, 20 more to the first address;
4. 100 requests to the first address on one kept connection;
5. 100 new connections to another site of the same network (one.one.one.one).
Each line of a series is "n, HTTP status, seconds to connect, local port", or the curl error.
Exit 0 always: it measures, it does not judge.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 1 ]] || {
  usage_text >&2
  exit 2
}
host=$1

addresses() {
  curl -fsS --max-time 10 -H 'accept: application/dns-json' "https://cloudflare-dns.com/dns-query?name=$1&type=A" |
    jq -r '.Answer[]? | select(.type == 1) | .data'
}

series() {
  local label=$1 ip=$2 name=$3 path=$4 count=$5 gap=$6 i out code failed=0 first=
  echo
  echo "### $label"
  echo
  echo '```'
  for ((i = 1; i <= count; i++)); do
    code=0
    out=$(curl -sS -o /dev/null --connect-timeout 5 --max-time 8 --resolve "$name:443:$ip" \
      -w '%{http_code} %{time_connect} %{local_port}' "https://$name$path" 2>&1) || code=$?
    if ((code != 0)); then
      failed=$((failed + 1))
      first=${first:-$i}
    fi
    echo "$i $(date -u +%T) ${out//$'\n'/ } ${code/#0/}"
    sleep "$gap"
  done
  echo '```'
  echo
  echo "$label: $failed of $count failed${first:+, the first at connection $first}."
}

kept() {
  local label=$1 ip=$2 name=$3 path=$4 count=$5 urls=() i
  for ((i = 1; i <= count; i++)); do urls+=("https://$name$path" -o /dev/null); done
  echo
  echo "### $label"
  echo
  echo '```'
  curl -sS --connect-timeout 5 --max-time 120 --resolve "$name:443:$ip" \
    -w '%{http_code} %{time_connect} %{local_port} new connections %{num_connects}\n' "${urls[@]}" 2>&1 |
    sort | uniq -c
  echo '```'
}

mapfile -t own < <(addresses "$host")
mapfile -t other < <(addresses www.google.com)
mapfile -t network < <(addresses one.one.one.one)
echo "## New connections in a row from this machine"
echo
echo "curl $(curl --version | head -n1 | cut -d' ' -f2), $(date -u +%FT%TZ), ${#own[@]} addresses of the host."

series 'first address, 100 new connections, three a second' "${own[0]}" "$host" /api/health/live 100 0.3
[[ -z ${own[1]-} ]] || series 'second address, at once after' "${own[1]}" "$host" /api/health/live 20 0.3
series 'another site, at once after' "${other[0]}" www.google.com /generate_204 20 0.3
sleep 75
series 'first address again, 75 s later' "${own[0]}" "$host" /api/health/live 20 0.3
kept 'first address, 100 requests on one kept connection' "${own[0]}" "$host" /api/health/live 100
series 'another site of the same network, 100 new connections' "${network[0]}" one.one.one.one /cdn-cgi/trace 100 0.3
exit 0
