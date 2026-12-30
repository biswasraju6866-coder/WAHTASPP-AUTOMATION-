@echo off
title WhatsApp Automation Studio (Port 3095)
cd /d "D:\AI\WHATSAPP AUTOMATION"
if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo [INFO] Created .env from .env.example — set GEMINI_API_KEY inside .env before starting.
)
set PORT=3095
echo Starting WhatsApp Automation Agent & Business Campaign Studio on http://127.0.0.1:3095 ...
npx tsx server.ts
pause
