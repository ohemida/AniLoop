-- Run after setup.sql and cloud_runtime.sql.
CREATE INDEX IF NOT EXISTS aniloop_daily_scores_user_day
 ON public.aniloop_scores (user_id, quiz_day) WHERE mode='daily';

CREATE OR REPLACE FUNCTION public.aniloop_daily_streak(p_user uuid, p_day date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH days AS (
   SELECT DISTINCT quiz_day FROM public.aniloop_scores
   WHERE user_id=p_user AND mode='daily' AND quiz_day<=p_day
 ), islands AS (
   SELECT quiz_day, quiz_day-(row_number() OVER (ORDER BY quiz_day))::integer AS run
   FROM days
 ), runs AS (
   SELECT count(*)::integer AS length, max(quiz_day) AS last_day
   FROM islands GROUP BY run
 )
 SELECT jsonb_build_object(
   'day', p_day,
   'current', COALESCE(max(length) FILTER (WHERE last_day>=p_day-1),0),
   'best', COALESCE(max(length),0),
   'atRisk', COALESCE(bool_or(last_day=p_day-1),false),
   'completedToday', COALESCE(bool_or(last_day=p_day),false)
 ) FROM runs;
$$;
REVOKE ALL ON FUNCTION public.aniloop_daily_streak(uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.aniloop_daily_streak(uuid,date) TO service_role;

