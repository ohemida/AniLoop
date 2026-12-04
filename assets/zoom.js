import {eligible, rng, shuffled, ZOOM} from '../core.js';

const LEVELS = ['Easy', 'Medium', 'Hard'];
const SCALES = [4, 2.5, 1.5, 1];
export const zoomScale = (clues, finished = false) => (finished ? 1 : SCALES[clues]);
export const canPlayZoom = (entries) => entries.filter((entry) => eligible(entry, ZOOM.id)).length >= ZOOM.rounds;

export function zoomPoint(seed, index) {
  const random = rng(seed + ':zoom-point:' + index);
  return [random(), random()].map((value) => Math.round(20 + value * 60));
}

export function createZoomSession(number, seed, entries, packKey, {previous = null, recent = []} = {}) {
  if (!canPlayZoom(entries)) throw new Error('Zoom requires three anime with screenshots.');
  const random = rng(seed + ':zoom');
  const old = new Set(previous?.games?.zoom?.questions || []);
  const shown = new Set(recent);
  const used = new Set();
  const candidates = shuffled(
    entries.filter((entry) => eligible(entry, ZOOM.id)),
    random,
  );
  const rounds = LEVELS.map((level) => {
    const remaining = candidates.filter((entry) => !used.has(entry.id));
    const unseen = (entry) => entry.screenshots.some((still) => !shown.has(still));
    const prioritized = [
      (entry) => entry.difficulty?.screenshot === level && !old.has(entry.id) && unseen(entry),
      (entry) => entry.difficulty?.screenshot === level && unseen(entry),
      unseen,
      (entry) => entry.difficulty?.screenshot === level,
    ];
    let entry = remaining[0];
    for (const matches of prioritized) {
      const match = remaining.find(matches);
      if (match) {
        entry = match;
        break;
      }
    }
    used.add(entry.id);
    const stills = shuffled(
      entry.screenshots.map((_, index) => index),
      random,
    );
    const frame = stills.find((index) => !shown.has(entry.screenshots[index])) ?? stills[0];
    shown.add(entry.screenshots[frame]);
    return {entry, frame, level};
  });
  return {
    version: 2,
    mode: 'loop',
    number,
    seed,
    packKey,
    category: ZOOM.id,
    createdAt: new Date().toISOString(),
    games: {
      zoom: {
        questions: rounds.map(({entry}) => entry.id),
        frames: rounds.map(({frame}) => [frame]),
        levels: rounds.map(({entry, level}) => entry.difficulty?.screenshot || level),
        index: 0,
        scores: [],
        answers: [],
        hints: [],
        guesses: [],
        attempt: 1,
        done: false,
      },
    },
  };
}

/** Adds a Zoom game to a Daily session: three questions, preferring anime and stills the Screenshots category doesn't use. */
export function addZoomGame(session, entries) {
  if (session.games.zoom || !canPlayZoom(entries)) return session;
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const shots = session.games.screenshot || {questions: [], frames: []};
  const recent = shots.questions.flatMap((id, round) =>
    (shots.frames?.[round] || []).map((frame) => byId.get(id)?.screenshots?.[frame]).filter(Boolean),
  );
  const zoom = createZoomSession(session.number, session.seed + ':daily-zoom', entries, session.packKey, {
    previous: {games: {zoom: {questions: shots.questions}}},
    recent,
  }).games.zoom;
  session.games.zoom = {...zoom, characterRefs: []};
  return session;
}
