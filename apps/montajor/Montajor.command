#!/usr/bin/env bash
# Montajor — ko'chma ishga tushirgich (Linux / macOS). Hech narsa tizimga o'rnatilmaydi: hammasi shu papka ichida.
set -e
cd "$(dirname "$0")"
export UV_CACHE_DIR="$PWD/.portable/uv-cache" UV_PYTHON_INSTALL_DIR="$PWD/.portable/python" UV_NO_CONFIG=1
# Tizimdagi Python ishlatilmaydi — o'zimizniki papka ichiga yuklanadi
export UV_PYTHON_PREFERENCE="${UV_PYTHON_PREFERENCE:-only-managed}"
mkdir -p .portable
if [ ! -x .portable/uv/uv ]; then
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) T=x86_64-unknown-linux-gnu ;;
    Linux-aarch64) T=aarch64-unknown-linux-gnu ;;
    Darwin-arm64) T=aarch64-apple-darwin ;;
    Darwin-x86_64) T=x86_64-apple-darwin ;;
    *) echo "Bu tizim qo'llab-quvvatlanmaydi: $(uname -sm)"; exit 1 ;;
  esac
  echo "Tayyorlanmoqda: ishga tushirgich yuklanmoqda..."
  mkdir -p .portable/uv
  curl -fsSL "https://github.com/astral-sh/uv/releases/latest/download/uv-$T.tar.gz" | tar -xz -C .portable/uv --strip-components=1
fi
export MONTAJOR_UV="$PWD/.portable/uv/uv"
exec "$MONTAJOR_UV" run --no-project --python 3.12 portable/boot.py "$@"
