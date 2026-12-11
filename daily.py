"""SQLite Daily attempts and streaks. All scored answers use server-owned state."""
import json
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from community import APIError
from achievements import answer_achievement
from rooms import CATEGORIES


def streak(days, today, adjustment=None, covered=()):
    completed = {day for day in days if day <= today}
    completed_today = today in completed
    anchor = datetime.fromisoformat(adjustment['anchor']).date() if adjustment else None
    if anchor and anchor > today:
        anchor = adjustment = None
    previous = anchor
    current, best = (adjustment['current'], adjustment['best']) if adjustment else (0, 0)
    for day in sorted(completed | {day for day in covered if day <= today}):
        if anchor and day <= anchor:
            continue
        if day not in completed:
            if current and previous and (day - previous).days == 1:
                previous = day
            continue
        current = current + 1 if previous and (day - previous).days == 1 else 1
        best = max(best, current)
        previous = day
    if not previous or (today - previous).days > 1:
        current = 0
    return {'day': today.isoformat(), 'current': current, 'best': best,
            'atRisk': bool(current and not completed_today), 'completedToday': completed_today}

FREEZE = json.loads((Path(__file__).resolve().parent / 'assets/streak-freeze.json').read_text(encoding='utf-8'))
LEGACY_PURCHASE = '2026-12-04'


def freeze_expiry(bought):
    return (date.fromisoformat(bought) + timedelta(days=FREEZE['expiresAfterDays'])).isoformat()


def freeze_purchases(owned, bought):
    return sorted(list(bought) + [LEGACY_PURCHASE] * max(0, owned - len(bought)))[:owned]


def active_freezes(owned, bought, today):
    """Purchase days of the freezes still usable on `today` (each lasts expiresAfterDays)."""
    return [value for value in freeze_purchases(owned, bought) if freeze_expiry(value) > today.isoformat()]


def freeze_gap(days, today, adjustment, owned, covered, bought=()):
    """Missed days to cover and the purchase days left. A freeze covers only the days from its purchase day
    until it expires, mirroring cloud/streaks.js."""
    every = freeze_purchases(owned, bought)
    none = ([], active_freezes(owned, bought, today))
    if not owned:
        return none
    start = max((day for day in days if day < today), default=None)
    if adjustment:
        anchor = datetime.fromisoformat(adjustment['anchor']).date()
        if anchor >= today:
            return none
        if anchor < today and (start is None or anchor > start):
            start = anchor
    if start is None or not streak(days, start, adjustment, covered)['current']:
        return none
    missed = (today - start).days - 1
    if not 1 <= missed <= FREEZE['cap']:
        return none
    needed = [start + timedelta(days=offset) for offset in range(1, missed + 1)
              if start + timedelta(days=offset) not in covered]
    left = list(every)
    for day in needed:
        iso = day.isoformat()
        index = next((i for i, value in enumerate(left) if value <= iso < freeze_expiry(value)), None)
        if index is None:
            return none
        left.pop(index)
    return needed, [value for value in left if freeze_expiry(value) > today.isoformat()]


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
            if not any(row['name'] == 'original' for row in db.execute('PRAGMA table_info(daily_sets)')):
                db.execute('ALTER TABLE daily_sets ADD COLUMN original INTEGER NOT NULL DEFAULT 1')

    @staticmethod
    def today():
        return datetime.now(timezone.utc).date()

    def status(self, user):
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            return {'daily': self.display_streak(db, user['id'], self.today())}

    @staticmethod
    def completed_dates(db, uid, today):
        rows = db.execute("SELECT seed FROM scores WHERE user_id=? AND mode='daily' AND seed<=?",
                          (uid, today.isoformat()))
        return [datetime.fromisoformat(row['seed']).date() for row in rows]

    @staticmethod
    def completed_streak(db, uid, today, adjustment=None):
        return streak(Daily.completed_dates(db, uid, today), today, adjustment)

    @staticmethod
    def display_streak(db, uid, today):
        adjustment = db.execute("SELECT current,best,anchor FROM streak_adjustments WHERE user_id=? AND mode='daily'",
                                (uid,)).fetchone()
        days = Daily.completed_dates(db, uid, today)
        freeze = db.execute('SELECT owned,covered,last_used,last_streak,bought FROM daily_freezes WHERE user_id=?',
                            (uid,)).fetchone()
        if not freeze:
            return streak(days, today, adjustment)
        covered = [datetime.fromisoformat(value).date() for value in json.loads(freeze['covered'])]
        used, bought = freeze_gap(days, today, adjustment, freeze['owned'], covered, json.loads(freeze['bought']))
        owned = len(bought)
        result = streak(days, today, adjustment, covered + used)
        last_use = {'id': freeze['last_used'], 'streak': freeze['last_streak']} if freeze['last_used'] else None
        if used:
            last_use = {'id': used[-1].isoformat(), 'streak': result['current']}
        if used or owned != freeze['owned']:
            db.execute('UPDATE daily_freezes SET owned=?,covered=?,last_used=?,last_streak=?,bought=? WHERE user_id=?',
                       (owned, json.dumps([day.isoformat() for day in covered + used]),
                        last_use['id'] if last_use else None, last_use['streak'] if last_use else None,
                        json.dumps(bought), uid))
        return {**result, 'freeze': {'owned': owned, 'lastUse': last_use,
                                     'expires': [freeze_expiry(value) for value in bought]}}

    def daily_set(self, db, day, original):
        row = db.execute('SELECT session,original FROM daily_sets WHERE day=?', (day,)).fetchone()
        if row:
            return json.loads(row['session']), bool(row['original'])
        session = self.rooms.fresh_session(number=day)
        session.update(mode='daily', seed=day)
        db.execute('INSERT INTO daily_sets(day,session,original) VALUES(?,?,?)', (day, json.dumps(session), original))
        return session, original

    def quiz(self, user):
        day = self.today().isoformat()
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT day,session FROM daily_attempts WHERE user_id=?', (user['id'],)).fetchone()
            if row and row['day'] == day:
                return self.view(json.loads(row['session']))
            session, _ = self.daily_set(db, day, True)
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
            db.execute('BEGIN IMMEDIATE')
            session, original = self.daily_set(db, day, False)
            return {'day': day, 'original': original, 'session': session}

    def archive_result(self, user, data):
        expected = self.archive(data.get('day'))['session']
        round_data = data.get('round')
        if not isinstance(round_data, dict) or not isinstance(round_data.get('games'), dict):
            raise APIError('Complete the Archive quiz first.')
        for category in CATEGORIES:
            game = round_data['games'].get(category)
            if not isinstance(game, dict) or any(
                game.get(field) != expected['games'][category][field] for field in ('questions', 'characterRefs')
            ):
                raise APIError('This result does not match that Archive quiz.')
        self.community.recalculate({**round_data, 'mode': 'infinity'})
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            unlocked = self.community.achievements.grant(db, user['id'], archive_day=expected['seed'])
            return {'unlocked': unlocked}

    def action(self, user, data):
        today = self.today()
        day = today.isoformat()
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
            metrics = answer_achievement(session, data)
            highest = {}
            if result['finished']:
                breakdown = {category: sum(game['scores']) for category, game in session['games'].items()}
                db.execute("INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(?,'daily',?,?,?,?) ON CONFLICT(user_id,mode,seed) DO NOTHING",
                           (uid, day, result['score'], json.dumps(breakdown), int(time.time())))
                highest['daily'] = self.display_streak(db, uid, today)['best']
                if result['score'] == 100000:
                    metrics['perfect'] = 1
            result['unlocked'] = self.community.achievements.grant(db, uid, add=metrics, highest=highest)
            if result['finished']:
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
        # Infinity also uses this action handler. Daily continues to use its original categories.
        infinity_zoom = category == 'zoom' and session['mode'] == 'infinity' and 'zoom' in session['games']
        if category not in CATEGORIES and not infinity_zoom:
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
            allowed = {'screenshot': (1, 2, 3), 'zoom': (1, 2, 3), 'opening': (1,), 'ending': (1,), 'character': (1,)}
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

