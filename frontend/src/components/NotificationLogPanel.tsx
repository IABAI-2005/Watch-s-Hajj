import { useTranslation } from 'react-i18next';
import { Bell } from 'lucide-react';

export interface NotificationItem {
  id: number;
  alert_id: string;
  channel: 'sms' | 'push' | 'voice';
  recipient_role: string;
  message_en: string;
  message_ar: string;
  wall_timestamp: string;
}

export function NotificationLogPanel({ items }: { items: NotificationItem[] }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
        <Bell className="h-4 w-4 text-emerald-700" />
        {t('notifications.title')} ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500">{t('notifications.empty')}</p>
      ) : (
        <div className="max-h-64 space-y-1.5 overflow-y-auto text-xs">
          {items.map((n) => (
            <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5">
              <span className="font-mono uppercase text-emerald-800">{n.channel}</span>
              <span className="text-slate-500">{n.recipient_role}</span>
              <span className="flex-1 text-slate-800">{isAr ? n.message_ar : n.message_en}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
