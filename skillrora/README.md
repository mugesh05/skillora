# Skillrora

Crypto-escrow freelance marketplace. React 18 + Vite frontend, Express + `node:sqlite` backend (Node >= 22.5).

## Run locally

    npm install
    cp .env.example .env        # optional - dev works without it (ephemeral JWT secret)
    npm run build               # builds the frontend into dist/
    npm start                   # API + built app on http://localhost:5000

Development with hot reload: `npm start` in one terminal (API on :5000) and `npm run dev` in another (UI on :5173, proxies /api).

Demo accounts (dev only; in production random passwords are generated and logged once, or set `ADMIN_PASSWORD` / `DEMO_PASSWORD`):
- admin: `admin@skillrora.com` / `SkillroraAdmin123!`
- seeded buyers & sellers: password `Skillrora123!`

## Escrow modes

`ESCROW_MODE=simulated` (default when no real `ESCROW_ADDRESS` + RPC is configured): the whole order flow works - deposit, deliver, accept, release, dispute - without touching a blockchain. `GET /api/payments/escrow/config` reports the active mode.

`ESCROW_MODE=onchain`: deposits are verified against the RPC for the order's network (token, amount and recipient come from the order/server, never from the client). Needs `ESCROW_ADDRESS`, `RPC_*`, token addresses (`POLYGON_USDT`, ...), and `PRIVATE_KEY` for releases. Note: the repo has no escrow smart contract yet - release calls `release()` on `ESCROW_ADDRESS`.

## Tests

Start the server on a fresh DB, then run the end-to-end suite (77 checks: auth, orders, escrow, milestones, offers, disputes, chat, sockets):

    SQLITE_PATH=/tmp/test.db PORT=5000 npm start &
    npm run test:e2e

## Deploy on Render

`render.yaml` is included (build uses `--include=dev` because Vite is a devDependency). Set `APP_URL` to your public URL. Migrations run automatically on start.
