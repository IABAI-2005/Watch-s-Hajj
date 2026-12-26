import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as QRCode from 'qrcode';
import { Check, Copy, Link2, QrCode, RefreshCw, ShieldOff } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../api/client.ts';
import { STATIC_DEMO_MODE } from '../api/mode.ts';

export interface WatchLinkOption {
  id: string;
  pool_status: string;
  current_hotel_id: string | null;
}

interface CodeStatus {
  watchId: string;
  active: boolean;
  codeId: string | null;
  issuedAtWall: string | null;
  issuedAtSimMs: number | null;
}

interface IssuedLink {
  watchId: string;
  codeId: string;
  code: string;
  path: string;
  url: string;
  issuedAtWall: string;
}

const ALLOWED_ROLES: ReadonlyArray<AuthUser['role']> = [
  'operations_room_operator',
  'system_admin',
  'hotel_inventory_staff'
];

/** Part 2: only OPS, ADM, and HIS (same hotel, enforced server-side) may see/generate watch links. */
export function canGenerateWatchLink(user: AuthUser): boolean {
  return ALLOWED_ROLES.includes(user.role);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function errorText(e: unknown, isAr: boolean, fallback: string): string {
  if (e instanceof ApiError) return isAr ? e.messageAr : e.messageEn;
  return fallback;
}

/**
 * "Generate watch link" panel (Part 2, extends D-052).
 * - Shows the full link, copy button, and local QR only immediately after generation/regeneration.
 * - Later page loads / watch switches only read status (server stores hashes, never the raw code).
 * - Revoke and Regenerate require confirmation.
 */
export function WatchLinkPanel({
  user,
  watches,
  watchId,
  onWatchChange
}: {
  user: AuthUser;
  watches: WatchLinkOption[];
  watchId?: string;
  onWatchChange?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const allowed = canGenerateWatchLink(user);
  const [internalWatchId, setInternalWatchId] = useState('');
  const currentWatchId = watchId !== undefined ? watchId : internalWatchId;
  const setCurrentWatchId = onWatchChange ?? setInternalWatchId;

  const [status, setStatus] = useState<CodeStatus | null>(null);
  const [issued, setIssued] = useState<IssuedLink | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const loadedForRef = useRef<string>('');

  const watchList = useMemo(
    () => watches.filter((w) => w.pool_status === 'assigned' || w.pool_status === 'ownership_transferred_kept'),
    [watches]
  );

  useEffect(() => {
    if (watchId !== undefined) return;
    if (currentWatchId && watchList.some((w) => w.id === currentWatchId)) return;
    setInternalWatchId(watchList[0]?.id ?? '');
  }, [watchId, currentWatchId, watchList]);

  const refreshStatus = useCallback(
    async (id: string) => {
      if (!id || STATIC_DEMO_MODE) return;
      setStatusLoading(true);
      try {
        const next = await apiFetch<CodeStatus>(`/api/v1/watches/${id}/access-code/status`);
        if (loadedForRef.current === id) setStatus(next);
      } catch (e) {
        if (loadedForRef.current === id) {
          setStatus(null);
          setError(errorText(e, isAr, t('watchLink.statusError')));
        }
      } finally {
        if (loadedForRef.current === id) setStatusLoading(false);
      }
    },
    [isAr, t]
  );

  useEffect(() => {
    loadedForRef.current = currentWatchId;
    setIssued(null);
    setQrDataUrl(null);
    setStatus(null);
    setCopied(false);
    setError(null);
    if (!currentWatchId || !allowed) return;
    void refreshStatus(currentWatchId);
  }, [currentWatchId, allowed, refreshStatus]);

  useEffect(() => {
    let active = true;
    if (!issued?.url) {
      setQrDataUrl(null);
      return;
    }
    void QRCode.toDataURL(issued.url, {
      width: 224,
      margin: 1,
      errorCorrectionLevel: 'M'
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [issued?.url]);

  const issueLink = async (regenerate: boolean) => {
    if (!currentWatchId || busy) return;
    if (regenerate && !window.confirm(t('watchLink.confirmRegenerate'))) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await apiFetch<IssuedLink>(`/api/v1/watches/${currentWatchId}/access-code`, {
        method: 'POST'
      });
      setIssued(res);
      setStatus({
        watchId: res.watchId,
        active: true,
        codeId: res.codeId,
        issuedAtWall: res.issuedAtWall,
        issuedAtSimMs: null
      });
    } catch (e) {
      setError(errorText(e, isAr, t('watchLink.issueError')));
    } finally {
      setBusy(false);
    }
  };

  const revokeLink = async () => {
    if (!currentWatchId || busy) return;
    if (!window.confirm(t('watchLink.confirmRevoke'))) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch<{ revoked: boolean; revokedCount: number }>(
        `/api/v1/watches/${currentWatchId}/access-code/revoke`,
        { method: 'POST' }
      );
      setIssued(null);
      setQrDataUrl(null);
      setStatus({ watchId: currentWatchId, active: false, codeId: null, issuedAtWall: null, issuedAtSimMs: null });
    } catch (e) {
      setError(errorText(e, isAr, t('watchLink.revokeError')));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!issued?.url) return;
    const ok = await copyToClipboard(issued.url);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      setError(t('watchLink.copyError'));
    }
  };

  if (!allowed) return null;

  if (STATIC_DEMO_MODE) {
    return (
      <section
        data-testid="watch-link-panel"
        className="rounded-xl border border-slate-200 bg-white p-4 space-y-1 text-xs"
      >
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Link2 className="h-4 w-4" aria-hidden="true" /> {t('watchLink.title')}
        </h3>
        <p className="text-slate-600" data-testid="watch-link-static-note">{t('watchLink.staticUnavailable')}</p>
      </section>
    );
  }

  const active = Boolean(status?.active);
  const issuedAtLabel = status?.issuedAtWall
    ? new Date(status.issuedAtWall).toLocaleString(isAr ? 'ar-SA' : 'en-US')
    : '';

  return (
    <section
      data-testid="watch-link-panel"
      className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Link2 className="h-4 w-4 text-sky-700" aria-hidden="true" /> {t('watchLink.title')}
          </h3>
          <p className="text-[11px] text-slate-600">{t('watchLink.subtitle')}</p>
        </div>
        {statusLoading && <span className="text-[11px] text-slate-500">{t('watchLink.checking')}</span>}
      </div>

      {watchId === undefined && (
        <label className="block text-[11px] font-semibold text-slate-700">
          {t('watchLink.chooseWatch')}
          <select
            data-testid="watch-link-watch-select"
            value={currentWatchId}
            onChange={(e) => setCurrentWatchId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
          >
            {watchList.map((w) => (
              <option key={w.id} value={w.id}>
                {w.id} · {w.pool_status} {w.current_hotel_id ? `(${w.current_hotel_id})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      {watchList.length === 0 && (
        <p className="text-[11px] text-slate-600">{t('watchLink.noAssignedWatches')}</p>
      )}

      {error && (
        <div role="alert" data-testid="watch-link-error" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-red-900">
          {error}
        </div>
      )}

      {currentWatchId && active && !issued && (
        <div
          data-testid="watch-link-status"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900"
        >
          <span className="font-semibold">{t('watchLink.activeStatus')}</span>
          {issuedAtLabel && (
            <span data-testid="watch-link-issued-at">{t('watchLink.issuedAt', { time: issuedAtLabel })}</span>
          )}
          <span className="text-[11px] text-emerald-800">{t('watchLink.linkHiddenNote')}</span>
        </div>
      )}

      {currentWatchId && !active && !statusLoading && status && (
        <div data-testid="watch-link-status" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-600">
          {t('watchLink.noActiveLink')}
        </div>
      )}

      {issued && (
        <div
          data-testid="watch-link-issued"
          className="rounded-lg border border-sky-300 bg-white p-3 space-y-3"
        >
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-slate-700" htmlFor="watch-link-url-input">
              {t('watchLink.fullLink')}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="watch-link-url-input"
                data-testid="watch-link-url"
                type="text"
                readOnly
                value={issued.url}
                onFocus={(e) => e.currentTarget.select()}
                dir="ltr"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-900"
              />
              <button
                type="button"
                data-testid="watch-link-copy"
                onClick={() => void copyLink()}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 font-bold text-white hover:bg-sky-800"
              >
                {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                {copied ? t('watchLink.copied') : t('watchLink.copy')}
              </button>
            </div>
            <p className="text-[11px] font-medium text-amber-800">{t('watchLink.shownOnce')}</p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
            {qrDataUrl ? (
              <img
                data-testid="watch-link-qr"
                src={qrDataUrl}
                alt={t('watchLink.qrAlt')}
                width={224}
                height={224}
                className="rounded-lg border border-slate-200 bg-white p-1"
              />
            ) : (
              <div
                data-testid="watch-link-qr-pending"
                className="flex h-28 w-28 items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400"
              >
                <QrCode className="h-8 w-8" aria-hidden="true" />
              </div>
            )}
            <p className="text-[11px] text-slate-600">{t('watchLink.qrLocalNote')}</p>
          </div>
        </div>
      )}

      {currentWatchId && watchList.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {!active && (
            <button
              type="button"
              data-testid="watch-link-generate"
              disabled={busy}
              onClick={() => void issueLink(false)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              {busy ? t('watchLink.generating') : t('watchLink.generate')}
            </button>
          )}
          {active && (
            <>
              <button
                type="button"
                data-testid="watch-link-regenerate"
                disabled={busy}
                onClick={() => void issueLink(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 font-bold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {busy ? t('watchLink.generating') : t('watchLink.regenerate')}
              </button>
              <button
                type="button"
                data-testid="watch-link-revoke"
                disabled={busy}
                onClick={() => void revokeLink()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 py-2 font-bold text-red-800 hover:bg-red-50 disabled:opacity-50"
              >
                <ShieldOff className="h-4 w-4" aria-hidden="true" />
                {t('watchLink.revoke')}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
