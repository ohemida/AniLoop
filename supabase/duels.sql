-- Run after setup.sql and cloud_runtime.sql.
CREATE OR REPLACE FUNCTION public.aniloop_duel_leaderboard()
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT COALESCE(jsonb_agg(to_jsonb(ranked)),'[]'::jsonb) FROM (
   SELECT p.id AS "userId", p.username, (r.value->>'rating')::integer AS score,
     (r.value->>'played')::integer AS rounds, (r.value->>'wins')::integer AS wins
   FROM public.aniloop_runtime r JOIN public.aniloop_profiles p ON p.id=r.owner_id
   WHERE r.key LIKE 'duel-rating:%'
   ORDER BY score DESC, wins DESC, lower(p.username) LIMIT 100
 ) ranked;
$$;
REVOKE ALL ON FUNCTION public.aniloop_duel_leaderboard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_duel_leaderboard() TO service_role;

CREATE OR REPLACE FUNCTION public.aniloop_remove_duel_participant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.aniloop_runtime WHERE key LIKE 'duel:%' AND
  (value->'players') @> jsonb_build_array(jsonb_build_object('id', OLD.id));
 UPDATE public.aniloop_runtime SET value=jsonb_build_object('waiting',null), revision=revision+1
  WHERE (key='duel-queue' OR key LIKE 'duel-queue:%') AND value->'waiting'->>'id'=OLD.id::text;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.aniloop_remove_duel_participant() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS aniloop_remove_duel_participant ON auth.users;
CREATE TRIGGER aniloop_remove_duel_participant BEFORE DELETE ON auth.users
 FOR EACH ROW EXECUTE FUNCTION public.aniloop_remove_duel_participant();

