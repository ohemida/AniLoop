const DAY = 86_400_000;
const INTERVALS = [1, 3, 7];
const LIMIT = 200;
export const reviewKey = (item) => item.category + ':' + item.id;

export function addMisses(items, misses, now = Date.now()) {
  // Placeholder ids of masked ranked questions (cloud/mask.js) are never saved; answered ones have real ids.
  const incoming = new Map(
    misses.filter((item) => item.id && !String(item.id).startsWith('masked:')).map((item) => [reviewKey(item), item]),
  );
  return [
    ...items.filter((item) => !incoming.has(reviewKey(item))),
    ...[...incoming.values()].map((item) => ({...item, stage: 0, timestamp: now, due: now + DAY})),
  ].slice(-LIMIT);
}

export function dueReviews(items, now = Date.now()) {
  return items.filter((item) => item.due <= now).sort((a, b) => a.due - b.due);
}

export function reviewAnswer(items, key, correct, now = Date.now()) {
  return items.flatMap((item) => {
    if (reviewKey(item) !== key) return [item];
    const stage = correct ? item.stage + 1 : 0;
    if (stage === INTERVALS.length) return [];
    return [{...item, stage, timestamp: now, due: now + INTERVALS[stage] * DAY}];
  });
}

export function missedAnime(game, category) {
  const answered = game?.answers?.[game.index];
  if (!answered) return [];
  const question = game.questions[game.index];
  if (category === 'character') {
    return question.flatMap((id, i) => {
      const guess = answered.entries?.[i];
      return guess?.character && guess.anime ? [] : [{id, category, ref: game.characterRefs?.[game.index]?.[i]}];
    });
  }
  const correct = answered.correct ?? game.scores[game.index] > 0;
  return correct ? [] : [{id: question, category}];
}
