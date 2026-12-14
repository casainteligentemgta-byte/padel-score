import { NextResponse } from 'next/server';
import { isGuardResponse, requireAuth, requireMarkerCanchaAccess } from '@/lib/apiGuard';
import { getSupabaseServiceClient } from '@/lib/supabase/server';

function parsePositiveCourtInteger(raw: unknown): number | null {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) return null;
    return n;
}

export async function POST(req: Request) {
    const session = await requireAuth(req);
    if (isGuardResponse(session)) return session;

    const supabase = getSupabaseServiceClient();
    if (!supabase) {
        return NextResponse.json({ error: 'No configurado' }, { status: 501 });
    }
    let body: { courtNumber: number; tournamentId: string; matchId: string };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
    }
    const { courtNumber, tournamentId, matchId } = body;
    const parsedCourt = parsePositiveCourtInteger(courtNumber);
    if (parsedCourt == null) {
        return NextResponse.json({ error: 'courtNumber debe ser un entero >= 1' }, { status: 400 });
    }
    if (!tournamentId?.trim() || !matchId?.trim()) {
        return NextResponse.json({ error: 'tournamentId y matchId son obligatorios' }, { status: 400 });
    }
    const { data: trow } = await supabase
        .from('tournaments')
        .select('owner_id')
        .eq('id', String(tournamentId).trim())
        .maybeSingle();
    const auth = await requireMarkerCanchaAccess(req, `cancha_${parsedCourt}`, {
        tournamentOwnerId: (trow as { owner_id?: string } | null)?.owner_id ?? null,
    });
    if (isGuardResponse(auth)) return auth;
    const { error } = await supabase
        .from('pizarra_cancha')
        .upsert(
            {
                court_number: parsedCourt,
                tournament_id: String(tournamentId).trim(),
                match_id: String(matchId).trim(),
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'court_number' }
        );
    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
    const session = await requireAuth(req);
    if (isGuardResponse(session)) return session;

    const supabase = getSupabaseServiceClient();
    if (!supabase) {
        return NextResponse.json({ error: 'No configurado' }, { status: 501 });
    }
    let body: { courtNumber: number };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
    }
    const num = parsePositiveCourtInteger(body?.courtNumber);
    if (num == null) {
        return NextResponse.json({ error: 'courtNumber debe ser un entero >= 1' }, { status: 400 });
    }
    const auth = await requireMarkerCanchaAccess(req, `cancha_${num}`);
    if (isGuardResponse(auth)) return auth;
    const { error } = await supabase
        .from('pizarra_cancha')
        .delete()
        .eq('court_number', num);
    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
}