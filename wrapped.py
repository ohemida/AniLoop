"""Raw yearly results for AniLoop Wrapped (released every 1 December; the browser builds the recap)."""
from datetime import datetime, timedelta, timezone
import json

from community import APIError

FIRST_WRAPPED_YEAR = 2027


def wrapped_period(year):
    return f'{year - 1}-12-01', f'{year}-11-30'


def released_year(now):
    year = now.year if now.month == 12 else now.year - 1
    return year if year >= FIRST_WRAPPED_YEAR else None


def running_year(now):
    return now.year + 1 if now.month == 12 else now.year


class Wrapped:
    def __init__(self, community, duels, clock=None):
        self.community = community
        self.duels = duels
        self.now = clock or (lambda: datetime.now(timezone.utc))

    def get(self, user, requested=None):
        now = self.now()
        try:
            year = int(requested) if requested else released_year(now)
        except ValueError:
            year = None
        preview = year == running_year(now)
        if year is None or not (year == released_year(now) or (preview and self.community.is_admin(user))):
            raise APIError('This Wrapped is not available yet.', 404)
        start, end = wrapped_period(year)
        # scores.created is stored in seconds.
        to_s = lambda day: int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp())
        upper = to_s(end) + int(timedelta(days=1).total_seconds())
        with self.community.db() as db:
            rows = db.execute('SELECT mode,seed,score,breakdown,created FROM scores WHERE user_id=? AND created>=? AND created<?',
                              (user['id'], to_s(start), upper)).fetchall()
            duel = {time: self.duels.rating(db, user['id'], time) for time in ('quick', 'bullet', 'long')}
        def day(row):
            seed = str(row['seed']).split(':')[0]
            if row['mode'] == 'daily' and len(seed) == 10 and seed[4] == '-':
                return seed
            return datetime.fromtimestamp(row['created'], timezone.utc).strftime('%Y-%m-%d')
        return {
            'year': year, 'preview': preview,
            'rows': [{'mode': r['mode'], 'score': r['score'], 'breakdown': json.loads(r['breakdown'] or '{}'), 'day': day(r)}
                     for r in rows],
            'duel': {time: rating if rating['played'] else None for time, rating in duel.items()},
        }
