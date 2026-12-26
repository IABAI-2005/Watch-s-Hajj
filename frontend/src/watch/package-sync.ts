/**
 * Hotel Package Download, SHA-256 Verification, IndexedDB Persistence & SW Caching (R12, R34).
 * Never stores or activates an unverified or tampered hotel package.
 */

import type { WaypointRoute } from '@spw/watch-core';
import type { StorageAdapter } from './adapters/storage.adapter.ts';

export interface HotelPackagePayload {
  id: string;
  hotelId: string;
  version: number;
  checksumSha256: string;
  manifestJson: string;
  mapVersion: string | null;
  audioPackVersion: string | null;
  createdAt: string;
}

export interface HotelPackageManifest {
  hotelId?: string;
  mapVersion?: string;
  audioPackVersion?: string;
  audioApprovalStatus?: string;
  audioFiles?: string[];
  routes?: Array<{
    id: string;
    hotelId?: string | null;
    nameEn?: string;
    nameAr?: string;
    version: number;
    waypoints: WaypointRoute['waypoints'];
  }>;
  builtAt?: string;
}

export interface VerifiedHotelPackage extends HotelPackagePayload {
  manifest: HotelPackageManifest;
  verifiedAtMs: number;
}

export type PackageSyncResult =
  | { status: 'none'; verifiedPackage: null; cachedOk: false }
  | { status: 'checksum_mismatch'; verifiedPackage: null; cachedOk: false }
  | { status: 'invalid_manifest'; verifiedPackage: null; cachedOk: false }
  | { status: 'verified'; verifiedPackage: VerifiedHotelPackage; cachedOk: boolean };

const HEX_SHA256_RE = /^[a-f0-9]{64}$/i;

export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyManifestSha256(
  manifestJson: string,
  expectedSha256: string
): Promise<boolean> {
  if (typeof manifestJson !== 'string' || typeof expectedSha256 !== 'string') return false;
  const trimmed = expectedSha256.trim().toLowerCase();
  if (!HEX_SHA256_RE.test(trimmed)) return false;
  if (!globalThis.crypto?.subtle) return false;
  const actual = await computeSha256Hex(manifestJson);
  return actual.toLowerCase() === trimmed;
}

export const OFFLINE_MAP_ASSET_URLS: readonly string[] = [
  '/api/v1/map/status',
  '/api/v1/map/style.json',
  '/api/v1/map/makkah.pmtiles'
] as const;

export async function syncWatchHotelPackage(params: {
  fetchPackage: () => Promise<{ package: HotelPackagePayload | null }>;
  storage: Pick<StorageAdapter, 'savePackage'>;
  cacheAssets: (urls: string[]) => Promise<{ ok: boolean; error?: string }>;
}): Promise<PackageSyncResult> {
  const res = await params.fetchPackage();
  const pkg = res?.package ?? null;
  if (!pkg) {
    return { status: 'none', verifiedPackage: null, cachedOk: false };
  }

  const checksumOk = await verifyManifestSha256(pkg.manifestJson, pkg.checksumSha256);
  if (!checksumOk) {
    return { status: 'checksum_mismatch', verifiedPackage: null, cachedOk: false };
  }

  let manifest: HotelPackageManifest;
  try {
    const parsed = JSON.parse(pkg.manifestJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 'invalid_manifest', verifiedPackage: null, cachedOk: false };
    }
    manifest = parsed as HotelPackageManifest;
  } catch {
    return { status: 'invalid_manifest', verifiedPackage: null, cachedOk: false };
  }

  const verified: VerifiedHotelPackage = {
    ...pkg,
    manifest,
    verifiedAtMs: Date.now()
  };

  await params.storage.savePackage('hotel_package', verified);

  const audioUrls = Array.isArray(manifest.audioFiles)
    ? manifest.audioFiles.filter((u): u is string => typeof u === 'string' && u.startsWith('/audio/'))
    : [];
  const cacheResult = await params.cacheAssets([...OFFLINE_MAP_ASSET_URLS, ...audioUrls]);

  return {
    status: 'verified',
    verifiedPackage: verified,
    cachedOk: cacheResult.ok
  };
}
