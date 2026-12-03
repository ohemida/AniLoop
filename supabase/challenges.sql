-- Run after setup.sql and cloud_runtime.sql.
CREATE OR REPLACE FUNCTION public.aniloop_challenge_leaderboard(p_mode text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT COALESCE(jsonb_agg(to_jsonb(ranked) ORDER BY ranked.score DESC,ranked.rounds DESC,lower(ranked.username)),'[]'::jsonb) FROM (
   SELECT p.id AS "userId",p.username,(r.value->>'score')::integer AS score,(r.value->>'rounds')::integer AS rounds
   FROM public.aniloop_runtime r JOIN public.aniloop_profiles p ON p.id=r.owner_id
   WHERE r.key LIKE 'challenge-score:%' AND r.value->>'mode'=p_mode
   ORDER BY score DESC,rounds DESC,lower(p.username) LIMIT 100
 ) ranked;
$$;
REVOKE ALL ON FUNCTION public.aniloop_challenge_leaderboard(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_challenge_leaderboard(text) TO service_role;
