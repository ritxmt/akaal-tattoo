# Akaal Tattoo – website + backend

Node.js + Express + SQLite. One command runs the site, the API and the admin page.

## Run
1. Install Node.js 18 or newer.
2. In this folder: `npm install`
3. Start: `ADMIN_PASSWORD=your-strong-password npm start`
   (Windows PowerShell: `$env:ADMIN_PASSWORD="your-strong-password"; npm start`)
4. Website: http://localhost:3000  ·  Admin: http://localhost:3000/admin.html

## What is stored (file `akaal.db`)
- `appointments` – booking form submissions (status: new / confirmed / done / cancelled)
- `messages` – visitor ↔ artist chat (visitor gets a private token in their browser)
- `tattoos` – gallery photos with title, category, price and size (images in `public/uploads/`)

## Admin page
Login with ADMIN_PASSWORD. Tabs: Requests, Chats (reply to visitors), Designs (add/edit/delete photos, price, size).

## Going live
Host on any Node host with a persistent disk (VPS, Render, Railway). Keep `akaal.db` and `public/uploads/` on that disk and back them up. Use HTTPS and a strong ADMIN_PASSWORD.
