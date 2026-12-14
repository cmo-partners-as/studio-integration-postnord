# PostNord service points and shipment booking

Node.js code that finds the nearest PostNord service point or parcel locker for a postcode, then books a PostNord parcel and saves the label as a PDF. Booking is a dry run until you add `--yes`.

Part of the CMO Studio integrations catalog. MIT licensed, no dependencies, Node.js 22 or newer.

## When to use it

A Norwegian webshop that ships with PostNord and wants to send the parcel to the nearest parcel locker, or to a pickup point when there is no locker nearby. We do exactly this in our own webshop after a customer pays.

## How it is built, and what is verified

- **Default path: through Shipmondo.** Shipmondo sells PostNord products on its own agreement, and its API is public and documented as OpenAPI. Service points (`/service_point/service_points`), booking (`POST /shipments`) and labels all go there. This path is verified against Shipmondo's official OpenAPI spec and covered by tests with a fake server. You need a Shipmondo account.
- **Optional direct lookup at PostNord** (`--direct`): the endpoint `GET https://api2.postnord.com/rest/businesslocation/v5/servicepoint/findNearestByAddress.json` with an `apikey` query parameter comes from a third-party API catalog. PostNord's own developer pages need a login and we could not read them, so this part is **not verified**. The response reader is tolerant and `--raw` shows the untouched answer so you can adjust it. Also not covered: PostNord's own booking and label API (it needs a customer agreement and a login to read its docs). If you have a PostNord agreement, read their documentation and replace the booking part.
- Product codes `PN_MB` (parcel locker) and `PN_MC` (pickup point) are the ones that work for our account. Check yours with `GET /products?carrier_code=post_nord` (the `products` command in the `shipmondo` example).

## Setup

1. Shipmondo account and API credentials: Shipmondo > Settings > Integrations > API. Test in the sandbox first: https://shipmondo.dev/docs/sandbox
2. Copy `.env.example` to `.env`, fill it in, then load it: `set -a; source .env; set +a`.
3. Copy `shipment.example.json` and put in your own sender, receiver and parcel (weight in grams, sizes in cm).

## Run locally

```bash
node cli.js service-points --zip 0150 --city Oslo
node cli.js book shipment.example.json            # dry run: shows the chosen service point and the request
node cli.js book shipment.example.json --yes      # books and saves label-<reference>.pdf
npm test                                          # fake server, books nothing
```

## How the choice works

1. Ask for the nearest `PN_MB` (parcel locker) for the receiver's address.
2. If there is none, Shipmondo would reject the booking, so ask for the nearest `PN_MC` (pickup point) instead.
3. Send the id as `service_point_id`. If nothing is found at all, set `automatic_select_service_point`.
4. Services that the product requires (from `GET /products`) are added to `service_codes`.
5. Before booking, look up `reference`. The same order never gets two shipments.
6. The tracking link is `https://tracking.postnord.com/no/?id=<package number>`.

## Deploy on CMO Studio

This is a library and command line tool, not a web app, so it has no Deploy button. Browse the template gallery at https://studio.cmopartners.co/templates/ . To use it in a CMO Studio project, copy `postnord.js` into your app, set the Shipmondo variables in the project settings and call `bookParcel({... yes: true})` once per paid order.

## For AI agents

- Files to adapt: `postnord.js` (`servicePoints`, `chooseServicePoint`, `bookParcel`) and `shipment.example.json` (input shape). `cli.js` is for manual runs.
- Set `SHIPMONDO_API_USER` and `SHIPMONDO_API_KEY` in CMO Studio with `request_env_values` (the person pastes them, you never see them), then check with `list_env`. Only if the person has a PostNord developer key: `POSTNORD_API_KEY`.
- Pitfalls:
  - Never copy credentials from any config or chat; ask with `request_env_values`.
  - Book once per paid order. Do not retry blindly: an "ambiguous" error means the shipment may exist already, so check Shipmondo for the reference first.
  - Without a service point, locker products fail. Keep the fallback to the pickup product.
  - A parcel locker has size and weight limits; check the product's limits (`GET /products`) against your parcel before you choose the locker product.
  - The direct PostNord lookup is unverified: treat it as a starting point, not as proven.
  - Label PDFs contain the customer's address: keep them private.

## Docs this example is written from

- Shipmondo OpenAPI (official): https://app.shipmondo.com/api/public/v3/openapi.json , docs https://shipmondo.dev
- PostNord developer portal (login needed, not read): https://developer.postnord.com . Service Point API v5 is listed at https://developer.postnord.com/apis/details?systemName=location-v5-servicepoints
- Third-party catalog entry used for the direct path (unverified): https://jentic.com/apis/postnord.com/postnord

## Credit

Built by CMO Partners. **Used in:** [Badstueshop](https://badstueshop.no/).
