export interface ApiErrorResponseBody {
  error?: {
    code?: string;
    message_en?: string;
    message_ar?: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  messageEn: string;
  messageAr: string;
  details: Record<string, unknown>;

  constructor(status: number, body: ApiErrorResponseBody) {
    const e = body?.error;
    super(e?.message_en || `HTTP ${status}`);
    this.status = status;
    this.code = e?.code || 'ERROR';
    this.messageEn = e?.message_en || `HTTP ${status}`;
    this.messageAr = e?.message_ar || `خطأ ${status}`;
    this.details = e?.details || {};
  }
}

export function apiError(
  status: number,
  code: string,
  messageEn: string,
  messageAr: string,
  details?: Record<string, unknown>
): ApiError {
  return new ApiError(status, {
    error: { code, message_en: messageEn, message_ar: messageAr, details }
  });
}
