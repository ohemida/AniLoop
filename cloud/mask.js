// What the browser may know about a ranked question before it is answered (hosted Daily, ranked packs,
// Hardcore, Duels). Unanswered questions get a placeholder id instead of the anime id, and only the media
// the player has unlocked so far is included, as sealed links (see media.js). The browser looks the
// placeholder up like a normal pool entry, so the game views work unchanged. Answered questions keep
// their real id, so results show the right anime.
import {compareAnime, maskTitle} from '../core.js';
import {zoomPoint, zoomScale} from '../assets/zoom.js';
import {mediaRef} from './media.js';

const revealed = (game, category, round) => (category === 'anidle' ? game.done : round < game.scores.length);
const image = (url, salt, options) => (url ? mediaRef({u: url, s: salt, ...options}) : null);

/**
 * Masks one game. `context` = {byId, prefix, salt, seed}: prefix keeps placeholder ids of different
 * screens apart, salt makes the sealed links differ per Daily / run / Duel, and seed is the session seed
 * the Zoom point is derived from. Returns {game, media}, where media maps placeholder ids to entries.
 */
export function maskGame(game, category, context) {
  const {byId, prefix, salt, seed} = context;
  const media = {};
  const masked = structuredClone(game);
  const current = game.index ?? 0;
  const placeholder = (round, slot = null) => `masked:${prefix}:${category}:${round}${slot === null ? '' : ':' + slot}`;
  game.questions.forEach((question, round) => {
    if (revealed(game, category, round)) return;
    const near = round === current || round === current + 1;
    const active = round === current;
    if (category === 'character') {
      masked.questions[round] = question.map((_, slot) => placeholder(round, slot));
      masked.characterRefs[round] = question.map((_, slot) => placeholder(round, slot) + ':character');
      question.forEach((animeId, slot) => {
        const entry = byId.get(animeId),
          ref = game.characterRefs?.[round]?.[slot],
          character = entry?.characters?.find((c) => c.id === ref);
        const id = placeholder(round, slot);
        media[id] = {
          id,
          masked: true,
          title: '',
          characters: [
            {
              id: id + ':character',
              name: '',
              aliases: [],
              image: near ? image(character?.image || entry?.characterImage, salt, {w: 360}) : null,
              // The voice clue: whether there is one, and the name only once the round's clue is bought.
              ...(active && character?.voice
                ? {voice: game.hints.includes(1) ? character.voice : '', hasVoice: true}
                : {}),
            },
          ],
        };
      });
      return;
    }
    const entry = byId.get(question),
      id = placeholder(round);
    masked.questions[round] = id;
    const out = {id, masked: true, title: '', englishTitle: '', japaneseTitle: ''};
    if (category === 'screenshot') {
      const frames = game.frames?.[round]?.length ? game.frames[round] : [0];
      const unlocked = active ? [0, ...[1, 2].filter((n) => game.hints.includes(n))] : near ? [0] : [];
      out.screenshots = [];
      for (const n of unlocked) {
        const frame = frames[n];
        if (frame !== undefined) out.screenshots[frame] = image(entry.screenshots[frame], salt, {w: 1280});
      }
      if (active && game.hints.includes(3)) {
        out.englishTitle = maskTitle(entry.englishTitle || entry.alternativeTitle || entry.title);
        out.japaneseTitle = maskTitle(entry.japaneseTitle || entry.title);
        out.title = maskTitle(entry.title);
      }
    } else if (category === 'zoom') {
      // Each zoom level is its own image, cut on the server; the full still is never sent before the answer.
      const frame = game.frames?.[round]?.[0] ?? 0;
      const [x, y] = zoomPoint(seed, round);
      const scale = zoomScale(active ? game.hints.length : 0);
      out.zoomCropped = true;
      out.screenshots = [];
      if (near) out.screenshots[frame] = image(entry.screenshots[frame], salt, {crop: [x, y, scale]});
    } else if (category === 'opening' || category === 'ending') {
      // Audio and video come straight from AnimeThemes, as before; only the current track is sent.
      if (active && entry[category]) {
        const {audio, video, videoWindow, fullLength, videoStartFraction, demo} = entry[category];
        out[category] = {audio, video, videoWindow, fullLength, videoStartFraction, demo};
      }
      if (active && category === 'ending' && game.hints.length)
        out.cover = image(entry.cover, salt, {w: 300, blur: 14});
    } else if (category === 'anidle') {
      const attempt = game.attempt || 1;
      out.feedback = Object.fromEntries(
        (game.guesses || [])
          .map((guess) => byId.get(guess.id))
          .filter(Boolean)
          .map((guess) => [guess.id, compareAnime(guess, entry)]),
      );
      out.cover = attempt >= 13 ? image(entry.cover, salt, {w: 200, blur: 12}) : null;
      out.synopsis = attempt >= 18 ? entry.synopsis || 'No synopsis available.' : '';
      out.popularCharacter = attempt >= 22 ? entry.popularCharacter || '' : '';
    }
    media[id] = out;
  });
  return {game: masked, media};
}

/** Masks every game of a session. Returns {session, media}. */
export function maskSession(session, context) {
  const media = {};
  const out = {...session, games: {}};
  for (const [category, game] of Object.entries(session.games || {})) {
    const result = maskGame(game, category, {...context, seed: context.seed ?? session.seed});
    out.games[category] = result.game;
    Object.assign(media, result.media);
  }
  return {session: out, media};
}
