#!/usr/bin/env bash
# Bulut sessiyada (claude.ai/code) BIR MARTALIK sinov: botni shu konteynerda ishga tushiradi.
# Kerak: muhit o'zgaruvchilari MONTAJOR_BOT_TOKEN va MONTAJOR_CLAUDE_KEY (muhit sozlamalarida, foydalanuvchi o'zi kiritadi).
# Cheklov: bu yerda Telegram'ga faqat oddiy Bot API orqali ulanadi — fayl 20 MB gacha (kattasi: data/kirish + /papka).
set -e
cd "$(dirname "$0")"
if [ -z "$MONTAJOR_BOT_TOKEN" ] || [ -z "${MONTAJOR_CLAUDE_KEY:-$ANTHROPIC_API_KEY}" ]; then
  echo "MONTAJOR_BOT_TOKEN va MONTAJOR_CLAUDE_KEY muhit o'zgaruvchilari topilmadi (muhit sozlamalariga qo'shib, yangi sessiya oching)."
  exit 1
fi
# Yuz aniqlash (MediaPipe) uchun tizim kutubxonalari
if ! ldconfig -p | grep -q "libEGL.so.1"; then
  (apt-get update -qq && apt-get install -y -qq libegl1 libgles2 libgl1) >/dev/null 2>&1 || echo "DIQQAT: libegl o'rnatilmadi — yuz aniqlash ishlamasligi mumkin"
fi
# To'g'ridan-to'g'ri (MTProto) ulanish bu muhitda yopiq — oddiy Bot API ishlatiladi
unset TELEGRAM_API_ID TELEGRAM_API_HASH TELEGRAM_API_BASE
export UV_CACHE_DIR="$PWD/.portable/uv-cache" UV_NO_CONFIG=1 UV_PYTHON_PREFERENCE=system
export MONTAJOR_UV="$(command -v uv)"
exec "$MONTAJOR_UV" run --no-project --python 3.12 portable/boot.py "$@"
