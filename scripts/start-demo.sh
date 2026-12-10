#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for dependency in node npm docker curl cloudflared; do
  if ! command -v "$dependency" >/dev/null 2>&1; then
    printf 'Missing required command: %s\n' "$dependency" >&2
    exit 1
  fi
done

if node scripts/dev.mjs status; then
  printf 'The project is already running. Stop it with npm run dev:down before starting the demo.\n' >&2
  exit 1
fi

STATE_FILE="$(mktemp)"
TUNNEL_LOG="$(mktemp)"
chmod 600 "$STATE_FILE" "$TUNNEL_LOG"
TUNNEL_PID=""
APP_PID=""
APP_STARTED=false
DATABASE_STARTED=false

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM
  if [[ -f "$STATE_FILE" ]] && grep -qx 'databaseStarted=true' "$STATE_FILE"; then
    DATABASE_STARTED=true
  fi

  if [[ "$APP_STARTED" == true ]]; then
    if [[ "$DATABASE_STARTED" == true ]]; then
      NODE_ENV=development node scripts/dev.mjs stop >/dev/null 2>&1 || true
      NODE_ENV=development node scripts/dev.mjs down >/dev/null 2>&1 || true
    else
      NODE_ENV=development node scripts/dev.mjs stop >/dev/null 2>&1 || true
    fi
    if [[ -n "$APP_PID" ]] && kill -0 "$APP_PID" 2>/dev/null; then
      kill -TERM "$APP_PID" 2>/dev/null || true
      wait "$APP_PID" 2>/dev/null || true
    fi
  elif [[ "$DATABASE_STARTED" == true ]]; then
    NODE_ENV=development node scripts/dev.mjs down >/dev/null 2>&1 || true
  fi

  if [[ -n "$TUNNEL_PID" ]] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
    kill -TERM "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
  fi
  rm -f -- "$STATE_FILE" "$TUNNEL_LOG"
  exit "$exit_code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

NODE_ENV=development node scripts/demo-preflight.mjs "$STATE_FILE"
if [[ -f "$STATE_FILE" ]] && grep -qx 'databaseStarted=true' "$STATE_FILE"; then
  DATABASE_STARTED=true
fi

LOCAL_DIR="${IHSAN_LOCAL_DIR:-.local}"
if [[ "$LOCAL_DIR" != /* ]]; then LOCAL_DIR="$ROOT/$LOCAL_DIR"; fi
WEB_PORT="$(awk -F= '$1 == "WEB_PORT" { print $2 }' "$LOCAL_DIR/dev.env")"
if [[ ! "$WEB_PORT" =~ ^[0-9]{4,5}$ ]]; then
  printf 'Invalid WEB_PORT in .local/dev.env.\n' >&2
  exit 1
fi

cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:${WEB_PORT}" >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

DEMO_TUNNEL_ORIGIN=""
for _ in $(seq 1 60); do
  if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    printf 'cloudflared stopped before creating a Quick Tunnel:\n' >&2
    cat "$TUNNEL_LOG" >&2
    exit 1
  fi
  DEMO_TUNNEL_ORIGIN="$(grep -Eo 'https://[[:alnum:]-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n 1 || true)"
  if [[ -n "$DEMO_TUNNEL_ORIGIN" ]]; then break; fi
  sleep 1
done
if [[ -z "$DEMO_TUNNEL_ORIGIN" ]]; then
  printf 'Timed out waiting for this cloudflared process to print its Quick Tunnel URL:\n' >&2
  cat "$TUNNEL_LOG" >&2
  exit 1
fi

NODE_ENV=development DEMO_TUNNEL_ORIGIN="$DEMO_TUNNEL_ORIGIN" npm run dev:up &
APP_PID=$!
APP_STARTED=true

ready=false
for _ in $(seq 1 90); do
  if ! kill -0 "$APP_PID" 2>/dev/null; then
    wait "$APP_PID" || true
    printf 'The application stopped before becoming healthy.\n' >&2
    exit 1
  fi
  if curl --silent --show-error --fail --max-time 4 \
    "$DEMO_TUNNEL_ORIGIN/api/v1/health" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  printf 'Timed out waiting for the web and API health check at %s/api/v1/health.\n' "$DEMO_TUNNEL_ORIGIN" >&2
  exit 1
fi

NODE_ENV=development DEMO_TUNNEL_ORIGIN="$DEMO_TUNNEL_ORIGIN" node scripts/demo-smoke.mjs "$DEMO_TUNNEL_ORIGIN"
printf '\nDemo web: %s\nAndroid API origin: %s\nAndroid API health: %s/api/v1/health\n' \
  "$DEMO_TUNNEL_ORIGIN" "$DEMO_TUNNEL_ORIGIN" "$DEMO_TUNNEL_ORIGIN"
printf 'Android build: cd apps/android && ./gradlew assembleDebug -PihsanApiOrigin=%s\n' "$DEMO_TUNNEL_ORIGIN"
printf 'Press Ctrl+C to stop the tunnel and application.\n'

while kill -0 "$APP_PID" 2>/dev/null; do
  if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    printf 'cloudflared stopped unexpectedly.\n' >&2
    exit 1
  fi
  sleep 2
done
wait "$APP_PID"
