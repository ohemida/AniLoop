-- Infinity rounds have six categories (Zoom, up to 130,000 points) and are scored by the server from
-- 5 December 2026. The Infinity leaderboard restarts then; older Infinity scores stay in the table (for
-- statistics and Wrapped) but no longer rank. Run once in the Supabase SQL Editor. Safe to rerun.
-- Requires daily_zoom.sql (score limit 130,000).
CREATE OR REPLACE FUNCTION public.aniloop_cloud_leaderboard(p_mode text,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF p_mode NOT IN ('daily','infinity') OR p_period NOT IN ('all','week','today') THEN RAISE EXCEPTION 'Invalid leaderboard filter'; END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO result FROM (
  SELECT p.id AS "userId",p.username,max(s.score) AS score,count(*)::integer AS rounds
  FROM public.aniloop_scores s JOIN public.aniloop_profiles p ON p.id=s.user_id
  WHERE s.mode=p_mode
   AND (p_mode<>'infinity' OR s.created_at>='2026-12-05T00:00:00Z'::timestamptz)
   AND (p_period='all' OR s.created_at>=CASE WHEN p_period='week' THEN now()-interval '7 days' ELSE date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' END)
  GROUP BY p.id,p.username ORDER BY max(s.score) DESC,count(*) DESC,min(s.created_at),lower(p.username) LIMIT 100
 ) t;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.aniloop_cloud_leaderboard(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_cloud_leaderboard(text,text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.aniloop_cloud_friend_scores(p_ids uuid[],p_day date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',u,'bestInfinity',(SELECT max(score) FROM public.aniloop_scores WHERE user_id=u AND mode='infinity' AND created_at>='2026-12-05T00:00:00Z'::timestamptz),'infinityRounds',(SELECT count(*) FROM public.aniloop_scores WHERE user_id=u AND mode='infinity' AND created_at>='2026-12-05T00:00:00Z'::timestamptz),'daily',(SELECT COALESCE(jsonb_agg(jsonb_build_object('day',quiz_day,'score',score,'breakdown',breakdown)),'[]'::jsonb) FROM public.aniloop_scores WHERE user_id=u AND mode='daily' AND quiz_day BETWEEN p_day-6 AND p_day))),'[]'::jsonb)
 FROM unnest(p_ids[1:201]) u
$$;
REVOKE ALL ON FUNCTION public.aniloop_cloud_friend_scores(uuid[],date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_cloud_friend_scores(uuid[],date) TO service_role;
