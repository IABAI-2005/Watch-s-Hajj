export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT_ALREADY_CLAIMED'
  | 'CONFLICT_OPEN_ALERT'
  | 'CONFLICT_HANDOFF_REQUIRED'
  | 'CONFLICT_APPROVAL_GATE'
  | 'CONFLICT_STALE_EPOCH'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'NOT_FOUND';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly messageEn: string;
  readonly messageAr: string;
  readonly details: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    messageEn: string,
    messageAr: string,
    details: Record<string, unknown> = {}
  ) {
    super(messageEn);
    this.statusCode = statusCode;
    this.code = code;
    this.messageEn = messageEn;
    this.messageAr = messageAr;
    this.details = details;
  }

  toEnvelope() {
    return {
      error: {
        code: this.code,
        message_en: this.messageEn,
        message_ar: this.messageAr,
        details: this.details
      }
    };
  }
}

export const Errors = {
  unauthorized: (en = 'Authentication required', ar = 'مطلوب تسجيل الدخول') =>
    new AppError(401, 'UNAUTHORIZED', en, ar),
  forbidden: (en = 'Access denied', ar = 'غير مصرح بالوصول', details: Record<string, unknown> = {}) =>
    new AppError(403, 'FORBIDDEN', en, ar, details),
  notFound: (en = 'Resource not found', ar = 'العنصر غير موجود') =>
    new AppError(404, 'NOT_FOUND', en, ar),
  validation: (en: string, ar: string, details: Record<string, unknown> = {}) =>
    new AppError(400, 'VALIDATION_ERROR', en, ar, details),
  rateLimited: (retryAfterSeconds: number) =>
    new AppError(
      429,
      'RATE_LIMITED',
      'Too many attempts. Please wait and try again.',
      'محاولات كثيرة جدًا. يرجى الانتظار ثم المحاولة مرة أخرى.',
      { retryAfterSeconds }
    ),
  conflictOpenAlert: (en: string, ar: string, details: Record<string, unknown> = {}) =>
    new AppError(409, 'CONFLICT_OPEN_ALERT', en, ar, details),
  conflictAlreadyClaimed: (en: string, ar: string, details: Record<string, unknown> = {}) =>
    new AppError(409, 'CONFLICT_ALREADY_CLAIMED', en, ar, details),
  conflictHandoffRequired: (en: string, ar: string, details: Record<string, unknown> = {}) =>
    new AppError(409, 'CONFLICT_HANDOFF_REQUIRED', en, ar, details),
  conflictApprovalGate: (en: string, ar: string, details: Record<string, unknown> = {}) =>
    new AppError(409, 'CONFLICT_APPROVAL_GATE', en, ar, details),
  conflictStaleEpoch: (serverEpoch: number, clientEpoch: number) =>
    new AppError(
      409,
      'CONFLICT_STALE_EPOCH',
      'Stale device state epoch — sync from server before continuing',
      'حالة الساعة قديمة — يلزم المزامنة مع السيرفر',
      { serverEpoch, clientEpoch }
    )
};
