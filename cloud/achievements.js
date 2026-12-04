import catalogue from '../assets/achievement-catalogue.json' with {type: 'json'};
import {CATEGORIES, totalScore, sessionCategories, sessionMax} from '../core.js';
import {newAccount} from './engine.js';

export function answerAchievement(session, payload) {
  const {category, action, index} = payload;
  if (action !== 'answer') return {};
  const game = session.games[category],
    answer = game?.answers[index];
  if (!answer) return {};
  if (category === 'anidle' && answer.correct && answer.attempt === 1) return {firstGuess: 1};
  if (category === 'screenshot' && game.levels[index] === 'Hard' && answer.correct && !answer.hints.length)
    return {hardScreenshots: 1};
  if (category === 'character' && answer.entries.every((entry) => entry.character)) return {characterSet: 1};
  return {};
}
export const isPerfect = (session) =>
  sessionCategories(session).every(({id}) => session.games[id].done) && totalScore(session) === sessionMax(session);

export function sameQuestions(run, expected) {
  return CATEGORIES.every(
    ({id}) =>
      JSON.stringify(run?.games?.[id]?.questions) === JSON.stringify(expected.games[id].questions) &&
      JSON.stringify(run?.games?.[id]?.characterRefs) === JSON.stringify(expected.games[id].characterRefs),
  );
}
export function partyWinner(players) {
  if (players.length < 2) return null;
  const high = Math.max(...players.map(({score}) => score));
  const winners = players.filter(({score}) => score === high);
  return winners.length === 1 ? winners[0].id : null;
}
export async function grantAchievements(tx, owner, {add = {}, max = {}, archiveDay} = {}, account = null) {
  if (!archiveDay && !Object.keys(add).length && !Object.keys(max).length) return [];
  const key = 'account:' + owner;
  account ??= (await tx.get(key)) || newAccount();
  const state = (account.achievements ??= {counts: {}, unlocked: {}, archiveDays: []});
  if (archiveDay) {
    if (state.archiveDays.includes(archiveDay)) return [];
    state.archiveDays.push(archiveDay);
    max = {...max, archive: state.archiveDays.length};
  }
  for (const [metric, amount] of Object.entries(add)) state.counts[metric] = (state.counts[metric] || 0) + amount;
  for (const [metric, amount] of Object.entries(max))
    state.counts[metric] = Math.max(amount, state.counts[metric] || 0);
  const granted = [];
  for (const item of catalogue) {
    if (state.unlocked[item.id] || (state.counts[item.metric] || 0) < item.target) continue;
    state.unlocked[item.id] = new Date().toISOString();
    account.shards += item.shards;
    granted.push(item.id);
  }
  await tx.put(key, account, owner);
  return granted;
}
