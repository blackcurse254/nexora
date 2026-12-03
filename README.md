# Nexora

Persian online store (static frontend + Cloudflare-style worker with a D1 orders table).

- `public/` — frontend (HTML, CSS, JS, fonts, product catalog)
- `worker.mjs` — backend worker (`POST /api/orders`)
- `build.py` — builds `dist/` (run `python build.py`)
- `drizzle/` — database migration for the `orders` table
