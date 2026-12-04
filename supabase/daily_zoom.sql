-- Dailies from 5 December 2026 have Zoom as a sixth category and are worth up to 130,000 points.
-- Run once in the Supabase SQL Editor BEFORE deploying the Edge Function that adds Zoom; otherwise
-- finishing a 130k Daily cannot be saved. Safe to rerun; existing scores are unchanged.
ALTER TABLE public.aniloop_scores DROP CONSTRAINT IF EXISTS aniloop_scores_score_check;
ALTER TABLE public.aniloop_scores ADD CONSTRAINT aniloop_scores_score_check CHECK (score BETWEEN 0 AND 130000);
ALTER TABLE public.aniloop_daily_claims DROP CONSTRAINT IF EXISTS aniloop_daily_claims_score_check;
ALTER TABLE public.aniloop_daily_claims
  ADD CONSTRAINT aniloop_daily_claims_score_check CHECK (score BETWEEN 0 AND 130000);
