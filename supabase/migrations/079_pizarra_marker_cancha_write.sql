-- =============================================================================
-- 079: Escritura de marcador/pizarra por cancha
-- Admin o marker asignado a esa pista (profiles.marker_canchas).
-- SELECT sigue público (TV / pizarra de solo lectura).
-- Idempotente. No destructiva. No aplica el agente en prod.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.can_write_marker_cancha(p_cancha_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND p_cancha_id IS NOT NULL
    AND btrim(p_cancha_id) <> ''
    AND (
      lower(coalesce(public.get_my_role(), '')) = 'admin'
      OR (
        lower(coalesce(public.get_my_role(), '')) = 'marker'
        AND EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND coalesce(p.marker_canchas, '{}'::text[]) @> ARRAY[p_cancha_id]::text[]
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.can_write_marker_cancha(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_write_marker_cancha(text) TO authenticated;

COMMENT ON FUNCTION public.can_write_marker_cancha(text) IS
  'True si el JWT es admin o marker asignado a p_cancha_id (cancha_N). TV/pizarra no escribe.';

DROP POLICY IF EXISTS "pizarra_cancha_write_staff" ON public.pizarra_cancha;
DROP POLICY IF EXISTS "pizarra_cancha_write_marker" ON public.pizarra_cancha;
CREATE POLICY "pizarra_cancha_write_marker"
  ON public.pizarra_cancha FOR ALL
  TO authenticated
  USING (public.can_write_marker_cancha('cancha_' || court_number::text))
  WITH CHECK (public.can_write_marker_cancha('cancha_' || court_number::text));

DO $$
BEGIN
  IF to_regclass('public.pizarra_cancha_state') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "pizarra_cancha_state_write_staff" ON public.pizarra_cancha_state';
    EXECUTE 'DROP POLICY IF EXISTS "pizarra_cancha_state_write_marker" ON public.pizarra_cancha_state';
    EXECUTE $p$
      CREATE POLICY "pizarra_cancha_state_write_marker"
        ON public.pizarra_cancha_state FOR ALL
        TO authenticated
        USING (public.can_write_marker_cancha(cancha_id))
        WITH CHECK (public.can_write_marker_cancha(cancha_id))
    $p$;
  END IF;
END $$;
