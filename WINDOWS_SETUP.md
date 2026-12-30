# Windows Local Setup Guide — `D:\AI\WHATSAPP AUTOMATION`

Run these commands inside **PowerShell** on Windows to launch the WhatsApp Automation Agent & Business Campaign Studio locally on port `3095` with **real WhatsApp Web Multi-Device linking** (QR code or 8-digit phone code), **automatic real-time Gemini Auto-Replies**, and `D:\AI MANAGER` integration.

## 1. Install Dependencies
```powershell
mkdir "D:\AI\WHATSAPP AUTOMATION" -Force
cd "D:\AI\WHATSAPP AUTOMATION"
npm install
```

## 2. Configure Environment (`.env`)
```powershell
Copy-Item .env.example .env
notepad .env
```
Set your `GEMINI_API_KEY` and keep `PORT=3095`.
*(Optional: If using Meta WhatsApp Cloud API v20.0 instead of WhatsApp Web, also set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, and `WHATSAPP_VERIFY_TOKEN`, and point your Meta Webhook Callback URL to `/api/webhook/meta`.)*

## 3. Start the Local Server (`http://127.0.0.1:3095`)
```powershell
$env:PORT="3095"
npm run dev
```
Or double-click `start-windows.bat`.

## 4. Link Real WhatsApp (Scan QR Once)
1. Open `http://127.0.0.1:3095`.
2. Click **Connect WhatsApp Web (Scan QR)** in the top right.
3. Scan the live QR code (or choose **8-Digit Phone Code**) from your phone's **WhatsApp → Linked Devices → Link a Device**.
4. Credentials persist in `./.chrome_profile/baileys_auth` so it automatically reconnects on future restarts.
5. In the **Inbox Auto-Reply** tab, keep **Watcher: Active** and **Auto-Reply Mode** enabled to automatically answer real customer messages 24/7 in Bengali, English, or Hindi.

## 5. Connect `D:\AI MANAGER`
Check live health:
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:3095/api/health" -Method GET
```
Push an automated client notification:
```powershell
$body = @{
  phone = "9830012345"
  name = "Subrata Das"
  companyId = "biswaz-interior"
  message = "Nomoshkar {name}, your new 3D Home Plan render is ready for review! Let us know a good time to walk through."
  mediaPath = "D:\AI MANAGER\exports\3D_Home_Plan_Final.pdf"
  source = "ai_manager"
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://127.0.0.1:3095/api/queue" -Method POST -ContentType "application/json" -Body $body
```
