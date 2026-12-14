// PostNord: nearest service points, and booking with a label.
//
// Default path (verified against Shipmondo's official OpenAPI, https://app.shipmondo.com/api/public/v3/openapi.json):
//   service points and booking go through Shipmondo, which sells PostNord products on its own agreement.
// Optional path (NOT verified against PostNord's own documentation, see README):
//   servicePointsDirect() calls PostNord's Service Point API with your own PostNord API key.

const smBase = () => (process.env.SHIPMONDO_API_URL || 'https://app.shipmondo.com/api/public/v3').replace(/\/+$/, '');

async function sm(method, path, { query, body } = {}) {
  if (!process.env.SHIPMONDO_API_USER || !process.env.SHIPMONDO_API_KEY) throw new Error('SHIPMONDO_API_USER and SHIPMONDO_API_KEY must be set');
  const url = new URL(smBase() + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const auth = Buffer.from(`${process.env.SHIPMONDO_API_USER}:${process.env.SHIPMONDO_API_KEY}`).toString('base64');
  let res;
  try {
    res = await fetch(url, { method, signal: AbortSignal.timeout(30_000), headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw Object.assign(new Error(`Shipmondo did not answer (${e.message}). The request may or may not have arrived: check Shipmondo before you try again.`), { ambiguous: true });
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`Shipmondo ${res.status}: ${String((json && (json.error || json.message)) || text.slice(0, 200)).slice(0, 300)}`);
  return json;
}

// Our default PostNord products on Shipmondo. Codes depend on your account: check them with
// GET /products?carrier_code=post_nord (the shipmondo example's `products` command).
export const PRODUCTS = {
  locker: 'PN_MB', // parcel locker (pakkeautomat)
  pickup: 'PN_MC', // service point / pickup point (hentested)
};

// Nearest service points for a product, by postcode. Postcode is required, city and street make it more exact.
export async function servicePoints({ product = PRODUCTS.locker, country = 'NO', zipcode, city, address, quantity = 5 }) {
  const list = await sm('GET', '/service_point/service_points', { query: { product_code: product, country_code: country, zipcode, city, address, quantity } });
  return (Array.isArray(list) ? list : []).map((p) => ({
    id: String(p.id), name: p.name, address: p.address, zipcode: p.zipcode, city: p.city, type: p.type, distance: p.distance, carrier: p.carrier_code,
  }));
}

// Required services for a product (some products need e.g. a notification service). Taken from GET /products.
async function requiredServices(code) {
  const list = await sm('GET', '/products', { query: { product_code: code, sender_country_code: 'NO', receiver_country_code: 'NO' } });
  const p = (Array.isArray(list) ? list : []).find((x) => x && x.code === code);
  return ((p && p.required_services) || []).map((s) => s.code).filter(Boolean).join(',');
}

// Locker first. No locker near the receiver: nearest pickup point instead.
export async function chooseServicePoint(receiver, preferred = PRODUCTS.locker) {
  const query = { country: receiver.country_code || 'NO', zipcode: receiver.postal_code, city: receiver.city, address: receiver.address1, quantity: 1 };
  let list = await servicePoints({ ...query, product: preferred });
  if (list.length) return { product: preferred, point: list[0] };
  if (preferred === PRODUCTS.locker) {
    list = await servicePoints({ ...query, product: PRODUCTS.pickup });
    if (list.length) return { product: PRODUCTS.pickup, point: list[0] };
  }
  return { product: preferred, point: null };
}

// Build the booking request. Pass `{ yes: true }` to really book; otherwise you get the request back as a dry run.
export async function bookParcel({ sender, receiver, parcel, reference, contents = 'Goods', own_agreement = false, preferred, yes = false }) {
  const { product, point } = await chooseServicePoint(receiver, preferred);
  const body = {
    own_agreement, product_code: product, service_codes: await requiredServices(product), reference, contents, label_format: 'a4_pdf',
    parties: [{ type: 'sender', ...sender }, { type: 'receiver', ...receiver }],
    parcels: [{ quantity: 1, ...parcel, content: contents }],
  };
  if (point) body.service_point_id = point.id; else body.automatic_select_service_point = true;
  if (!yes) return { dryRun: true, body, point };

  // Do not book the same reference twice.
  const found = await sm('GET', '/shipments', { query: { reference, per_page: 5 } });
  const existing = (Array.isArray(found) ? found : []).find((s) => s && s.reference === reference);
  const shipment = existing || (await sm('POST', '/shipments', { body }));
  let b64 = Array.isArray(shipment.labels) && (shipment.labels.find((l) => l && l.base64) || {}).base64;
  if (!b64) {
    const labels = await sm('GET', `/shipments/${shipment.id}/labels`, { query: { label_format: 'a4_pdf' } });
    b64 = ((Array.isArray(labels) ? labels : []).find((l) => l && l.base64) || {}).base64;
  }
  return { dryRun: false, reused: !!existing, shipment, point, label: b64 ? Buffer.from(b64, 'base64') : null, trackingUrl: trackingUrl(shipment.pkg_no) };
}

// Public tracking page of PostNord for a package number.
export const trackingUrl = (pkgNo) => (pkgNo ? `https://tracking.postnord.com/no/?id=${encodeURIComponent(pkgNo)}` : '');

// ---------------------------------------------------------------------------------------------
// UNVERIFIED direct lookup. The path and the `apikey` query parameter come from a third-party API catalog, not from
// PostNord's own pages, which we could not open without a login. Run it with --raw and compare with what you get.
export async function servicePointsDirect({ country = 'NO', zipcode, city, quantity = 5, raw = false }) {
  if (!process.env.POSTNORD_API_KEY) throw new Error('POSTNORD_API_KEY is not set');
  const url = new URL(`${process.env.POSTNORD_BASE_URL || 'https://api2.postnord.com'}/rest/businesslocation/v5/servicepoint/findNearestByAddress.json`);
  url.searchParams.set('apikey', process.env.POSTNORD_API_KEY);
  url.searchParams.set('countryCode', country);
  if (zipcode) url.searchParams.set('postalCode', zipcode);
  if (city) url.searchParams.set('city', city);
  url.searchParams.set('numberOfServicePoints', String(quantity));
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`PostNord ${res.status}: ${text.slice(0, 300).replace(process.env.POSTNORD_API_KEY, '***')}`);
  const data = JSON.parse(text);
  if (raw) return data;
  return normalizeDirect(data);
}

// Tolerant reader: looks for a list of points under the usual wrapper names and reads the usual field names.
export function normalizeDirect(data) {
  const list = (data && data.servicePointInformationResponse && data.servicePointInformationResponse.servicePoints) || (data && data.servicePoints) || [];
  return list.map((p) => {
    const a = p.visitingAddress || p.deliveryAddress || {};
    return { id: String(p.servicePointId || p.id || ''), name: p.name, address: [a.streetName, a.streetNumber].filter(Boolean).join(' '), zipcode: a.postalCode, city: a.city, type: p.typeId || p.type, distance: p.routeDistance ?? p.distance };
  });
}
