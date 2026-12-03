"""Timed, ranked, two-player games using the server's existing quiz graders."""
from copy import deepcopy
import json
import math
import secrets
import time

from community import APIError
from rooms import CATEGORIES

QUESTION_TIME = 30_000
WAIT_TIME = 120_000
EMPTY_RATING = {'rating': 1000, 'played': 0, 'wins': 0, 'draws': 0}


def score(games):
    return sum(game['scores'][0] for game in games if game['scores'])


def change_rating(a, b, result):
    expected = 1 / (1 + 10 ** ((b['rating'] - a['rating']) / 400))
    delta = math.floor(32 * (result - expected) + 0.5)
    return [
        {'rating': entry['rating'] + (delta if i == 0 else -delta),
         'played': entry['played'] + 1,
         'wins': entry['wins'] + (result == (1 if i == 0 else 0)),
         'draws': entry['draws'] + (result == 0.5)}
        for i, entry in enumerate((a, b))
    ]


def blocking(match):
    return bool(match and match['phase'] in {'invite', 'playing'})


class Duels:
    def __init__(self, daily, clock=None):
        self.daily = daily
        self.community = daily.community
        self.now = clock or (lambda: int(time.time() * 1000))
        with self.community.db() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS duels(
                    id TEXT PRIMARY KEY, first INTEGER REFERENCES users(id) ON DELETE CASCADE,
                    second INTEGER REFERENCES users(id) ON DELETE CASCADE, state TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS duel_players(
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    duel_id TEXT REFERENCES duels(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS duel_ratings(
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    rating INTEGER NOT NULL, played INTEGER NOT NULL, wins INTEGER NOT NULL, draws INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS duel_queue(
                    slot INTEGER PRIMARY KEY CHECK(slot=1), user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                    username TEXT NOT NULL, until INTEGER NOT NULL
                );
            ''')

    @staticmethod
    def match(db, uid):
        row = db.execute('SELECT state FROM duels JOIN duel_players ON duel_id=id WHERE user_id=?', (uid,)).fetchone()
        return json.loads(row['state']) if row else None

    @staticmethod
    def persist(db, match):
        db.execute('UPDATE duels SET state=? WHERE id=?', (json.dumps(match), match['id']))

    def start(self, match, now):
        session = self.daily.rooms.fresh_session()
        questions = []
        for category in CATEGORIES:
            game = session['games'][category]
            index = 0 if category == 'anidle' else 1
            questions.append({**game, 'questions': [game['questions'][index]], 'levels': [game['levels'][index]],
                              'frames': [game['frames'][index]] if game['frames'] else [],
                              'characterRefs': [game['characterRefs'][index]] if game['characterRefs'] else []})
        match.update(phase='playing', step=0, deadline=now + QUESTION_TIME,
                     answers={str(p['id']): deepcopy(questions) for p in match['players']})

    def advance(self, db, match, now):
        if not match:
            return False
        if match['phase'] == 'invite' and match['deadline'] <= now:
            match['phase'] = 'cancelled'
            return True
        changed = False
        while match['phase'] == 'playing':
            index = match['step']
            ids = [p['id'] for p in match['players']]
            games = [match['answers'][str(uid)][index] for uid in ids]
            if now < match['deadline'] and not all(game['done'] for game in games):
                break
            for game in games:
                if not game['done']:
                    self.daily.rooms.answer(game, CATEGORIES[index], 0, {}, True)
            changed = True
            if index < len(CATEGORIES) - 1:
                match['step'] += 1
                match['deadline'] = min(now, match['deadline']) + QUESTION_TIME
                continue
            a, b = [score(match['answers'][str(uid)]) for uid in ids]
            result = 0.5 if a == b else int(a > b)
            before = [dict(db.execute('SELECT rating,played,wins,draws FROM duel_ratings WHERE user_id=?',
                                      (uid,)).fetchone() or EMPTY_RATING) for uid in ids]
            ratings = change_rating(*before, result)
            for uid, rating in zip(ids, ratings):
                db.execute('''INSERT INTO duel_ratings VALUES(?,?,?,?,?)
                           ON CONFLICT(user_id) DO UPDATE SET rating=excluded.rating, played=excluded.played,
                               wins=excluded.wins, draws=excluded.draws''',
                           (uid, rating['rating'], rating['played'], rating['wins'], rating['draws']))
            match.update(phase='complete', winner=None if result == 0.5 else ids[0 if result == 1 else 1],
                         ratings={str(uid): {'rating': new['rating'], 'delta': new['rating'] - old['rating']}
                                  for uid, old, new in zip(ids, before, ratings)})
        return changed

    def make(self, db, actor, target, quick, now):
        match = {'id': secrets.token_hex(16), 'players': [actor, target], 'phase': 'invite', 'deadline': now + WAIT_TIME}
        if quick:
            self.start(match, now)
        db.execute('INSERT INTO duels VALUES(?,?,?,?)', (match['id'], actor['id'], target['id'], json.dumps(match)))
        for player in match['players']:
            db.execute('INSERT INTO duel_players VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET duel_id=excluded.duel_id',
                       (player['id'], match['id']))
        return match

    def view(self, db, match, actor):
        if not match or match['phase'] == 'cancelled':
            return None
        index = match.get('step')
        active = match['phase'] == 'playing'
        players = [{**player, 'score': score(match.get('answers', {}).get(str(player['id']), []))}
                   for player in match['players']]
        self.community.add_public_looks(db, players)
        return {
            'id': match['id'], 'phase': match['phase'], 'deadline': match['deadline'],
            'invited': match['phase'] == 'invite' and match['players'][1]['id'] == actor,
            'winner': match.get('winner'), 'ratings': match.get('ratings'), 'step': index,
            'category': CATEGORIES[index] if active else None,
            'game': match['answers'][str(actor)][index] if active else None, 'players': players,
        }

    @staticmethod
    def friend(db, uid, username):
        if not isinstance(username, str) or not username.strip() or len(username.strip()) > 24:
            raise APIError('Enter a friend’s username.')
        target = db.execute('''SELECT u.id,u.username FROM users u JOIN friendships f
            ON f.user_low=min(u.id,?) AND f.user_high=max(u.id,?)
            WHERE u.username=? AND f.status='accepted' ''', (uid, uid, username.strip())).fetchone()
        if not target:
            raise APIError('You can invite your accepted friends.', 404)
        return dict(target)

    def play(self, user, data=None):
        uid = user['id']
        data = data or {}
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            now = self.now()
            match = self.match(db, uid)
            changed = self.advance(db, match, now)
            if changed:
                self.persist(db, match)
            waiting = db.execute('SELECT user_id AS id,username,until FROM duel_queue WHERE until>?', (now,)).fetchone()
            waiting = dict(waiting) if waiting else None
            action = data.get('action')
            if action in {'invite', 'quick'}:
                if blocking(match):
                    raise APIError('Finish or cancel your existing Duel first.', 409)
                target = self.friend(db, uid, data.get('username')) if action == 'invite' else waiting
                if target and target['id'] == uid:
                    target = None
                if target:
                    other_match = self.match(db, target['id'])
                    if self.advance(db, other_match, now):
                        self.persist(db, other_match)
                    if blocking(other_match):
                        if action == 'invite':
                            raise APIError('That friend already has a pending or active Duel.', 409)
                        target = None
                if target:
                    match = self.make(db, {'id': uid, 'username': user['username']},
                                      {'id': target['id'], 'username': target['username']}, action == 'quick', now)
                    if waiting and waiting['id'] in {uid, target['id']}:
                        db.execute('DELETE FROM duel_queue WHERE slot=1')
                        waiting = None
                else:
                    waiting = {'id': uid, 'username': user['username'], 'until': now + WAIT_TIME}
                    db.execute('INSERT OR REPLACE INTO duel_queue VALUES(1,?,?,?)', (uid, waiting['username'], waiting['until']))
                    db.execute('DELETE FROM duel_players WHERE user_id=?', (uid,))
                    match = None
            elif action == 'leave-queue':
                if waiting and waiting['id'] == uid:
                    db.execute('DELETE FROM duel_queue WHERE slot=1')
                    waiting = None
            elif action:
                if not match or match['id'] != data.get('id'):
                    raise APIError('This Duel has changed. Open the latest match.', 409)
                if action in {'accept', 'cancel'}:
                    if match['phase'] != 'invite':
                        raise APIError('This invitation has expired.', 409)
                    if action == 'accept':
                        if match['players'][1]['id'] != uid:
                            raise APIError('Only your invited friend can accept.', 403)
                        self.start(match, now)
                    else:
                        match['phase'] = 'cancelled'
                    self.persist(db, match)
                elif action == 'close':
                    if match['phase'] != 'complete':
                        raise APIError('Finish your Duel first.', 409)
                    db.execute('DELETE FROM duel_players WHERE user_id=?', (uid,))
                    match = None
                elif match['phase'] == 'playing' and match['step'] == data.get('step'):
                    category = CATEGORIES[match['step']]
                    game = match['answers'][str(uid)][match['step']]
                    if type(data.get('attempt')) is not int or data['attempt'] != game['attempt']:
                        raise APIError('The question changed. Try again.', 409)
                    self.daily.apply({'games': {category: game}}, {**data, 'category': category, 'index': 0})
                    self.advance(db, match, now)
                    self.persist(db, match)
                elif not changed:
                    raise APIError('The question timer has ended.', 409)
            return {'match': self.view(db, match, uid), 'queued': bool(waiting and waiting['id'] == uid), 'now': now}

    def leaderboard(self):
        with self.community.db() as db:
            rows = db.execute('''SELECT u.id AS userId,u.username,d.rating AS score,d.played AS rounds,d.wins
                FROM duel_ratings d JOIN users u ON u.id=d.user_id
                ORDER BY d.rating DESC,d.wins DESC,u.username COLLATE NOCASE LIMIT 100''')
            entries = [dict(row, rank=i + 1) for i, row in enumerate(rows)]
            self.community.add_public_looks(db, entries, 'userId')
        return {'scope': 'global', 'entries': entries}

