/** Remitente de correos de la app. Nunca caer a onboarding@resend.dev. */
export const DEFAULT_RESEND_FROM_EMAIL = 'Smartpadel <no-reply@smartpadel58.com>';

export function getResendFromEmail(): string {
    const from = process.env.RESEND_FROM_EMAIL?.trim();
    return from || DEFAULT_RESEND_FROM_EMAIL;
}
