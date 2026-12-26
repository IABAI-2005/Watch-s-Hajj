import { describe, expect, it } from 'vitest';
import { isCacheableMapAssetUrl } from '../src/registerServiceWorker.ts';
import {
  computeSha256Hex,
  OFFLINE_MAP_ASSET_URLS,
  syncWatchHotelPackage,
  verifyManifestSha256,
  type HotelPackagePayload
} from '../src/watch/package-sync.ts';

function createPackageStorageStub() {
  const saved = new Map<string, unknown>();
  return {
    saved,
    async savePackage(key: 'hotel_package' | 'pilgrim_plan', value: unknown) {
      saved.set(key, value);
    }
  };
}

describe('package-sync & SW map asset allowlist (R12, R30, R34)', () => {
  it('allows ONLY read-only /api/v1/map/* assets in the SW map cache allowlist', () => {
    expect(isCacheableMapAssetUrl('/api/v1/map/status')).toBe(true);
    expect(isCacheableMapAssetUrl('/api/v1/map/style.json')).toBe(true);
    expect(isCacheableMapAssetUrl('/api/v1/map/makkah.pmtiles')).toBe(true);
    expect(isCacheableMapAssetUrl('/api/v1/map/rtl-text.js')).toBe(true);
    expect(isCacheableMapAssetUrl('/api/v1/map/glyphs/noto/0-255.pbf')).toBe(true);
    expect(isCacheableMapAssetUrl('/api/v1/map/sprites/sprite.json')).toBe(true);

    // Sensitive & authenticated API routes MUST remain strictly network-only
    expect(isCacheableMapAssetUrl('/api/v1/auth/me')).toBe(false);
    expect(isCacheableMapAssetUrl('/api/v1/pilgrim/me')).toBe(false);
    expect(isCacheableMapAssetUrl('/api/v1/pilgrim/package')).toBe(false);
    expect(isCacheableMapAssetUrl('/api/v1/alerts')).toBe(false);
    expect(isCacheableMapAssetUrl('/api/v1/telemetry/uplink')).toBe(false);
    expect(isCacheableMapAssetUrl('https://evil.example/api/v1/map/status')).toBe(false);
  });

  it('verifies SHA-256, persists hotel_package in IndexedDB, and caches map assets', async () => {
    const manifestJson = JSON.stringify({
      hotelId: 'H-MON',
      mapVersion: 'v1',
      audioPackVersion: 'draft_synthetic-v1',
      routes: []
    });
    const checksumSha256 = await computeSha256Hex(manifestJson);
    const pkg: HotelPackagePayload = {
      id: 'PKG-H-MON-V1',
      hotelId: 'H-MON',
      version: 1,
      checksumSha256,
      manifestJson,
      mapVersion: 'v1',
      audioPackVersion: 'draft_synthetic-v1',
      createdAt: '2026-12-26T00:00:00Z'
    };

    const storage = createPackageStorageStub();
    let cachedUrls: string[] = [];

    const res = await syncWatchHotelPackage({
      fetchPackage: async () => ({ package: pkg }),
      storage,
      cacheAssets: async (urls) => {
        cachedUrls = urls;
        return { ok: true };
      }
    });

    expect(res.status).toBe('verified');
    expect(res.cachedOk).toBe(true);
    expect(storage.saved.has('hotel_package')).toBe(true);
    expect(cachedUrls).toEqual([...OFFLINE_MAP_ASSET_URLS]);
  });

  it('rejects tampered manifest SHA-256 without persisting or caching assets', async () => {
    const originalManifest = JSON.stringify({ hotelId: 'H-MON', routes: [] });
    const checksumSha256 = await computeSha256Hex(originalManifest);
    const tamperedPkg: HotelPackagePayload = {
      id: 'PKG-H-MON-V2',
      hotelId: 'H-MON',
      version: 2,
      checksumSha256,
      manifestJson: JSON.stringify({ hotelId: 'H-EVIL', routes: [] }),
      mapVersion: 'v1',
      audioPackVersion: 'draft_synthetic-v1',
      createdAt: '2026-12-26T00:00:00Z'
    };

    expect(await verifyManifestSha256(tamperedPkg.manifestJson, checksumSha256)).toBe(false);
    expect(await verifyManifestSha256(originalManifest, 'not-a-sha256')).toBe(false);

    const storage = createPackageStorageStub();
    let cacheCalled = false;

    const res = await syncWatchHotelPackage({
      fetchPackage: async () => ({ package: tamperedPkg }),
      storage,
      cacheAssets: async () => {
        cacheCalled = true;
        return { ok: true };
      }
    });

    expect(res.status).toBe('checksum_mismatch');
    expect(storage.saved.size).toBe(0);
    expect(cacheCalled).toBe(false);
  });

  it('returns status none when no active hotel package exists', async () => {
    const storage = createPackageStorageStub();
    const res = await syncWatchHotelPackage({
      fetchPackage: async () => ({ package: null }),
      storage,
      cacheAssets: async () => ({ ok: true })
    });
    expect(res.status).toBe('none');
    expect(storage.saved.size).toBe(0);
  });
});
