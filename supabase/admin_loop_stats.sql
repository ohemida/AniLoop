-- Admin overview across every Loop that shares this Supabase project (AniLoop, GameLoop, ToonLoop, ...).
-- Only counts: no usernames, emails or scores leave the database. Callable by the Edge Function only.
-- Run once in the Supabase SQL Editor. Safe to rerun.
CREATE OR REPLACE FUNCTION public.aniloop_admin_loop_stats()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE loop_name text; loops jsonb := '[]'::jsonb; row jsonb; ids text := ''; multi bigint := 0;
BEGIN
 FOR loop_name IN
  SELECT substring(p.tablename FROM '^([a-z]+loop)_profiles$') FROM pg_tables p
  WHERE p.schemaname='public' AND p.tablename ~ '^[a-z]+loop_profiles$'
   AND EXISTS(SELECT 1 FROM pg_tables s WHERE s.schemaname='public' AND s.tablename=substring(p.tablename FROM '^([a-z]+loop)_profiles$')||'_scores')
  ORDER BY 1
 LOOP
  EXECUTE format($q$SELECT jsonb_build_object(
    'loop', %L,
    'players', (SELECT count(*) FROM public.%I),
    'newPlayers7d', (SELECT count(*) FROM public.%I WHERE created_at >= now() - interval '7 days'),
    'active7d', (SELECT count(DISTINCT user_id) FROM public.%I WHERE created_at >= now() - interval '7 days'),
    'dailiesToday', (SELECT count(*) FROM public.%I WHERE mode='daily' AND quiz_day=(now() AT TIME ZONE 'UTC')::date),
    'dailies7d', (SELECT count(*) FROM public.%I WHERE mode='daily' AND quiz_day > (now() AT TIME ZONE 'UTC')::date - 7)
   )$q$, loop_name, loop_name||'_profiles', loop_name||'_profiles', loop_name||'_scores', loop_name||'_scores',
   loop_name||'_scores') INTO row;
  loops := loops || jsonb_build_array(row);
  ids := ids || CASE WHEN ids='' THEN '' ELSE ' UNION ALL ' END || format('SELECT id FROM public.%I', loop_name||'_profiles');
 END LOOP;
 IF ids <> '' THEN
  EXECUTE 'SELECT count(*) FROM (SELECT id FROM (' || ids || ') x GROUP BY id HAVING count(*) > 1) m' INTO multi;
 END IF;
 RETURN jsonb_build_object('loops', loops, 'logins', (SELECT count(*) FROM auth.users), 'multiLoop', multi);
END $$;
REVOKE ALL ON FUNCTION public.aniloop_admin_loop_stats() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_admin_loop_stats() TO service_role;
