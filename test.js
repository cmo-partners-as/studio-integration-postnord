// node --test : fake Shipmondo server. Shows the locker -> pickup point fallback, and the dry run.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';

const seen = [];
let lockers = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: b ? JSON.parse(b) : null });
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (url.pathname === '/service_point/service_points') {
      return json(url.searchParams.get('product_code') === 'PN_MB' ? lockers : [{ id: 9001, name: 'Kiosk Nord', address: 'Vei 1', zipcode: '5007', city: 'Bergen', distance: 300, carrier_code: 'post_nord', type: 'pickup' }]);
    }
    if (url.pathname === '/products') return json([{ code: url.searchParams.get('product_code'), required_services: [{ code: 'EMAIL_NT' }] }]);
    if (req.method === 'GET' && url.pathname === '/shipments') return json([]);
    if (req.method === 'POST' && url.pathname === '/shipments') return json({ id: 42, reference: 'ORDER-1001', pkg_no: '370123', labels: [{ base64: Buffer.from('%PDF').toString('base64') }] });
    res.writeHead(404); res.end('{}');
  });
});
await new Promise((r) => fake.listen(0, r));
process.env.SHIPMONDO_API_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.SHIPMONDO_API_USER = 'u';
process.env.SHIPMONDO_API_KEY = 'k';
const pn = await import('./postnord.js');
const ex = JSON.parse(readFileSync(new URL('./shipment.example.json', import.meta.url), 'utf8'));

test.beforeEach(() => { seen.length = 0; lockers = []; });

test('falls back to a pickup point when there is no parcel locker', async () => {
  const r = await pn.bookParcel(ex);
  assert.equal(r.dryRun, true);
  assert.equal(r.body.product_code, 'PN_MC');
  assert.equal(r.body.service_point_id, '9001');
  assert.equal(r.body.service_codes, 'EMAIL_NT');
  assert.equal(seen.some((s) => s.method === 'POST'), false); // a dry run sends no booking
});

test('uses the locker when there is one', async () => {
  lockers = [{ id: 5, name: 'Locker', address: 'X', zipcode: '5007', city: 'Bergen', distance: 100, carrier_code: 'post_nord', type: 'locker' }];
  const r = await pn.bookParcel(ex);
  assert.equal(r.body.product_code, 'PN_MB');
  assert.equal(r.body.service_point_id, '5');
});

test('--yes books once and returns the label and tracking link', async () => {
  const r = await pn.bookParcel({ ...ex, yes: true });
  assert.equal(r.dryRun, false);
  assert.equal(r.label.toString(), '%PDF');
  assert.match(r.trackingUrl, /tracking\.postnord\.com\/no\/\?id=370123/);
  assert.equal(seen.filter((s) => s.method === 'POST').length, 1);
});

test('direct lookup reader accepts the expected wrapper and ignores unknown shapes', () => {
  const rows = pn.normalizeDirect({ servicePointInformationResponse: { servicePoints: [{ servicePointId: '1', name: 'A', visitingAddress: { streetName: 'Gate', streetNumber: '2', postalCode: '0150', city: 'Oslo' }, routeDistance: 120 }] } });
  assert.deepEqual(rows[0], { id: '1', name: 'A', address: 'Gate 2', zipcode: '0150', city: 'Oslo', type: undefined, distance: 120 });
  assert.deepEqual(pn.normalizeDirect({ unexpected: true }), []);
});

test.after(() => fake.close());
