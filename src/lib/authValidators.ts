export const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/** Login de cuentas existentes (pueden ser anteriores a la regla de registro). */
export const isValidPassword = (password: string): boolean =>
  typeof password === 'string' && password.length >= 6;

export type SignupPasswordRequirement = {
  label: string;
  test: (password: string) => boolean;
};

/** Registro / nueva clave: 8–72, al menos una letra y un número. Login de cuentas viejas sigue en isValidPassword. */
export const SIGNUP_PASSWORD_REQUIREMENTS: SignupPasswordRequirement[] = [
  { label: 'Mínimo 8 caracteres (máx. 72)', test: (p) => p.length >= 8 && p.length <= 72 },
  { label: 'Al menos una letra', test: (p) => /[A-Za-zÀ-ÿ]/.test(p) },
  { label: 'Al menos un número', test: (p) => /[0-9]/.test(p) },
];

export const PASSWORD_RECOVERY_SENT_MESSAGE =
  'Te enviamos un correo con un enlace para crear tu nueva clave. Revisa también la carpeta de spam.';

export const validateSignupPassword = (password: string): { valid: boolean; error?: string } => {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return { valid: false, error: 'Debe tener entre 8 y 72 caracteres' };
  }
  if (!/[A-Za-zÀ-ÿ]/.test(password)) {
    return { valid: false, error: 'Debe contener al menos una letra' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, error: 'Debe contener al menos un número' };
  }
  return { valid: true };
};
