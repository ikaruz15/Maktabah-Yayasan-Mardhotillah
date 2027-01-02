import { getTodayISO } from './format';

const SESSION_ACTIVE_KEY = 'maktab_session_active';
const SESSION_DATE_KEY = 'maktab_session_date';
const SESSION_EXPIRES_AT_KEY = 'maktab_session_expires_at';
const LOGOUT_NOTICE_KEY = 'maktab_session_logout_notice';

// In-memory flag only (never persisted across reloads/restarts) to avoid
// racing with Firebase's onAuthStateChanged callback during an active sign-in.
let loginInProgress = false;

export type SessionInvalidReason = 'missing' | 'expired';

export function getEndOfLocalDayMs(isoDate: string = getTodayISO()): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) {
    const fallback = new Date();
    fallback.setHours(23, 59, 59, 999);
    return fallback.getTime();
  }
  const end = new Date(y, m - 1, d, 23, 59, 59, 999);
  return end.getTime();
}

export function beginSessionLogin(): void {
  loginInProgress = true;
}

export function cancelSessionLogin(): void {
  loginInProgress = false;
}

export function isSessionLoginInProgress(): boolean {
  return loginInProgress;
}

export function markSessionActive(): void {
  loginInProgress = false;
  if (typeof window === 'undefined') return;
  try {
    const today = getTodayISO();
    window.sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
    window.sessionStorage.setItem(SESSION_DATE_KEY, today);
    window.sessionStorage.setItem(SESSION_EXPIRES_AT_KEY, String(getEndOfLocalDayMs(today)));
    window.sessionStorage.removeItem(LOGOUT_NOTICE_KEY);
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function clearSessionMarkers(): void {
  loginInProgress = false;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    window.sessionStorage.removeItem(SESSION_DATE_KEY);
    window.sessionStorage.removeItem(SESSION_EXPIRES_AT_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function setLogoutNotice(message: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(LOGOUT_NOTICE_KEY, message);
  } catch {
    // Ignore
  }
}

export function consumeLogoutNotice(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const msg = window.sessionStorage.getItem(LOGOUT_NOTICE_KEY);
    if (msg) {
      window.sessionStorage.removeItem(LOGOUT_NOTICE_KEY);
    }
    return msg;
  } catch {
    return null;
  }
}

export function checkSessionValidity(): {
  valid: boolean;
  reason?: SessionInvalidReason;
} {
  if (typeof window === 'undefined') {
    return { valid: true };
  }
  try {
    const active = window.sessionStorage.getItem(SESSION_ACTIVE_KEY);
    const sessionDate = window.sessionStorage.getItem(SESSION_DATE_KEY);
    const expiresAtRaw = window.sessionStorage.getItem(SESSION_EXPIRES_AT_KEY);

    if (active !== '1' || !sessionDate) {
      return { valid: false, reason: 'missing' };
    }

    const today = getTodayISO();
    if (today !== sessionDate) {
      return { valid: false, reason: 'expired' };
    }

    if (expiresAtRaw) {
      const expiresAt = Number(expiresAtRaw);
      if (Number.isFinite(expiresAt) && Date.now() > expiresAt) {
        return { valid: false, reason: 'expired' };
      }
    }

    return { valid: true };
  } catch {
    return { valid: false, reason: 'missing' };
  }
}
