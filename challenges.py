"""Themed quiz packs and timed, clue-free Hardcore runs."""
import json
from pathlib import Path
import secrets
import time

from community import APIError
from rooms import CATEGORIES

HARDCORE_TIME = 15_000
HARDCORE_BADGE_SCORE = 30000
CATALOGUE = json.loads((Path(__file__).with_name('assets') / 'themed-packs.json').read_text(encoding='utf-8'))
MODES = {item['id']:item for item in CATALOGUE}
MODES['hardcore'] = {'id': 'hardcore', 'name': 'Hardcore', 'ranked': True}


def themed_entries(entries, filters):
    def includes(key, values):
        selected = filters.get(key)
        return not selected or any(value.lower() in {str(entry or '').lower() for entry in values} for value in selected)
    return [entry for entry in entries if (
        ('yearMin' not in filters or entry.get('year') is not None and entry['year'] >= filters['yearMin']) and
        ('yearMax' not in filters or entry.get('year') is not None and entry['year'] <= filters['yearMax']) and
        includes('genres', entry.get('genres', [])) and includes('tags', entry.get('tags', [])) and
        includes('studios', [entry.get('studio')]) and includes('sources', [entry.get('source')]) and
        includes('seasons', [entry.get('season')])
    )]


def score_total(run):
    return sum(game['scores'][0] for game in run['questions'] if game['scores'])


def completed(run):
    return run['step'] == len(CATEGORIES)


def all_answered(run):
    """Every question answered: past the last step or reviewing the last answer."""
    return completed(run) or (bool(run.get('review')) and run['step'] == len(CATEGORIES) - 1)


class Challenges:
    def __init__(self, daily, clock=None):
        self.daily = daily
        self.community = daily.community
        self.now = clock or (lambda: int(time.time() * 1000))
        with self.community.db() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS challenges(
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,state TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS challenge_scores(
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, mode TEXT NOT NULL,
                score INTEGER NOT NULL, rounds INTEGER NOT NULL,
                PRIMARY KEY(user_id,mode)
            );''')

    def start(self, mode, now):
        definition = MODES.get(mode) if isinstance(mode, str) else None
        if not definition:
            raise APIError('Choose a challenge.')
        entries = themed_entries(self.community.catalog.values(), definition.get('filters', {}))
        session = self.daily.rooms.fresh_session(items=entries)
        questions = []
        for category in CATEGORIES:
            game = session['games'][category]
            index = 0 if category == 'anidle' else 2 if mode == 'hardcore' else 1
            questions.append({**game, 'questions': [game['questions'][index]], 'levels': [game['levels'][index]],
                              'frames': [game['frames'][index]] if game['frames'] else [],
                              'characterRefs': [game['characterRefs'][index]] if game['characterRefs'] else []})
        return {'seed': secrets.token_hex(16), 'mode': mode, 'questions': questions,
                'step': 0, 'deadline': now + HARDCORE_TIME if mode == 'hardcore' else None}

    @staticmethod
    def advance(run, anchor):
        run['step'] += 1
        if run['mode'] == 'hardcore':
            run['deadline'] = anchor + HARDCORE_TIME

    @staticmethod
    def review(run):
        """Show the finished question until the player continues; the Hardcore clock is paused."""
        run['review'] = True
        run['deadline'] = None

    def expire(self, run, now):
        if completed(run) or run.get('review') or run['deadline'] is None or now < run['deadline']:
            return False
        self.daily.rooms.answer(run['questions'][run['step']], CATEGORIES[run['step']], 0, {}, True)
        self.review(run)
        return True

    @staticmethod
    def view(run, now):
        if not run:
            return {'run': None, 'now': now}
        finished = completed(run)
        score = score_total(run)
        return {'run': {
            'seed': run['seed'], 'mode': run['mode'], 'step': run['step'],
            'deadline': None if finished else run['deadline'],
            'finished': finished, 'score': score,
            'badge': all_answered(run) and run['mode'] == 'hardcore' and score >= HARDCORE_BADGE_SCORE,
            'review': not finished and bool(run.get('review')),
            'last': not finished and run['step'] == len(CATEGORIES) - 1,
            'category': None if finished else CATEGORIES[run['step']],
            'game': None if finished else run['questions'][run['step']],
            # End-of-run overview: every question with its answer, only once the run is over.
            'overview': [{'category': category, 'game': game} for category, game in zip(CATEGORIES, run['questions'])]
            if finished else None,
        }, 'now': now}

    def play(self, user, data=None):
        data = data or {}
        uid = user['id']
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            now = self.now()
            row = db.execute('SELECT state FROM challenges WHERE user_id=?', (uid,)).fetchone()
            run = json.loads(row['state']) if row else None
            action = data.get('action')
            changed = False
            if action == 'start':
                run = self.start(data.get('mode'), now)
                changed = True
            elif action == 'close':
                db.execute('DELETE FROM challenges WHERE user_id=?', (uid,))
                return self.view(None, now)
            elif run:
                changed = self.expire(run, now)
                same = run['seed'] == data.get('seed') and run['step'] == data.get('step')
                if action == 'next' and same and run.get('review'):
                    run['review'] = False
                    self.advance(run, now)
                    changed = True
                elif action and action != 'next' and same and not completed(run) and not run.get('review'):
                    if run['mode'] == 'hardcore' and action in {'hint', 'skip'}:
                        raise APIError('Hardcore has no clues.')
                    category = CATEGORIES[run['step']]
                    game = run['questions'][run['step']]
                    if game['attempt'] != data.get('attempt'):
                        raise APIError('The question changed. Try again.', 409)
                    self.daily.apply({'games': {category: game}}, {**data, 'category': category, 'index': 0})
                    if game['done']:
                        self.review(run)
                    changed = True
            if changed:
                if all_answered(run) and not run.get('published') and MODES[run['mode']]['ranked']:
                    db.execute('''INSERT INTO challenge_scores VALUES(?,?,?,1)
                        ON CONFLICT(user_id,mode) DO UPDATE SET score=max(score,excluded.score),rounds=rounds+1''',
                        (uid, run['mode'], score_total(run)))
                    run['published'] = True
                db.execute('INSERT INTO challenges VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state',
                           (uid, json.dumps(run)))
            return self.view(run, now)

    def leaderboard(self, mode):
        with self.community.db() as db:
            rows = db.execute('''SELECT u.id AS userId,u.username,c.score,c.rounds
                FROM challenge_scores c JOIN users u ON u.id=c.user_id WHERE c.mode=?
                ORDER BY c.score DESC,c.rounds DESC,u.username COLLATE NOCASE LIMIT 100''', (mode,))
            entries = [dict(row, rank=i + 1) for i, row in enumerate(rows)]
            self.community.add_public_looks(db, entries, 'userId')
        return {'scope': 'global', 'entries': entries}
