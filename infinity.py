"""Server-scored Infinity play and answer streaks for SQLite accounts."""
import json

from community import APIError
from achievements import answer_achievement


def update_streak(current, category, action, game):
    if action not in {'answer', 'skip', 'giveup'}:
        return current
    if action != 'answer' or len(game['answers']) <= game['index']:
        return 0
    answer = game['answers'][-1]
    if category == 'character':
        correct = all(entry.get('character') for entry in answer['entries'])
    else:
        correct = answer.get('correct', False)
    return current + 1 if correct else 0


class Infinity:
    def __init__(self, daily):
        self.daily = daily
        self.community = daily.community
        with self.community.db() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS infinity_runs(
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                revision INTEGER NOT NULL, current INTEGER NOT NULL, best INTEGER NOT NULL, session TEXT NOT NULL
            )''')

    def status(self, user):
        with self.community.db() as db:
            return self.display_streak(db, user['id'])

    @staticmethod
    def streak_adjustment(db, uid):
        row = db.execute("SELECT current,best FROM streak_adjustments WHERE user_id=? AND mode='infinity'", (uid,)).fetchone()
        return dict(row) if row else None

    @staticmethod
    def display_streak(db, uid):
        adjustment = Infinity.streak_adjustment(db, uid)
        if adjustment is not None:
            return adjustment
        row = db.execute('SELECT current,best FROM infinity_runs WHERE user_id=?', (uid,)).fetchone()
        return dict(row) if row else {'current': 0, 'best': 0}

    def play(self, user, data=None):
        uid = user['id']
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT revision,current,best,session FROM infinity_runs WHERE user_id=?', (uid,)).fetchone()
            revision, current, best = (row['revision'], row['current'], row['best']) if row else (0, 0, 0)
            adjustment = self.streak_adjustment(db, uid)
            session = json.loads(row['session']) if row else self.daily.rooms.fresh_session(include_zoom=True)
            if session['packKey'] != self.community.pack_key:
                session = self.daily.rooms.fresh_session(number=session['number'], include_zoom=True)
                revision += 1
                current = 0
                if adjustment is not None:
                    adjustment['current'] = 0
            elif row and data is None:
                return self.view(session, revision, adjustment or {'current': current, 'best': best})
            unlocked = []
            if data is not None:
                if not row or data.get('seed') != session['seed'] or data.get('revision') != revision:
                    raise APIError('Infinity changed in another tab. Reload and try again.', 409)
                action = data.get('action')
                if action in {'restart', 'next-round'}:
                    complete = all(game['done'] for game in session['games'].values())
                    if complete != (action == 'next-round'):
                        raise APIError('Infinity changed in another tab. Reload and try again.', 409)
                    session = self.daily.rooms.fresh_session(session['number'] + int(complete), session, include_zoom=True)
                    if not complete:
                        current = 0
                        if adjustment is not None:
                            adjustment['current'] = 0
                else:
                    self.daily.apply(session, data)
                    category = data['category']
                    game = session['games'][category]
                    current = update_streak(current, category, action, game)
                    best = max(best, current)
                    if adjustment is not None:
                        adjusted_current = update_streak(adjustment['current'], category, action, game)
                        adjustment.update(current=adjusted_current, best=max(adjustment['best'], adjusted_current))
                    metrics = answer_achievement(session, data)
                    games = session['games']
                    max_score = 130000 if 'zoom' in games else 100000
                    if all(game['done'] for game in games.values()) and sum(sum(game['scores']) for game in games.values()) == max_score:
                        metrics['perfect'] = 1
                    unlocked = self.community.achievements.grant(
                        db, uid, add=metrics, highest={'infinity': best} if current >= 10 else {},
                    )
                revision += 1
            db.execute('''INSERT INTO infinity_runs VALUES(?,?,?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,current=excluded.current,
                    best=excluded.best,session=excluded.session''', (uid, revision, current, best, json.dumps(session)))
            if adjustment is not None:
                db.execute("UPDATE streak_adjustments SET current=?,best=? WHERE user_id=? AND mode='infinity'",
                           (adjustment['current'], adjustment['best'], uid))
            return {**self.view(session, revision, adjustment or {'current': current, 'best': best}), 'unlocked': unlocked}

    @staticmethod
    def view(session, revision, streak):
        return {'session': session, 'revision': revision, 'streak': streak}

