"""Once-per-day completion rewards, streak history and cosmetic-only purchases."""
import time
import json
from datetime import datetime,timedelta,timezone,date
from community import APIError
from cosmetics import COSMETICS, DEFAULT_SLOTS

def freeze_offer(root):
    return json.loads((root / 'assets/streak-freeze.json').read_text(encoding='utf-8'))

class Rewards:
    def __init__(self,community):
        self.community=community
        self.freeze_offer = freeze_offer(community.root)
        with community.db() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS daily_claims(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,day TEXT NOT NULL,seed TEXT NOT NULL,amount INTEGER NOT NULL,score INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(user_id,day),UNIQUE(user_id,seed));
            CREATE TABLE IF NOT EXISTS cosmetics(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,item TEXT NOT NULL,PRIMARY KEY(user_id,item));
            CREATE TABLE IF NOT EXISTS daily_freezes(
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                owned INTEGER NOT NULL CHECK(owned BETWEEN 0 AND 2),
                covered TEXT NOT NULL DEFAULT '[]', last_used TEXT, last_streak INTEGER,
                bought TEXT NOT NULL DEFAULT '[]'
            );''')
            if 'bought' not in {row[1] for row in db.execute('PRAGMA table_info(daily_freezes)')}:
                db.execute("ALTER TABLE daily_freezes ADD COLUMN bought TEXT NOT NULL DEFAULT '[]'")
    def today(self):return datetime.now(timezone.utc).date()
    def summary(self,db,user):
        today=self.today();rows=[dict(r) for r in db.execute('SELECT day,amount,score FROM daily_claims WHERE user_id=? ORDER BY day',(user['id'],))]
        best=0;chain=0;previous=None
        for row in rows:
            day=date.fromisoformat(row['day']);chain=chain+1 if previous and day==previous+timedelta(days=1) else 1;best=max(best,chain);previous=day
        current=chain if previous and previous>=today-timedelta(days=1) else 0
        wallet=db.execute('SELECT shards,equipped FROM wallets WHERE user_id=?',(user['id'],)).fetchone()
        owned=[r['item'] for r in db.execute('SELECT item FROM cosmetics WHERE user_id=?',(user['id'],))]
        slots = {**DEFAULT_SLOTS, **dict(db.execute('SELECT slot,item FROM equipped_cosmetics WHERE user_id=?',(user['id'],)))}
        return {'slots':slots,'today':today.isoformat(),'resetAt':datetime.combine(today+timedelta(days=1),datetime.min.time(),tzinfo=timezone.utc).isoformat(),'streak':current,'bestStreak':best,'claimedToday':bool(rows and rows[-1]['day']==today.isoformat()),'balance':wallet['shards'] if wallet else 0,'equipped':wallet['equipped'] if wallet else 'classic','owned':owned,'history':rows[-35:],'cosmetics':list(COSMETICS.values()),'milestones':[{'days':n,'name':name,'unlocked':best>=n} for n,name in [(3,'First spark'),(7,'Weekly regular'),(14,'Unbroken loop'),(30,'Daily devotee')]]}
    def get(self,user):
        with self.community.db() as db:return self.summary(db,user)
    def claim(self,user,run):
        mode,seed,score,_=self.community.recalculate(run)
        if mode!='daily':raise APIError('Complete the daily quiz to earn a daily reward.')
        today=self.today().isoformat()
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            result = self.record_daily(db, user, today, seed, score)
            if not result['earned']:
                raise APIError('This daily reward has already been claimed.', 409)
            return result

    def record_daily(self, db, user, day, seed, score):
        uid = user['id']
        summary = self.summary(db, user)
        earned = 100 + (50 if (summary['streak'] + 1) % 7 == 0 else 0)
        if not db.execute('INSERT INTO daily_claims VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
                          (uid, day, seed, earned, score, int(time.time()))).rowcount:
            return {'earned': 0, 'rewards': summary}
        db.execute('INSERT INTO wallets(user_id,shards) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET shards=shards+excluded.shards',
                   (uid, earned))
        return {'earned': earned, 'rewards': self.summary(db, user)}
    def cosmetic(self,user,item,equip=False):
        if not isinstance(item, str):
            raise APIError('Unknown cosmetic.')
        if item == self.freeze_offer['id']:
            return self.buy_freeze(user, equip)
        definition = COSMETICS.get(item)
        slot = item[:-5] if item.endswith('-none') else None
        clear = equip and slot in DEFAULT_SLOTS
        if not (definition or clear or item == 'classic'):
            raise APIError('Unknown cosmetic.')
        uid = user['id']
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('INSERT OR IGNORE INTO wallets(user_id) VALUES(?)', (uid,))
            owned = item in {'classic', 'title-rookie'} or bool(
                db.execute('SELECT 1 FROM cosmetics WHERE user_id=? AND item=?', (uid, item)).fetchone()
            )
            if equip and not (owned or clear):
                raise APIError('Unlock that item before equipping it.')
            if not equip:
                if owned:
                    raise APIError('You already own that item.', 409)
                price = definition['price']
                if db.execute('UPDATE wallets SET shards=shards-? WHERE user_id=? AND shards>=?', (price, uid, price)).rowcount != 1:
                    raise APIError('Not enough Loop Shards.')
                db.execute('INSERT INTO cosmetics VALUES(?,?)', (uid, item))
            if clear:
                db.execute('DELETE FROM equipped_cosmetics WHERE user_id=? AND slot=?', (uid, slot))
            elif item == 'classic' or definition['type'] == 'frame':
                db.execute('UPDATE wallets SET equipped=? WHERE user_id=?', (item, uid))
            else:
                db.execute(
                    'INSERT INTO equipped_cosmetics VALUES(?,?,?) ON CONFLICT(user_id,slot) DO UPDATE SET item=excluded.item',
                    (uid, definition['type'], item),
                )
            return {'rewards': self.summary(db, user)}

    def buy_freeze(self, user, equip):
        if equip:
            raise APIError('Streak freezes are used automatically.')
        uid = user['id']
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT owned,bought FROM daily_freezes WHERE user_id=?', (uid,)).fetchone()
            from daily import active_freezes, freeze_expiry
            # Only unexpired freezes count; each covers days from its purchase day until it expires.
            bought = active_freezes(row['owned'], json.loads(row['bought']), self.today()) if row else []
            if len(bought) >= self.freeze_offer['cap']:
                raise APIError('You can hold at most two streak freezes.', 409)
            bought.append(self.today().isoformat())
            price = self.freeze_offer['price']
            if db.execute('UPDATE wallets SET shards=shards-? WHERE user_id=? AND shards>=?', (price, uid, price)).rowcount != 1:
                raise APIError('Not enough Loop Shards.')
            db.execute('''INSERT INTO daily_freezes(user_id,owned,bought) VALUES(?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET owned=excluded.owned,bought=excluded.bought''',
                       (uid, len(bought), json.dumps(bought)))
            return {'rewards': self.summary(db, user),
                    'freeze': {'owned': len(bought), 'expires': [freeze_expiry(value) for value in bought]}}
