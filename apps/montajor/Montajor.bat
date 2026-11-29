@echo off
rem Montajor — ko'chma ishga tushirgich (Windows). Hech narsa tizimga o'rnatilmaydi: hammasi shu papka ichida.
chcp 65001 >nul
title Montajor
cd /d "%~dp0"
set "UV_CACHE_DIR=%CD%\.portable\uv-cache"
set "UV_PYTHON_INSTALL_DIR=%CD%\.portable\python"
set "UV_NO_CONFIG=1"
rem Tizimdagi Python ishlatilmaydi - o'zimizniki papka ichiga yuklanadi
set "UV_PYTHON_PREFERENCE=only-managed"
set "PYTHONUTF8=1"
if not exist ".portable" mkdir ".portable"
if not exist ".portable\uv\uv.exe" (
  echo Tayyorlanmoqda: ishga tushirgich yuklanmoqda...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing 'https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip' -OutFile '.portable\uv.zip'; Expand-Archive -Force '.portable\uv.zip' '.portable\uv'; Remove-Item '.portable\uv.zip'"
  if errorlevel 1 (
    echo.
    echo XATO: yuklab bo'lmadi. Internetni tekshirib, qayta ishga tushiring.
    pause
    exit /b 1
  )
)
set "MONTAJOR_UV=%CD%\.portable\uv\uv.exe"
"%MONTAJOR_UV%" run --no-project --python 3.12 portable\boot.py %*
set "CODE=%ERRORLEVEL%"
if not "%MONTAJOR_NOPAUSE%"=="1" (
  echo.
  pause
)
exit /b %CODE%
