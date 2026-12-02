HASHTECH360 AI - Setup (Windows / Mac / Linux)

1. Node.js 20 ya naya install karein: https://nodejs.org
2. Is folder mein terminal kholein aur chalayein:   npm install
3. ".env.example" ko copy karke ".env" banayein, phir bharein:
     ADMIN_USER / ADMIN_PASS  = aap ka admin login
     ANTHROPIC_API_KEY        = console.anthropic.com se API key
4. Chalayein:   npm start      -> http://localhost:3000
5. Admin se login karke "Admin" button se team ke ID/password banayein.

LIVE KARNA (internet par):
  Cloudflare ka free tool cloudflared install karein, phir:
     cloudflared tunnel --url http://localhost:3000
  Jo https://....trycloudflare.com link mile wo team ko dein.
  (Laptop on aur server chalta rehna zaroori hai. Permanent link ke liye
   Cloudflare account + apna domain use karein.)

SECURITY: .env aur users.json kisi ko share na karein. ADMIN_PASS mazboot rakhein.
