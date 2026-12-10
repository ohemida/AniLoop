import {ARCHIVE_START, LOOP_CATEGORIES, sessionCategories, totalScore} from '../core.js';
import {localize, t} from './i18n.js';
import {FRAMES} from './avatar.js';
import {titleText} from './cosmetics.js';

const URL = 'https://ohemida.github.io/AniLoop/';
const GLYPHS = {correct: '🟩', clue: '🟨', wrong: '⬛'};
const BLOCKS = {correct: '#49ac77', clue: '#e8b74e', wrong: '#383541'};
const FRAME_COLOURS = {
  'al-orbs': ['#ff8c1a', '#d61a1a'],
  'al-plate': ['#c9ced8', '#1d2f6f'],
  'al-straw': ['#f2d27a', '#c1121f'],
  'al-eye': ['#c1121f', '#111111'],
  'al-wall': ['#a09f96', '#4f4f4a'],
  'al-note': ['#111111', '#e8e8e8'],
  classic: ['#65516f'],
  silver: ['#c5c6d3', '#7d828d'],
  orbit: ['#a78bb5', '#705c7c'],
  starlit: ['#b1a3c9'],
  fern: ['#7da58d'],
  ink: ['#e8ecf5'],
  lunar: ['#8e8aa5'],
  sakura: ['#f0a6c4'],
  neon: ['#ff4fd8', '#4fe3ff'],
  ember: ['#ff7a2f', '#ffb347'],
  aurora: ['#3ee6b0', '#6f8bff', '#c47bff'],
  holo: ['#9affe1', '#9af5c2', '#f4bbff'],
  galaxy: ['#5b4bd6', '#8e7cff'],
};
const FRAME_GLYPHS = {starlit: '✦', fern: '❧', lunar: '☾', sakura: '✿', ember: '♛', galaxy: '✦', 'al-orbs': '★', 'al-plate': '◈', 'al-eye': '◉', 'al-wall': '▦', 'al-note': '✎'};
const NAME_COLOURS = {
  'name-sakura': ['#ffb3d1'],
  'name-ice': ['#9fe8ff'],
  'name-gold': ['#ffe9a8', '#e0b04a'],
  'name-sunset': ['#ffb06b', '#a77bff'],
  'name-aurora': ['#3ee6b0', '#6f8bff', '#c47bff'],
};

function block(category, game, score, i) {
  const answer = game.answers?.[i];
  const correct =
    category === 'character' && answer?.entries
      ? answer.entries.length === 4 && answer.entries.every((entry) => entry.character)
      : (answer?.correct ?? score > 0);
  if (!correct) return 'wrong';
  const clue = (answer?.hints?.length || 0) > 0 || (category === 'anidle' && answer?.attempt >= 13);
  return clue ? 'clue' : 'correct';
}

function numberOfDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return null;
  const count = Math.floor((Date.parse(day) - Date.parse(ARCHIVE_START)) / 86400000) + 1;
  return count >= 1 ? count : null;
}

export function shareResult(
  session,
  {day, streak, practice = false, number = (value) => String(value), averageAnidle = null} = {},
) {
  const dailyNumber = numberOfDay(day);
  const title =
    session.mode === 'daily'
      ? dailyNumber && !practice
        ? t('share.daily', {day: number(dailyNumber)})
        : 'AniLoop · ' + t(practice ? 'daily.practice' : 'daily')
      : session.mode === 'archive'
        ? t('share.archive', {day: day || number(session.number)})
        : session.mode === 'loop'
          ? 'AniLoop · ' + t('loop') + ' #' + number(session.number)
          : t('share.infinity', {round: number(session.number)});
  const categories =
    session.mode === 'loop' ? LOOP_CATEGORIES.filter(({id}) => id === session.category) : sessionCategories(session);
  const rows = categories.flatMap(({id, name}) => {
    const game = session.games[id];
    if (!game?.scores.length) return [];
    return [
      {
        name: localize(name),
        blocks: game.scores.map((value, i) => block(id, game, value, i)),
        guesses: id === 'anidle' ? game.guesses?.length || 0 : null,
      },
    ];
  });
  const points = number(
    session.mode === 'loop'
      ? session.games[session.category].scores.reduce((sum, score) => sum + score, 0)
      : totalScore(session),
  );
  const maximum = number(categories.reduce((sum, {max}) => sum + max, 0));
  const notes = [t('share.points', {count: points + '/' + maximum})];
  if (session.mode === 'daily' && !practice && Number.isSafeInteger(streak))
    notes.push(t('share.streak', {count: number(streak)}));
  const anidle = rows.find((row) => row.guesses !== null);
  const comparison =
    anidle && Number.isFinite(averageAnidle)
      ? [t('daily.stats.share', {guesses: number(anidle.guesses), average: number(averageAnidle)})]
      : [];
  const text = [
    title,
    ...rows.map(
      ({name, blocks, guesses}) =>
        name +
        ' ' +
        blocks.map((value) => GLYPHS[value]).join('') +
        (guesses === null ? '' : ' ' + t('share.guesses', {count: number(guesses)})),
    ),
    ...comparison,
    notes.join(' · '),
  ].join('\n');
  return {title, rows, points: notes[0], streak: notes[1], text, url: URL, copy: text + '\n' + URL};
}

function gradient(ctx, colors, x, end) {
  if (colors.length === 1) return colors[0];
  const value = ctx.createLinearGradient(x, 0, end, 0);
  colors.forEach((color, i) => value.addColorStop(i / (colors.length - 1), color));
  return value;
}

function drawAvatar(ctx, {username, frame}) {
  const colors = FRAME_COLOURS[frame] || FRAME_COLOURS.classic;
  const x = 840,
    y = 116;
  function ring(radius) {
    ctx.beginPath();
    if (frame === 'ink') ctx.roundRect(x - radius, y - radius, radius * 2, radius * 2, 14);
    else ctx.arc(x, y, radius, 0, 2 * Math.PI);
  }
  ctx.fillStyle = '#24212c';
  ring(44);
  ctx.fill();
  ctx.strokeStyle = gradient(ctx, colors, x - 48, x + 48);
  ctx.lineWidth = 5;
  ring(47);
  ctx.stroke();
  if (colors.length > 1) {
    ctx.lineWidth = 2;
    ring(55);
    ctx.stroke();
  }
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f3eef7';
  ctx.fillText(Array.from(username).slice(0, 2).join('').toUpperCase(), x, y + 9);
  ctx.fillStyle = colors[0];
  if (FRAME_GLYPHS[frame]) ctx.fillText(FRAME_GLYPHS[frame], x + 45, y - 36);
  if (frame === 'galaxy') ctx.fillText('✧', x - 47, y + 48);
  ctx.textAlign = 'left';
}

export async function renderShareImage(result, look = {}, username = 'AniLoop guest') {
  const canvas = document.createElement('canvas');
  canvas.width = 950;
  canvas.height = 710;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image export is unavailable in this browser.');
  const frame = FRAMES.some((item) => item.id === look.frame) ? look.frame : 'classic';
  ctx.fillStyle = '#121018';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1b1824';
  ctx.beginPath();
  ctx.roundRect(24, 24, 902, 662, 28);
  ctx.fill();
  drawAvatar(ctx, {username, frame});
  ctx.fillStyle = '#f5f0f8';
  ctx.font = 'bold 43px sans-serif';
  ctx.fillText(result.title, 64, 106, 685);
  ctx.fillStyle = gradient(ctx, NAME_COLOURS[look.nameStyle] || ['#e2d4eb'], 64, 360);
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText(username, 64, 146, 680);
  ctx.fillStyle = '#c9bad2';
  ctx.font = '19px sans-serif';
  ctx.fillText(titleText(look.title), 64, 177, 680);
  for (const [i, row] of result.rows.entries()) {
    const y = 238 + i * 58;
    ctx.fillStyle = '#f2edf4';
    ctx.font = 'bold 23px sans-serif';
    ctx.fillText(row.name, 66, y + 28);
    row.blocks.forEach((value, j) => {
      ctx.fillStyle = BLOCKS[value];
      ctx.beginPath();
      ctx.roundRect(294 + j * 50, y, 37, 37, 7);
      ctx.fill();
    });
    if (row.guesses !== null) {
      ctx.fillStyle = '#c9bad2';
      ctx.font = '19px sans-serif';
      ctx.fillText(t('share.guesses', {count: row.guesses}), 454, y + 25);
    }
  }
  ctx.fillStyle = '#f5f0f8';
  ctx.font = 'bold 35px sans-serif';
  ctx.fillText(result.points, 64, 595);
  ctx.font = '20px sans-serif';
  if (result.streak) ctx.fillText(result.streak, 600, 594, 265);
  ctx.fillStyle = '#c9bad2';
  ctx.fillText(result.url, 64, 644);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be saved.'))), 'image/png'),
  );
}
