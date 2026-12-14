export const AUTH_LINK_EXPIRED_MESSAGE = 'El enlace venció o ya fue usado. Pide uno nuevo.';

const ERROR_MESSAGES: Record<string, string> = {
  'Invalid login credentials': 'Email o contraseña incorrectos.',
  'invalid_credentials': 'Email o contraseña incorrectos.',
  'Email not confirmed': 'Confirma tu correo antes de iniciar sesión.',
  'Signup disabled': 'El registro de nuevos usuarios está temporalmente deshabilitado.',
  'User already registered': 'Este email ya está registrado.',
  'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres.',
};

function authErrorBlob(err: unknown): { code: string; msg: string } {
  if (!err) return { code: '', msg: '' };
  if (typeof err === 'string') return { code: '', msg: err };
  const rec = err as { code?: string; error_code?: string; message?: string; error_description?: string; msg?: string };
  const code = String(rec.code || rec.error_code || '');
  const msg = String(rec.message || rec.error_description || rec.msg || '');
  return { code, msg };
}

/** Enlace de confirmación / recuperación inválido, vencido o ya usado (OTP, PKCE, hash). */
export function isExpiredOrInvalidAuthLinkError(err: unknown): boolean {
  const { code, msg } = authErrorBlob(err);
  const lower = `${code} ${msg}`.toLowerCase();
  if (lower.includes('invalid login') || lower.includes('invalid_credentials')) return false;
  const codes = new Set([
    'otp_expired',
    'otp_disabled',
    'access_denied',
    'flow_state_not_found',
    'flow_state_expired',
    'token_not_found',
  ]);
  if (codes.has(code.toLowerCase())) return true;
  return (
    lower.includes('otp_expired') ||
    lower.includes('token has expired') ||
    lower.includes('email link is invalid') ||
    lower.includes('link is invalid or has expired') ||
    lower.includes('invalid or has expired') ||
    ((lower.includes('expired') || lower.includes('expir')) &&
      (lower.includes('link') || lower.includes('otp') || lower.includes('token') || lower.includes('enlace'))) ||
    lower.includes('already been used') ||
    lower.includes('ya fue usado') ||
    lower.includes('token not found') ||
    lower.includes('invalid token') ||
    lower.includes('invalid email otp') ||
    lower.includes('code verifier') ||
    lower.includes('flow state') ||
    lower.includes('pkce')
  );
}

/** Token de refresco inválido o ausente (sesión caducada, revocada o datos locales corruptos). */
export function isInvalidRefreshTokenError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof (err as { code?: string })?.code === 'string' ? String((err as { code?: string }).code) : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = `${code} ${msg}`.toLowerCase();
  return (
    code === 'refresh_token_not_found' ||
    lower.includes('invalid refresh token') ||
    lower.includes('refresh token not found') ||
    lower.includes('refresh_token_not_found')
  );
}

/** Borra claves `sb-*` de Supabase Auth en el navegador (local + session). */
export function clearSupabaseBrowserStorage(): void {
  if (typeof window === 'undefined') return;
  const strip = (store: Storage) => {
    try {
      Object.keys(store).forEach((k) => {
        if (k.startsWith('sb-')) store.removeItem(k);
      });
    } catch {
      /* ignore */
    }
  };
  strip(localStorage);
  strip(sessionStorage);
}

export function getAuthErrorMessage(err: any): string {
  if (!err) return 'Ocurrió un error inesperado (no payload).';

  if (isInvalidRefreshTokenError(err)) {
    return 'Sesión expirada o no válida. Vuelve a iniciar sesión.';
  }

  if (isExpiredOrInvalidAuthLinkError(err)) {
    return AUTH_LINK_EXPIRED_MESSAGE;
  }

  const msg: string = err?.message || err?.error_description || err?.msg || (typeof err === 'string' ? err : JSON.stringify(err));
  const domName: string = typeof err?.name === 'string' ? err.name : '';
  const combinedLower = `${domName} ${msg}`.toLowerCase();

  // WebAuthn / Passkeys (DOMException y mensajes de Supabase)
  if (
    combinedLower.includes('notallowederror') ||
    combinedLower.includes('not allowed') ||
    combinedLower.includes('cancelled') ||
    combinedLower.includes('canceled') ||
    combinedLower.includes('aborted') ||
    combinedLower.includes('user cancelled') ||
    combinedLower.includes('user canceled')
  ) {
    return 'Autenticación cancelada.';
  }
  if (combinedLower.includes('excludecredentials')) {
    return 'Este dispositivo ya está registrado';
  }

  if (msg.includes('Invalid login credentials') || msg.includes('invalid_credentials')) {
    return ERROR_MESSAGES['Invalid login credentials'];
  }
  if (msg.toLowerCase().includes('email not confirmed')) {
    return ERROR_MESSAGES['Email not confirmed'];
  }
  if (msg.toLowerCase().includes('already registered') || msg.toLowerCase().includes('email-already-in-use')) {
    return ERROR_MESSAGES['User already registered'];
  }
  if (msg.toLowerCase().includes('at least 6 characters')) {
    return ERROR_MESSAGES['Password should be at least 6 characters'];
  }

  if (process.env.NODE_ENV === 'development') {
    return `Error de autenticación: ${msg}`;
  }
  return 'No se pudo completar la operación. Inténtalo de nuevo.';
}
