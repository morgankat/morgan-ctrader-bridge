# MORGAN INTELLIGENCE — cTrader execution gateway (v2)

This bundle adds a standalone Pepperstone cTrader Open API backend to the existing Silkline / MORGAN INTELLIGENCE research app. The frontend no longer reads `mq_tok`, `mq_sec`, `mq_lic`, or credentials from another bot. The cTrader application secret and trader access/refresh tokens are handled only by `server.js`.

## What is included

- `server.js` — Node.js backend, cTrader OAuth code exchange and refresh, encrypted token file, cTrader JSON WebSocket proxy, account/environment checks, order gates and health endpoint.
- `package.json` — backend dependencies and start/check scripts.
- `render.yaml` — Render Blueprint template (Free web service for initial testing; see persistence warning below).
- `frontend/index.html` — updated MORGAN INTELLIGENCE UI with Trading backend URL and standalone cTrader connection.
- `frontend/silkline-original.html` — original unmodified frontend backup.
- `relay/worker.js` and `relay/wrangler.toml` — existing SEC + AI relay, unchanged.

## Important operating limits

1. **Demo first.** New orders are enabled for demo only when `TRADING_ENABLED=true`. Live connection is rejected until `ALLOW_LIVE=true` is explicitly set in the backend environment.
2. **Automatic trading is disabled in the frontend.** The inherited strategy's cash-risk calculation does not correctly account for each broker symbol's contract size, account-currency conversion, margin and fees. Do not unlock live automation until that risk engine has been independently corrected and tested.
3. Manual market orders require a broker-side relative stop loss. The backend caps order volume (default `100000` cTrader volume units), open positions (default `1`) and stop distance (default `50` price units). These are hard safety ceilings, not a guarantee of a particular cash loss.
4. The app does not guarantee profit. Slippage, gaps, spread, commissions, conversion and broker execution can make losses larger than expected.
5. Render Free services sleep when idle and have ephemeral storage. Tokens may be lost after restart/redeploy, requiring reauthorization; a sleeping service is **not** suitable for unattended 24/7 execution. Continuous live operation needs an always-on host and persistent encrypted token storage. Do not pay for an upgrade until demo validation is complete.

## Deploy the backend

You can deploy this in the existing public `morgankat/silkline` repository or a separate public repository. Keep the repository public if you prefer; never commit any secret values.

Upload these bundle items into the repository root:

- `server.js`
- `package.json`
- `render.yaml`
- the complete `frontend/` folder

Keep the existing `relay/` files and deploy them to the existing Cloudflare Worker repository as before. Do not replace the SEC/AI Worker with this Node server.

In Render, create a **New Web Service** from the repository. Use:

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/health`

If using the Blueprint, review the values before applying it. The Free plan is for initial integration testing only.

## Register the cTrader application

1. Open the official cTrader Open API portal: https://openapi.ctrader.com/
2. Create/register an application and wait for approval if required.
3. Add the exact redirect URI shown by your deployed backend, in this form: `https://YOUR-BACKEND.onrender.com/auth/callback`.
4. Copy the application's Client ID and Client Secret into Render environment variables only.
5. The app requests the `trading` scope so the authorized account can place orders. Review and approve this access in the cTrader authorization page.

The redirect URI in the cTrader portal must exactly match `CTRADER_REDIRECT_URI` in Render.

## Required Render environment variables

Set these in Render → your Web Service → Environment. Never put the values in GitHub or send them in chat.

| Variable | Value |
|---|---|
| `APP_ACCESS_KEY` | Exactly 64 hexadecimal characters (32 random bytes), e.g. generate with `openssl rand -hex 32`. This is the password the MORGAN frontend prompts you for. |
| `TOKEN_ENCRYPTION_KEY` | Exactly 64 hexadecimal characters (32 random bytes). Generate securely, e.g. with `openssl rand -hex 32` on a trusted device. |
| `CTRADER_CLIENT_ID` | Your approved cTrader application Client ID. |
| `CTRADER_CLIENT_SECRET` | Your cTrader application Client Secret. Mark as secret/private in hosting settings. |
| `CTRADER_REDIRECT_URI` | Exact backend callback URL, e.g. `https://YOUR-BACKEND.onrender.com/auth/callback`. |
| `FRONTEND_URL` | `https://morgankat.github.io/silkline/` (change only if your Pages URL differs). |
| `ALLOWED_ORIGINS` | `https://morgankat.github.io` (origin only; no trailing path). |
| `TRADING_ENABLED` | `true` for demo order testing. Set `false` to stop all new orders. |
| `ALLOW_LIVE` | Keep `false` until demo tests are completed. Set `true` only when you intentionally authorize live access. |
| `ALLOW_LIVE_AUTO` | Keep `false`. The frontend auto button is locked pending proper risk sizing. |
| `MAX_ORDER_VOLUME` | Default `100000` cTrader volume units; adjust only after checking the broker's symbol volume specification. |
| `MAX_OPEN_POSITIONS` | Default `1`. |
| `MAX_SL_DISTANCE_PRICE` | Default `50` price units. |

Do not copy the sample values for the secret variables from anywhere; create your own. The backend refuses to start if required secrets are missing or malformed.

## Connect from MORGAN INTELLIGENCE

1. Deploy the backend and copy its HTTPS service URL.
2. Open the MORGAN INTELLIGENCE frontend and tap the gear (⚙).
3. Enter the backend URL in **Trading backend URL**, then save.
4. Open Trade → tap **Connect DEMO**.
5. Enter the `APP_ACCESS_KEY` you set in Render when prompted.
6. Approve the cTrader authorization page. Return to MORGAN and tap **Connect DEMO** again.
7. Choose the Pepperstone demo account if more than one is listed. Wait for balance, symbols, prices and positions to load.
8. Test only with the smallest broker-accepted demo volume. Verify that the broker shows the stop loss on the position and that the execution event/fill appears in the app.

The LIVE button remains blocked unless `ALLOW_LIVE=true`. The backend also rejects live automatic orders unless `ALLOW_LIVE_AUTO=true`; keep that false.

## Validation checklist before any live use

- OAuth works after a backend restart and token refresh works.
- Only the intended Pepperstone demo account appears in the demo connection.
- Symbol list, bid/ask, account balance, open positions and position close all match cTrader.
- Minimum volume and step-volume are checked for each instrument.
- BUY and SELL market orders are verified on demo, including broker-side SL/TP direction and actual fill prices.
- Rejected orders are displayed clearly and are never reported as filled.
- Kill switch (`TRADING_ENABLED=false`) blocks new orders but still allows closing known open positions.
- Demo tests cover disconnection, token expiry, market closure, partial fill, rejected order, spread widening and service restart.
- Cash risk, margin and account-currency conversion are independently validated before any unattended automation is enabled.

## Technical references

- cTrader authentication: https://help.ctrader.com/open-api/account-authentication/
- cTrader endpoints: https://help.ctrader.com/open-api/proxies-endpoints/
- cTrader JSON messages: https://help.ctrader.com/open-api/sending-receiving-json/
- cTrader order request fields: https://help.ctrader.com/open-api/messages/

This is an execution integration scaffold with guarded manual order routing, not a profitability claim or a claim that your broker account has already been connected. Actual connection requires your own approved cTrader app and account authorization.
