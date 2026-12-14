/**
 * Quién puede escribir en el marcador de una cancha.
 * Admin: cualquier pista. Marker: solo las pistas de `marker_canchas`.
 * El dueño/organizador del torneo se evalúa aparte (ownerId / owners).
 */

export function normalizeCanchaId(raw: string | number | null | undefined): string {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    if (/^cancha_\d+$/i.test(s)) return s.toLowerCase();
    const n = Number(s);
    if (Number.isInteger(n) && n >= 1) return `cancha_${n}`;
    return s;
}

export function markerCanchaList(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((id) => normalizeCanchaId(id)).filter(Boolean);
}

export function canMarkInCanchaFromAuth(opts: {
    isAdmin: boolean;
    role?: string | null;
    markerCanchas?: unknown;
    canchaId: string;
}): boolean {
    if (opts.isAdmin) return true;
    const role = String(opts.role || '').toLowerCase();
    if (role !== 'marker') return false;
    const id = normalizeCanchaId(opts.canchaId);
    if (!id) return false;
    return markerCanchaList(opts.markerCanchas).includes(id);
}

export function isTournamentOrganizer(
    userId: string | undefined | null,
    tournament: { ownerId?: string | null; owner_id?: string | null; owners?: string[] | null } | null | undefined,
    email?: string | null,
): boolean {
    if (!userId || !tournament) return false;
    if (tournament.ownerId === userId || tournament.owner_id === userId) return true;
    if (email && Array.isArray(tournament.owners)) {
        const needle = email.toLowerCase();
        return tournament.owners.some((e) => String(e || '').toLowerCase() === needle);
    }
    return false;
}

/** Admin, marker de esa pista, o dueño/organizador del torneo. */
export function mayWriteMatchScore(opts: {
    isAdmin: boolean;
    role?: string | null;
    markerCanchas?: unknown;
    canchaId: string;
    userId?: string | null;
    tournamentOwnerId?: string | null;
    email?: string | null;
    tournament?: { ownerId?: string | null; owner_id?: string | null; owners?: string[] | null } | null;
}): boolean {
    if (canMarkInCanchaFromAuth(opts)) return true;
    if (opts.tournamentOwnerId && opts.userId && opts.tournamentOwnerId === opts.userId) return true;
    return isTournamentOrganizer(opts.userId, opts.tournament, opts.email);
}
