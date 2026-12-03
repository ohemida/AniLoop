"""Evaluate and grant account achievements inside the SQLite game transaction."""
from datetime import datetime, timezone
import json
from pathlib import Path


def answer_achievement(session, data):
    if data.get('action') != 'answer':
        return {}
    category, index = data['category'], data['index']
    game = session['games'][category]
    if len(game['answers']) <= index:
        return {}
    answer = game['answers'][index]
    if category == 'anidle' and answer.get('correct') and answer['attempt'] == 1:
        return {'firstGuess': 1}
    if category == 'screenshot' and game['levels'][index] == 'Hard' and answer.get('correct') and not answer['hints']:
        return {'hardScreenshots': 1}
    if category == 'character' and all(entry.get('character') for entry in answer['entries']):
        return {'characterSet': 1}
    return {}


def party_winner(players):
    if len(players) < 2:
        return None
    highest = max(player['score'] for player in players)
    winners = [player['id'] for player in players if player['score'] == highest]
    return winners[0] if len(winners) == 1 else None


class Achievements:
    def __init__(self):
        source = Path(__file__).with_name('assets') / 'achievement-catalogue.json'
        self.catalogue = json.loads(source.read_text(encoding='utf-8'))

    @staticmethod
    def load(db, uid):
        row = db.execute('SELECT state FROM achievements WHERE user_id=?', (uid,)).fetchone()
        return json.loads(row['state']) if row else {'unlocked': {}, 'counts': {}, 'archiveDays': []}

    def grant(self, db, uid, add=None, highest=None, archive_day=None):
        if not (add or highest or archive_day):
            return []
        state = self.load(db, uid)
        highest = highest or {}
        if archive_day:
            if archive_day in state['archiveDays']:
                return []
            state['archiveDays'].append(archive_day)
            highest = {**highest, 'archive': len(state['archiveDays'])}
        for metric, amount in (add or {}).items():
            state['counts'][metric] = state['counts'].get(metric, 0) + amount
        for metric, value in highest.items():
            state['counts'][metric] = max(state['counts'].get(metric, 0), value)

        granted = []
        shards = 0
        for item in self.catalogue:
            if item['id'] in state['unlocked'] or state['counts'].get(item['metric'], 0) < item['target']:
                continue
            state['unlocked'][item['id']] = datetime.now(timezone.utc).isoformat()
            granted.append(item['id'])
            shards += item['shards']
        db.execute('INSERT INTO achievements VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state',
                   (uid, json.dumps(state)))
        if shards:
            db.execute('INSERT INTO wallets(user_id,shards) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET shards=shards+excluded.shards',
                       (uid, shards))
        return granted

