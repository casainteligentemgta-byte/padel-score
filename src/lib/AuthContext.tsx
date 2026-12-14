'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase/client';
import { clearSupabaseBrowserStorage, isInvalidRefreshTokenError } from '@/lib/authErrorMessages';
import { dataService, ROLES } from '@/lib/dataService';
import { isAdminAccess } from '@/lib/adminAccess';
import type { AppUser } from '@/lib/types/auth';
import { CURRENT_TERMS_VERSION } from '@/lib/legal/termsVersion';
import { validateSignupPassword } from '@/lib/authValidators';
import { canMarkInCanchaFromAuth } from '@/lib/markerAccess';
import { getPasswordRecoveryRedirectUrl, getPublicSiteUrl } from '@/lib/brand';
import { syncAuthSessionCookie } from '@/lib/authSessionCookie';

interface AuthContextType {
    user: AppUser | null;
    profile: any | null;
    loading: boolean;
    signInWithGoogle: () => Promise<void>;
    signInWithEmail: (email: string, pass: string) => Promise<void>;
    signUpWithEmail: (email: string, pass: string, name: string) => Promise<{ needsEmailConfirmation: boolean }>;
    forgotPassword: (email: string) => Promise<void>;
    enableDevMode: () => void | Promise<void>;
    logout: () => Promise<void>;
    profileLoading: boolean;
    isAdmin: boolean;
    isPlayer: boolean;
    isMarker: boolean;
    markerCanchas: string[];
    canMarkInCancha: (canchaId: string) => boolean;
    refreshProfile: () => Promise<void>;
}

function mapSupabaseUser(su: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null): AppUser | null {
    if (!su) return null;
    const meta = su.user_metadata || {};
    return {
        uid: su.id,
        id: su.id,
        email: su.email || (meta.email as string) || null,
        displayName: (meta.full_name as string) || (meta.name as string) || su.email || null,
        photoURL: (meta.avatar_url as string) || (meta.picture as string) || null,
        acceptedTermsVersion: typeof meta.accepted_terms_version === 'string' ? meta.accepted_terms_version : null,
    };
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    profile: null,
    loading: true,
    signInWithGoogle: async () => { },
    signInWithEmail: async () => { },
    signUpWithEmail: async () => ({ needsEmailConfirmation: false }),
    forgotPassword: async () => { },
    enableDevMode: () => { },
    logout: async () => { },
    isAdmin: false,
    profileLoading: true,
    isPlayer: false,
    isMarker: false,
    markerCanchas: [],
    canMarkInCancha: () => false,
    refreshProfile: async () => { },
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
    const [user, setUser] = useState<AppUser | null>(null);
    const [profile, setProfile] = useState<any | null>(null);
    const [profileLoading, setProfileLoading] = useState(true);
    const supabase = getSupabaseClient();
    const [loading, setLoading] = useState(() => (typeof window !== 'undefined' && !supabase ? false : true));

    const fetchProfile = async (uid: string, opts?: { email?: string; name?: string }) => {
        setProfileLoading(true);
        try {
            const data = await dataService.getUserProfile(uid);
            if (data) {
                // If profile exists but missing uniqueCode, generate and update it
                if (!data.uniqueCode) {
                    const code = await dataService.setUserProfile(uid, { ...data, uniqueCode: undefined });
                    // Re-fetch to get the new code properly updated in state
                    const updatedData = await dataService.getUserProfile(uid);
                    setProfile(updatedData);
                    return updatedData;
                }
                setProfile(data);
                return data;
            }
            const newProfile = {
                role: ROLES.PLAYER,
                email: opts?.email ?? '',
                name: opts?.name ?? 'Usuario',
                createdAt: new Date().toISOString(),
            };
            await dataService.setUserProfile(uid, newProfile);
            setProfile(newProfile);
            return newProfile;
        } catch (error) {
            console.error('AuthContext: Error fetching user profile:', error);
            setProfile((prev: any) => prev || { role: ROLES.PLAYER, name: 'Usuario (Offline)' });
        } finally {
            setProfileLoading(false);
        }
    };

    useEffect(() => {
        const el = document.getElementById('root-loading');
        if (el) el.style.setProperty('display', 'none');

        if (!supabase) {
            setLoading(false);
            return;
        }

        if (process.env.NODE_ENV === 'development') {
            (window as any).enableDevMode = () => {
                void enableDevMode();
            };
        }

        const safetyTimeout = setTimeout(() => setLoading(false), 3000);

        let subscription: { unsubscribe: () => void } | null = null;
        try {
            const { data: { subscription: sub } } = supabase.auth.onAuthStateChange(async (event, session) => {
                // Token inválido o expirado sin posibilidad de renovar → limpiar sesión silenciosamente
                if ((event as string) === 'TOKEN_REFRESHED' && !session) {
                    console.warn('[Auth] Sesión no renovada; cerrando sesión.');
                    clearSupabaseBrowserStorage();
                    await supabase.auth.signOut();
                    await syncAuthSessionCookie(null);
                    setUser(null);
                    setProfile(null);
                    setLoading(false);
                    setProfileLoading(false);
                    return;
                }

                if (event === 'PASSWORD_RECOVERY') {
                    const recoveryUser = session?.user ? mapSupabaseUser(session.user) : null;
                    setUser(recoveryUser);
                    setLoading(false);
                    setProfileLoading(false);
                    clearTimeout(safetyTimeout);
                    return;
                }

                if (event === 'SIGNED_OUT' || (event as string) === 'USER_DELETED') {
                    await syncAuthSessionCookie(null);
                    setUser(null);
                    setProfile(null);
                    setLoading(false);
                    setProfileLoading(false);
                    return;
                }

                await syncAuthSessionCookie(session?.access_token ?? null, session?.expires_in);
                const appUser = session?.user ? mapSupabaseUser(session.user) : null;
                setUser(appUser);
                setLoading(false);
                clearTimeout(safetyTimeout);

                if (appUser) {
                    fetchProfile(appUser.uid, {
                        email: appUser.email ?? undefined,
                        name: appUser.displayName ?? undefined,
                    }).then(async (prof) => {
                        const metaTerms = session?.user?.user_metadata?.accepted_terms_version as string | undefined;
                        const alreadyAccepted = Boolean(
                            prof && 'acceptedTermsVersion' in prof && (prof as { acceptedTermsVersion?: string }).acceptedTermsVersion
                        );
                        if (
                            metaTerms &&
                            prof &&
                            !alreadyAccepted &&
                            supabase
                        ) {
                            try {
                                await dataService.updateProfileLegalAcceptance(appUser.uid, {
                                    acceptedTermsVersion: metaTerms,
                                    signaturePath: null,
                                    biometricPhotoPath: null,
                                });
                                await fetchProfile(appUser.uid);
                            } catch (e) {
                                console.warn('[Auth] No se pudo persistir términos del metadata:', e);
                            }
                        }
                    }).catch(err => console.error('AuthContext: Profile fetch error', err));
                } else {
                    setProfile(null);
                    setProfileLoading(false);
                }
            });
            subscription = sub;
        } catch (e) {
            console.error('AuthContext: onAuthStateChange failed', e);
            setLoading(false);
        }

        supabase.auth.getSession()
            .then(async ({ data: { session } }) => {
                await syncAuthSessionCookie(session?.access_token ?? null, session?.expires_in);
                const appUser = session?.user ? mapSupabaseUser(session.user) : null;
                setUser(appUser);
                setLoading(false); // Immediate resolution
                if (appUser) {
                    fetchProfile(appUser.uid, { // Non-blocking
                        email: appUser.email ?? undefined,
                        name: appUser.displayName ?? undefined,
                    }).catch(() => setProfile({ role: ROLES.PLAYER, name: 'Usuario' }));
                }
                clearTimeout(safetyTimeout);
            })
            .catch((e: unknown) => {
                if (isInvalidRefreshTokenError(e)) {
                    clearSupabaseBrowserStorage();
                    void supabase.auth.signOut().catch(() => { });
                    setUser(null);
                    setProfile(null);
                    if (process.env.NODE_ENV === 'development') {
                        console.warn('[Auth] Token de refresco inválido o ausente; sesión limpiada. Vuelve a iniciar sesión.');
                    }
                } else {
                    console.error('AuthContext: getSession failed', e);
                }
                setLoading(false);
                setProfileLoading(false);
                clearTimeout(safetyTimeout);
            });

        const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
            const r = ev.reason;
            if (!isInvalidRefreshTokenError(r)) return;
            ev.preventDefault();
            clearSupabaseBrowserStorage();
            void supabase.auth.signOut().catch(() => { });
            setUser(null);
            setProfile(null);
            setLoading(false);
            setProfileLoading(false);
            if (process.env.NODE_ENV === 'development') {
                console.warn('[Auth] Error de token en segundo plano; sesión limpiada.');
            }
        };
        window.addEventListener('unhandledrejection', onUnhandledRejection);

        return () => {
            subscription?.unsubscribe();
            clearTimeout(safetyTimeout);
            window.removeEventListener('unhandledrejection', onUnhandledRejection);
        };
    }, [supabase]);

    const enableDevMode = async () => {
        if (process.env.NODE_ENV !== 'development') {
            return;
        }
        if (!supabase) {
            console.warn('AuthContext: enableDevMode ignorado (Supabase no configurado).');
            return;
        }
        const devEmail = process.env.NEXT_PUBLIC_DEV_EMAIL?.trim();
        const devPassword = process.env.NEXT_PUBLIC_DEV_PASSWORD?.trim();
        if (devEmail && devPassword) {
            try {
                await supabase.auth.signInWithPassword({ email: devEmail, password: devPassword });
                return;
            } catch (e) {
                console.warn('AuthContext: Simulación falló:', e);
            }
        }
    };

    const signInWithGoogle = async () => {
        if (!supabase) throw new Error('Supabase no está configurado. Revisa .env.local (NEXT_PUBLIC_SUPABASE_*).');
        const origin = getPublicSiteUrl();
        await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: `${origin}/` },
        });
    };

    const signInWithEmail = async (email: string, pass: string) => {
        if (!supabase) {
            const urlExists = !!process.env.NEXT_PUBLIC_SUPABASE_URL;
            const keyExists = !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
            throw new Error(`Supabase no está configurado. URL:${urlExists} Key:${keyExists}. Revisa .env.local y reinicia el servidor de desarrollo.`);
        }
        const { data, error } = await supabase.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        await syncAuthSessionCookie(data.session?.access_token ?? null, data.session?.expires_in);
        if (data.user) await fetchProfile(data.user.id, { email: data.user.email ?? undefined, name: (data.user.user_metadata?.full_name as string) || (data.user.user_metadata?.name as string) });
    };

    const signUpWithEmail = async (email: string, pass: string, name: string) => {
        if (!supabase) {
            const urlExists = !!process.env.NEXT_PUBLIC_SUPABASE_URL;
            const keyExists = !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
            throw new Error(`Supabase no está configurado. URL:${urlExists} Key:${keyExists}. Revisa .env.local y reinicia el servidor de desarrollo.`);
        }
        const passwordCheck = validateSignupPassword(pass);
        if (!passwordCheck.valid) {
            throw new Error(passwordCheck.error || 'La contraseña no cumple los requisitos.');
        }
        const origin = getPublicSiteUrl();
        const { data, error } = await supabase.auth.signUp({
            email,
            password: pass,
            options: {
                data: {
                    full_name: name,
                    name,
                    accepted_terms_version: CURRENT_TERMS_VERSION,
                    pending_ficha: true,
                },
                emailRedirectTo: `${origin}/login?confirmed=1`,
            },
        });
        if (error) throw error;
        if (!data.session) {
            return { needsEmailConfirmation: true };
        }
        if (data.user) {
            try {
                await fetchProfile(data.user.id, { email, name });
            } catch (e) {
                console.warn('[Auth] Perfil post-registro:', e);
            }
        }
        return { needsEmailConfirmation: false };
    };

    const forgotPassword = async (email: string) => {
        if (!supabase) throw new Error('Supabase no está configurado. Revisa .env.local (NEXT_PUBLIC_SUPABASE_*).');
        const redirectTo = getPasswordRecoveryRedirectUrl();
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
            redirectTo,
        });
        if (error) {
            console.error('[Auth] resetPasswordForEmail:', error.message, { redirectTo });
            throw error;
        }
    };

    const logout = async () => {
        if (supabase) {
            try {
                await supabase.auth.signOut();
            } catch (e) {
                console.error('AuthContext: Error during signOut:', e);
            }
        }
        await syncAuthSessionCookie(null);
        clearSupabaseBrowserStorage();
        setUser(null);
        setProfile(null);
    };

    const isAdmin = !!isAdminAccess(profile?.role, user?.email ?? undefined);
    const isPlayer = !!(profile?.role === ROLES.PLAYER);
    const isMarker = !!(profile?.role === ROLES.MARKER);
    const markerCanchas: string[] = isMarker && Array.isArray(profile?.markerCanchas) ? profile.markerCanchas : [];
    const canMarkInCancha = (canchaId: string) =>
        canMarkInCanchaFromAuth({
            isAdmin,
            role: profile?.role,
            markerCanchas,
            canchaId,
        });
    const refreshProfile = async () => {
        if (user?.uid) await fetchProfile(user.uid);
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                profile,
                profileLoading,
                loading,
                signInWithGoogle,
                signInWithEmail,
                signUpWithEmail,
                forgotPassword,
                enableDevMode,
                logout,
                isAdmin,
                isPlayer,
                isMarker,
                markerCanchas,
                canMarkInCancha,
                refreshProfile,
            }}
        >
            {loading ? (
                <div
                    className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-2xl animate-pulse"
                    style={{
                        minHeight: '100dvh',
                        background: '#0a0a0a',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#ccff00',
                        fontWeight: 900,
                    }}
                >
                    <span>Padel</span>
                    <span style={{ color: '#fff', marginLeft: 8 }}>Smart</span>
                    <div style={{ marginLeft: 16, width: 16, height: 16, borderRadius: '50%', background: '#ccff00' }} />
                </div>
            ) : (
                children
            )}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
