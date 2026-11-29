# Montajor agent: Telegram bot + Claude tsikli + montaj asboblari (ffmpeg, Whisper, MediaPipe, Remotion)
FROM python:3.12-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive PIP_NO_CACHE_DIR=1 PYTHONUNBUFFERED=1 LANG=C.UTF-8 TZ=Asia/Tashkent

# ffmpeg, Node 22 (Remotion), Chrome Headless Shell va MediaPipe uchun kutubxonalar, shriftlar
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg curl ca-certificates gnupg tzdata fonts-dejavu-core fonts-noto-color-emoji \
      libegl1 libgles2 libgl1 libglib2.0-0 \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
      libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

# Remotion + render brauzeri (yig'ish paytida yuklanadi — ish vaqtida internet kerak bo'lmaydi)
COPY remotion/package.json remotion/package-lock.json remotion/
RUN cd remotion && npm ci --no-audit --no-fund \
    && node -e "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('brauzer tayyor'))"

COPY . .
RUN chmod +x toolkit/bin/mt && ln -s /app/toolkit/bin/mt /usr/local/bin/mt \
    # Yuz modeli (3,7 MB) tasvirga kiritiladi; Whisper modeli (1,6 GB) birinchi transkriptda /data ga yuklanadi
    && mkdir -p toolkit/models \
    && curl -fsSL -o toolkit/models/face_landmarker.task \
       https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task

ENV MONTAJOR_DATA=/data MONTAJOR_PYTHON=python3 HF_HOME=/data/.cache/hf MONTAJOR_BUNDLE_DIR=/data/.cache/bundle
VOLUME /data
CMD ["python", "-m", "montajor"]
