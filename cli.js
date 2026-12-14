#!/usr/bin/env node
//   node cli.js service-points --zip 0150 --city Oslo              nearest locker/points through Shipmondo (default)
//   node cli.js service-points --zip 0150 --direct [--raw]         directly at PostNord (UNVERIFIED, needs POSTNORD_API_KEY)
//   node cli.js book shipment.example.json                         dry run: shows service point and request body
//   node cli.js book shipment.example.json --yes                   books, saves label-<reference>.pdf
import { readFileSync, writeFileSync } from 'node:fs';
import * as pn from './postnord.js';

const [cmd, ...rest] = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; } else pos.push(rest[i]);
}
const usage = () => { console.error(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 5).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(1); };

try {
  if (cmd === 'service-points') {
    if (!flags.zip) usage();
    const q = { zipcode: flags.zip, city: flags.city, address: flags.address, country: flags.country || 'NO' };
    const out = flags.direct ? await pn.servicePointsDirect({ ...q, raw: !!flags.raw }) : await pn.servicePoints({ ...q, product: flags.product || pn.PRODUCTS.locker });
    console.log(JSON.stringify(out, null, 2));
  } else if (cmd === 'book') {
    const s = JSON.parse(readFileSync(pos[0] || usage(), 'utf8'));
    const r = await pn.bookParcel({ ...s, yes: !!flags.yes });
    if (r.dryRun) { console.log('DRY RUN. Nothing was booked. Add --yes to book.'); console.log('Service point:', r.point); console.log(JSON.stringify(r.body, null, 2)); }
    else {
      console.log(`${r.reused ? 'Already booked' : 'Booked'}: shipment ${r.shipment.id}. Tracking: ${r.trackingUrl || '(none yet)'}`);
      if (r.label) { const f = `label-${s.reference}.pdf`; writeFileSync(f, r.label); console.log('Label saved:', f); }
    }
  } else usage();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
