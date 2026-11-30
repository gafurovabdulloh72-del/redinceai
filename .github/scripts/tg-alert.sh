#!/usr/bin/env bash
# Adminga Telegram ogohlantirishi (GitHub Actions'dan). Sirlar yo'q bo'lsa jim o'tadi (job'ni yiqitmaydi).
#   TELEGRAM_BOT_TOKEN, ADMIN_CHAT_ID — repo secrets;  $1 — xabar matni (oddiy matn)
set -u
if [ -z "${TELEGRAM_BOT_TOKEN:-}" ] || [ -z "${ADMIN_CHAT_ID:-}" ]; then
  echo "TELEGRAM_BOT_TOKEN/ADMIN_CHAT_ID yo'q — ogohlantirish yuborilmadi"
  exit 0
fi
curl -sS -m 20 -o /dev/null -w "telegram: %{http_code}\n" \
  "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
  --data-urlencode "chat_id=${ADMIN_CHAT_ID}" \
  --data-urlencode "text=$1" \
  --data-urlencode "disable_web_page_preview=true" || true
exit 0
