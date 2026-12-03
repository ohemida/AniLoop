"""SQLite Daily attempts and streaks. All scored answers use server-owned state."""
import json
import time
from datetime import datetime, timedelta, timezone

from community import APIError
from rooms import CATEGORIES


def streak(days, today):
    previous = None
    current = best = 0
    for day in sorted(set(days)):
        if day > today:
            break
        current = current + 1 if previous and (day - previous).days == 1 else 1
        best = max(best, current)
        previous = day
    if not previous or (today - previous).days > 1:
        current = 0
    return {'day': today.isoformat(), 'current': current, 'best': best,
            'atRisk': bool(current and previous != today), 'completedToday': previous == today}


class Daily:
    def __init__(self, community, rooms, rewards):
        self.community = community
        self.rooms = rooms
        self.rewards = rewards
        with community.db() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS daily_sets(day TEXT PRIMARY KEY, session TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS daily_attempts(
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    day TEXT NOT NULL,
                    session TEXT NOT NULL
                );
            ''')

    @staticmethod
    def today():
        return datetime.now(timezone.utc).date()

    def status(self, user):
        today = self.today()
        with self.community.db() as db:
            rows = db.execute("SELECT seed FROM scores WHERE user_id=? AND mode='daily' AND seed<=?",
                              (user['id'], today.isoformat()))
            days = [datetime.fromisoformat(row['seed']).date() for row in rows]
        return {'daily': streak(days, today)}

    def quiz(self, user):
        day = self.today().isoformat()
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT day,session FROM daily_attempts WHERE user_id=?', (user['id'],)).fetchone()
            if row and row['day'] == day:
                return self.view(json.loads(row['session']))
            template = db.execute('SELECT session FROM daily_sets WHERE day=?', (day,)).fetchone()
            if template:
                session = json.loads(template['session'])
            else:
                session = self.rooms.fresh_session(number=day)
                session.update(mode='daily', seed=day)
                db.execute('INSERT INTO daily_sets VALUES(?,?)', (day, json.dumps(session)))
            db.execute('INSERT INTO daily_attempts VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET day=excluded.day,session=excluded.session',
                       (user['id'], day, json.dumps(session)))
            return self.view(session)

    def archive(self, day):
        try:
            date = datetime.strptime(day, '%Y-%m-%d').date()
        except (ValueError, TypeError):
            raise APIError('Choose a valid daily date.')
        if date.isoformat() != day or not '2026-12-01' <= day < self.today().isoformat():
            raise APIError('Choose a day between the first daily and yesterday.')
        with self.community.db() as db:
            row = db.execute('SELECT session FROM daily_sets WHERE day=?', (day,)).fetchone()
        return {'day': day, 'original': bool(row), 'session': json.loads(row['session']) if row else None}

    def action(self, user, data):
        day = self.today().isoformat()
        uid = user['id']
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT day,session FROM daily_attempts WHERE user_id=?', (uid,)).fetchone()
            if not row or row['day'] != day or data.get('day') != day:
                raise APIError('A new daily quiz has started. Reload to play it.', 409)
            session = json.loads(row['session'])
            self.apply(session, data)
            db.execute('UPDATE daily_attempts SET session=? WHERE user_id=?', (json.dumps(session), uid))
            result = self.view(session)
            if result['finished']:
                breakdown = {category: sum(game['scores']) for category, game in session['games'].items()}
                db.execute("INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(?,'daily',?,?,?,?) ON CONFLICT(user_id,mode,seed) DO NOTHING",
                           (uid, day, result['score'], json.dumps(breakdown), int(time.time())))
                result.update(self.rewards.record_daily(db, user, day, day, result['score']))
            return result

    @staticmethod
    def view(session):
        return {
            'day': session['seed'],
            'session': session,
            'finished': all(game['done'] for game in session['games'].values()),
            'score': sum(sum(game['scores']) for game in session['games'].values()),
            'resetAt': (datetime.fromisoformat(session['seed']).replace(tzinfo=timezone.utc) + timedelta(days=1)).isoformat(),
        }

    def apply(self, session, data):
        category, index, action = data.get('category'), data.get('index'), data.get('action')
        if category not in CATEGORIES:
            raise APIError('Choose a quiz category.')
        game = session['games'][category]
        if type(index) is not int or index != game['index']:
            raise APIError('The daily quiz changed in another tab. Reload and try again.', 409)
        answered = len(game['scores']) > index
        if action == 'continue':
            if game['done'] or not answered:
                raise APIError('Finish this question first.', 409)
            game.update(index=index + 1, hints=[])
            return
        if game['done'] or answered:
            raise APIError('This question is already finished.', 409)
        if action == 'hint':
            number = data.get('number')
            allowed = {'screenshot': (1, 2, 3), 'opening': (1,), 'ending': (1,)}
            if type(number) is not int or number not in allowed.get(category, ()):
                raise APIError('Invalid clue.')
            if number in game['hints']:
                return
            if number > 1 and number - 1 not in game['hints']:
                raise APIError('Unlock clues in order.')
            game['hints'].append(number)
        elif action == 'skip':
            if category != 'anidle' or not 3 < game['attempt'] < 22:
                raise APIError('No clue can be skipped to right now.')
            game['attempt'] = next(attempt for attempt in (13, 18, 22) if attempt > game['attempt'])
        elif action in {'answer', 'giveup'}:
            self.rooms.answer(game, category, index, data, action == 'giveup')
        else:
            raise APIError('Unknown daily action.')

