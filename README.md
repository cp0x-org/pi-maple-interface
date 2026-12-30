# Maple on Ethereum · cp0x

A static React client for syrupUSDC, syrupUSDT, syrupUSDG and redeeming stSYRUP. No server-side signer, relayer or application contract. The connected browser wallet signs real Ethereum transactions.

## Run locally

Use Node 22.22.2 or a newer supported LTS release. Install with `npm ci`. The lockfile includes the vendored pi-ui distribution. Start with `npm run dev` or serve `dist/` at the site root after `npm run build`. The app uses an injected EIP-1193 provider and EIP-6963 discovery. A wallet is optional for inspecting markets.

## Container and static distribution

Run `docker build -t pi-maple-interface:0.1.0 .` from the source directory or load the supplied image with `docker load -i pi-maple-0.1.0-linux-amd64.tar`. Start a local preview with `docker run --rm -p 127.0.0.1:4173:4173 pi-maple-interface:0.1.0` and open http://127.0.0.1:4173/. The image serves static files with Caddy on port 4173 as an unprivileged user. Terminate HTTPS at the public reverse proxy. No backend credentials are required.

For a static deployment, serve the contents of the website archive from the origin root. Revalidate the HTML and unversioned files on each visit. Only successful responses for hashed files in `assets/` support immutable caching. Keep the bundled notices under `licenses/`. With the container running locally, run `node qa/hosting.mjs` to check the entry page, assets and missing-file responses on port 4173.

## Data and transactions

- The official [address registry](https://github.com/maple-labs/address-registry/blob/main/MapleAddressRegistryETH.md) supplies the reviewed addresses in `src/contracts.ts`. PublicNode and dRPC serve Ethereum reads. Pool identity, the router and withdrawal manager, permission manager and token precision are checked on chain. The application sends wallet addresses to the RPC services for balance checks and simulations.
- The [Maple integration guide](https://docs.maple.finance/integrate/ethereum-mainnet/frontend-integration) specifies GraphQL APY units and transaction methods. The client requests only pool identifiers and historical base rates from Maple. It does not send the wallet address to that endpoint. Rates are estimates reported by Maple. Balances use token units, without assuming a dollar peg.
- New lenders must obtain Maple authorization through the official application. The frontend checks the wallet's current deposit permission before offering token approval. The development tag `0:cp0x` follows Maple's convention. Production attribution and first-time partner authorization require confirmation from Maple. No partner key or authorization signature is bundled.
- Approvals target the selected router for the exact entered value, with a separate reset when USDT requires it. Deposits use the authorized route. Review and signing each require a new on-chain read and a successful simulation. Estimates can move between simulation and inclusion.
- [Withdrawal requests](https://docs.maple.finance/technical-resources/pools/withdrawal-manager) enter the pool queue. They may be partially processed. The remaining shares of a selected request can be cancelled if the contract grants permission. Automatic settlement sends assets to the owner. Manually processed shares have a separate claim action. No processing time or yield is guaranteed.
- [SYRUP staking rewards ended](https://docs.maple.finance/maple-for-token-holders/syrup-tokenomics/staking). Only redemption is exposed. No cross-chain transfers, institutional loans, swaps or new SYRUP staking.
- Pending transaction hashes and their action types are saved per account in browser storage. The status check waits for the existing transaction. If it was replaced or dropped while the tab was closed, verify the final hash and balances in the wallet. Stop tracking only clears the local reminder and form. The original transaction may still execute.
- A partial withdrawal commits to the reviewed share count. A new block can change the estimated payout. If the reviewed shares no longer cover the requested amount at confirmation, a new review is required.

## Checks

`npm test` runs the controller, ABI, receipt, validation and component tests. `npm run build` checks types and creates a static build. `npm run layout` checks that build in Chromium with uilint. The layout scenario exercises 320–2574 px views and saves screenshots under `shots/`. Browser checks require a Playwright Chromium installation outside Linux x64.

`npm run layout -- --scenario transactions` exercises confirmations and balances on desktop and mobile with the APY service unavailable. It uses a synthetic wallet and in-memory receipts, including a reverted deposit. No real requests are sent to Ethereum or to a signing service. Live settlement by Maple remains outside this test.

The pi-ui source revision and notices are in `vendor/pi-ui`. Token icons come from the cp0x Morpho interface.
