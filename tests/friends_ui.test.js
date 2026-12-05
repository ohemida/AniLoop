import test from 'node:test';
import assert from 'node:assert/strict';
import {createFriends} from '../assets/friends-ui.js';

const player = (id, breakdown) => ({
  userId: id,
  username: id,
  isSelf: id === 'me',
  dailyScore: Object.values(breakdown).reduce((a, b) => a + b, 0),
  breakdown,
  bestInfinity: null,
  infinityRounds: 0,
  history: [],
});

test('Friends shows Zoom and the 130,000 maximum for six-category Dailies', async () => {
  const classic = {screenshot: 30000, character: 30000, opening: 15000, ending: 15000, anidle: 10000};
  const friends = createFriends({
    esc: String,
    fmt: (n) => Number(n).toLocaleString('en'),
    button: () => '',
    render() {},
    getView: () => 'friends',
    user: () => ({id: 'me'}),
    avatarUrl: () => '',
    api: async () => ({
      friendCount: 1,
      incoming: [],
      outgoing: [],
      players: [player('me', {...classic, zoom: 30000}), player('old', classic)],
    }),
  });
  await friends.load();
  const html = friends.view();
  const [zoomCard, classicCard] = html.split('friend-score-card').slice(1);
  assert.match(zoomCard, /\/ 130,000/);
  assert.match(zoomCard, /Zoom<\/span><strong>30,000/);
  assert.match(classicCard, /\/ 100,000/);
  assert.doesNotMatch(classicCard, /Zoom<\/span>/);
});
