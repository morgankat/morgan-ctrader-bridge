# MORGAN INTELLIGENCE — Pepperstone cTrader

This repository is prepared for the MORGAN INTELLIGENCE V3 application.

## Add the application archive
Upload the downloaded file named `MORGAN_INTELLIGENCE_V3.zip` to the repository root. The root Dockerfile extracts it and installs the Node.js app during the image build.

## Required environment variables
Set these as private environment variables in the hosting provider. Never commit real credentials:
- CTRADER_CLIENT_ID
- CTRADER_CLIENT_SECRET
- CTRADER_REDIRECT_URI
- APP_BASE_URL
- SESSION_SECRET
- PORT (usually supplied by the host)

## Safety
Demo is the default environment. Live trading must remain explicitly armed by the operator. The package requires broker-connected demo verification before live use.

Created and developed by MORGAN KATS.
