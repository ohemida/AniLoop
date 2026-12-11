-- AniLoop, GameLoop and ToonLoop share one Supabase project and therefore one login (auth.users).
-- Deleting an AniLoop account used to delete that shared login, which silently wiped the player's
-- GameLoop and ToonLoop accounts too. From now on it removes only AniLoop data; the login itself is
-- deleted only when no other Loop still has a profile for it.
-- Run once in the Supabase SQL Editor after cloud_runtime.sql and duels.sql. Safe to rerun.
BEGIN;

-- The cleanup that used to run only from the auth.users delete trigger, callable for one player.
CREATE OR REPLACE FUNCTION public.aniloop_scrub_actor(p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; members jsonb; v jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(871026482);
 DELETE FROM public.aniloop_runtime WHERE key LIKE 'friend:%' AND value->'members' ? p_actor::text;
 UPDATE public.aniloop_runtime SET value=jsonb_set(value,'{ids}',(value->'ids')-p_actor::text),revision=revision+1
  WHERE key LIKE 'friends:%' AND value->'ids' ? p_actor::text;
 FOR r IN SELECT key,value FROM public.aniloop_runtime WHERE key LIKE 'room:%' AND EXISTS(
   SELECT 1 FROM jsonb_array_elements(value->'members') m WHERE m->>'id'=p_actor::text) LOOP
  SELECT COALESCE(jsonb_agg(m),'[]'::jsonb) INTO members FROM jsonb_array_elements(r.value->'members') m
   WHERE m->>'id'<>p_actor::text;
  IF jsonb_array_length(members)=0 THEN DELETE FROM public.aniloop_runtime WHERE key=r.key;
  ELSE
   v=jsonb_set(r.value,'{members}',members);
   IF v->'state' ? 'players' THEN v=jsonb_set(v,'{state,players}',(v->'state'->'players')-p_actor::text); END IF;
   IF v->>'owner'=p_actor::text THEN v=jsonb_set(v,'{owner}',members->0->'id'); END IF;
   v=jsonb_set(v,'{revision}',to_jsonb((v->>'revision')::integer+1));
   UPDATE public.aniloop_runtime SET value=v,revision=revision+1 WHERE key=r.key;
  END IF;
 END LOOP;
 DELETE FROM public.aniloop_runtime WHERE key LIKE 'duel:%' AND
  (value->'players') @> jsonb_build_array(jsonb_build_object('id', p_actor));
 UPDATE public.aniloop_runtime SET value=jsonb_build_object('waiting',null), revision=revision+1
  WHERE (key='duel-queue' OR key LIKE 'duel-queue:%') AND value->'waiting'->>'id'=p_actor::text;
END $$;
REVOKE ALL ON FUNCTION public.aniloop_scrub_actor(uuid) FROM PUBLIC,anon,authenticated;

-- The auth.users trigger keeps working (e.g. when the last Loop deletes the login) through the same code.
CREATE OR REPLACE FUNCTION public.aniloop_cloud_scrub_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.aniloop_scrub_actor(OLD.id);
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.aniloop_cloud_scrub_user() FROM PUBLIC,anon,authenticated;

-- Returns 'aniloop' when only AniLoop data was removed, 'all' when the shared login was deleted too.
DROP FUNCTION IF EXISTS public.aniloop_delete_own_account();
CREATE FUNCTION public.aniloop_delete_own_account()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); methods jsonb := auth.jwt()->'amr'; other text; elsewhere boolean := false;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
 -- Require a recent password authentication, not just a refreshed old token.
 IF jsonb_typeof(methods) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Re-enter your password first'; END IF;
 IF NOT EXISTS (
   SELECT FROM jsonb_array_elements(methods) m
   WHERE m->>'method'='password' AND
   CASE WHEN m->>'timestamp' ~ '^[0-9]{1,12}$'
     THEN extract(epoch FROM now())-(m->>'timestamp')::numeric BETWEEN -30 AND 300
     ELSE false END
 ) THEN RAISE EXCEPTION 'Re-enter your password first'; END IF;

 PERFORM public.aniloop_scrub_actor(actor);
 DELETE FROM public.aniloop_runtime WHERE owner_id=actor;
 DELETE FROM public.aniloop_reminders WHERE user_id=actor;
 DELETE FROM public.aniloop_admins WHERE user_id=actor;
 -- Scores, friendships, wallet, cosmetics and daily claims cascade from the profile.
 DELETE FROM public.aniloop_profiles WHERE id=actor;

 -- Any other Loop (gameloop_profiles, toonloop_profiles, future ones) still using this login keeps it.
 FOR other IN SELECT tablename FROM pg_tables
   WHERE schemaname='public' AND tablename ~ '^[a-z]+loop_profiles$' AND tablename<>'aniloop_profiles' LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1)', other) INTO elsewhere USING actor;
  EXIT WHEN elsewhere;
 END LOOP;
 IF elsewhere THEN RETURN 'aniloop'; END IF;
 DELETE FROM auth.users WHERE id=actor;
 RETURN 'all';
END;
$$;
REVOKE ALL ON FUNCTION public.aniloop_delete_own_account() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_delete_own_account() TO authenticated;
COMMIT;
