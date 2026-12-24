/**
 * Pre-demo offline map verification script (npm run map:verify).
 * Validates runtime data/map/ archive integrity, manifest metadata, zero external URLs
 * in style.json, and declared coverage of Haram, Mina, Arafat, and Muzdalifah.
 * Does NOT assume or invent unverified coordinates, coverage guarantees, or licenses.
 */
import fs from 'node:fs';
import path from 'node:path';

const mapDir = path.resolve(process.env.MAP_DATA_DIR || 'data/map');
const requiredFiles = ['manifest.json', 'makkah.pmtiles', 'style.json'];
const requiredAreas = ['haram', 'mina', 'arafat', 'muzdalifah'];

console.log(`Checking offline map directory: ${mapDir}`);
let failed = false;

for (const f of requiredFiles) {
  const full = path.join(mapDir, f);
  if (!fs.existsSync(full)) {
    console.error(`MISSING: ${f}`);
    failed = true;
  }
}

const manifestPath = path.join(mapDir, 'manifest.json');
if (fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  for (const key of ['source', 'license', 'attribution', 'bounds', 'minZoom', 'maxZoom', 'areas', 'verifiedDate']) {
    if (!manifest[key]) {
      console.error(`MANIFEST MISSING FIELD: ${key}`);
      failed = true;
    }
  }
  const areas = Array.isArray(manifest.areas)
    ? manifest.areas.map((a) => String(a).toLowerCase())
    : [];
  for (const area of requiredAreas) {
    if (!areas.includes(area)) {
      console.error(`MANIFEST MISSING REQUIRED AREA: ${area}`);
      failed = true;
    }
  }
}

const stylePath = path.join(mapDir, 'style.json');
if (fs.existsSync(stylePath)) {
  const styleText = fs.readFileSync(stylePath, 'utf8');
  if (/https?:\/\//i.test(styleText)) {
    console.error('EXTERNAL URL DETECTED in style.json — offline demo requires zero external URLs');
    failed = true;
  }
}

if (failed) {
  console.error('\nOFFLINE MAP GATE: NOT READY (dataset remains UNVERIFIED). See data/PRE-DEMO-GATES.md.');
  process.exit(1);
}
console.log('OFFLINE MAP GATE: BASIC INTEGRITY PASSED. Run npm run test:e2e:map-gate for SC-008 verification.');
