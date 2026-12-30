# MORGAN INTELLIGENCE — Pepperstone cTrader

This repository contains the MORGAN INTELLIGENCE V3 application package.

## Deployment
The source archive is stored as `MORGAN_INTELLIGENCE_V3.zip.b64`. The root Dockerfile decodes and extracts it during image build, then runs the Node.js service.

## Required environment variables
Configure these in the hosting provider's secret/environment settings; never commit real credentials:
- CTRADER_CLIENT_ID
- CTRADER_CLIENT_SECRET
- CTRADER_REDIRECT_URI
- APP_BASE_URL
- SESSION_SECRET
- PORT (hosting platform usually supplies this)

## Safety
Demo is the default environment. Live trading must remain explicitly armed by the operator. This code has passed local syntax and strategy unit checks, but still requires broker-connected demo verification before live use.

Created and developed by MORGAN KATS.
