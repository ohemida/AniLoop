"""SQLite accounts and community scores. No third-party Python dependencies."""
import hashlib,hmac,json,re,secrets,sqlite3,threading,time,unicodedata
from pathlib import Path
from collections import defaultdict,deque
from contextlib import contextmanager

from cosmetics import COSMETICS, DEFAULT_LOOK
from achievements import Achievements

SCORE_COLUMNS = 'id,user_id,mode,seed,score,breakdown,created'
SCORE_TABLE = """CREATE TABLE IF NOT EXISTS {table}(
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    seed TEXT NOT NULL,
    score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 130000),
    breakdown TEXT NOT NULL,
    created INTEGER NOT NULL,
    UNIQUE(user_id,mode,seed)
)"""
SCORE_INDEX = 'CREATE INDEX IF NOT EXISTS scores_ranking ON scores(mode,created,score)'


class APIError(Exception):
    def __init__(self,message,status=400):self.message=message;self.status=status

class Community:
    def __init__(self,root,database=None):
        self.root=Path(root);self.achievements=Achievements();self.path=Path(database) if database else self.root/'.runtime/community.sqlite3'
        self.path.parent.mkdir(parents=True,exist_ok=True)
        self.guard=threading.Lock();self.attempts=defaultdict(deque);self.hash_slots=threading.Semaphore(2)
        pack = json.loads((self.root / 'data/pool.json').read_text(encoding='utf-8'))
        self.catalog = {entry['id']: entry for entry in pack['anime']}
        self.redirects = pack.get('redirects', {})
        self.anime = self.catalog.copy()
        for old_id, canonical_id in self.redirects.items():
            canonical = self.catalog[canonical_id]
            old = pack.get('legacy', {}).get(old_id)
            self.anime[old_id] = (
                {**old, 'canonicalId': canonical_id,
                 'aliases': list(dict.fromkeys([*old['aliases'], *canonical['aliases']]))}
                if old else canonical
            )
        self.pack_key = pack['key']
        with self.db() as db:
            db.executescript(f'''
            CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT NOT NULL COLLATE NOCASE UNIQUE,password TEXT NOT NULL,created INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
            {SCORE_TABLE.format(table="scores")};
            {SCORE_INDEX};
            CREATE TABLE IF NOT EXISTS account_roles(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role='admin'));
            CREATE TABLE IF NOT EXISTS wallets(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,shards INTEGER NOT NULL DEFAULT 0 CHECK(shards>=0),equipped TEXT NOT NULL DEFAULT 'classic');
            CREATE TABLE IF NOT EXISTS equipped_cosmetics(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,slot TEXT NOT NULL,item TEXT NOT NULL,PRIMARY KEY(user_id,slot));
            CREATE TABLE IF NOT EXISTS achievements(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,state TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS streak_adjustments(
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                mode TEXT NOT NULL CHECK(mode IN ('daily','infinity')),
                current INTEGER NOT NULL CHECK(current>=0), best INTEGER NOT NULL CHECK(best>=current),
                anchor TEXT, updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at INTEGER NOT NULL,
                PRIMARY KEY(user_id,mode)
            );
            CREATE TABLE IF NOT EXISTS profile_pictures(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,image BLOB NOT NULL);
            ''')
            self.migrate_scores(db)

    @staticmethod
    def migrate_scores(db):
        legacy_limit = re.compile(r'CHECK\s*\(\s*score\s+BETWEEN\s+0\s+AND\s+100000\s*\)', re.IGNORECASE)
        # Recheck under the write lock so simultaneous starts cannot migrate the table twice.
        db.execute('BEGIN IMMEDIATE')
        schema = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='scores'").fetchone()[0]
        if legacy_limit.search(schema):
            db.execute(SCORE_TABLE.format(table='scores_with_zoom'))
            db.execute(f'INSERT INTO scores_with_zoom({SCORE_COLUMNS}) SELECT {SCORE_COLUMNS} FROM scores')
            db.execute('DROP TABLE scores')
            db.execute('ALTER TABLE scores_with_zoom RENAME TO scores')
            db.execute(SCORE_INDEX)

    @staticmethod
    def add_public_looks(db, players, id_field='id'):
        if not players:
            return
        by_id = {player[id_field]: player for player in players}
        marks = ','.join('?' for _ in by_id)
        for player in players:
            player.update(DEFAULT_LOOK)
        for uid, frame in db.execute(f'SELECT user_id,equipped FROM wallets WHERE user_id IN ({marks})', tuple(by_id)):
            if COSMETICS.get(frame, {}).get('type') == 'frame':
                by_id[uid]['frame'] = frame
        fields = {'title': 'title', 'name': 'nameStyle', 'banner': 'banner'}
        for uid, slot, item in db.execute(f'SELECT user_id,slot,item FROM equipped_cosmetics WHERE user_id IN ({marks})', tuple(by_id)):
            if slot in fields and COSMETICS.get(item, {}).get('type') == slot:
                by_id[uid][fields[slot]] = item

    def is_admin(self,user):
        if not user:return False
        with self.db() as db:
            return bool(db.execute("SELECT 1 FROM account_roles WHERE user_id=? AND role='admin'",(user['id'],)).fetchone())
    def admin_summary(self,user):
        if not user:raise APIError('Sign in to continue.',401)
        # Always check the database, never a client flag, username or provider metadata.
        with self.db() as db:
            if not db.execute("SELECT 1 FROM account_roles WHERE user_id=? AND role='admin'",(user['id'],)).fetchone():raise APIError('Administrator access required.',403)
            tables={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            players=[dict(r) for r in db.execute("SELECT u.id,u.username,u.created,COALESCE(w.shards,0) AS shards,COALESCE(r.role,'none') AS role FROM users u LEFT JOIN wallets w ON w.user_id=u.id LEFT JOIN account_roles r ON r.user_id=u.id ORDER BY u.id DESC LIMIT 100")] if 'wallets' in tables else []
            self.add_public_looks(db, players)
            reports=[dict(r) for r in db.execute('SELECT id,title,category,steps,expected,actual,created FROM bug_reports ORDER BY created DESC LIMIT 100')] if 'bug_reports' in tables else []
            return {'accountCount':db.execute('SELECT COUNT(*) FROM users').fetchone()[0],'players':players,'reports':reports}
    def admin_change(self,user,payload):
        if not user:raise APIError('Sign in to continue.',401)
        action = payload.get('action')
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute("SELECT 1 FROM account_roles WHERE user_id=? AND role='admin'",(user['id'],)).fetchone():raise APIError('Administrator access required.',403)
            if action in ('read-streaks', 'set-streak'):
                return self.admin_streak_action(db, user['id'], action, payload)
            if action=='set-shards':
                target=payload.get('userId');amount=payload.get('shards')
                if type(target) is not int or type(amount) is not int or not 0<=amount<=1000000000:raise APIError('Enter a whole shard balance from 0 to 1,000,000,000.')
                if not db.execute('SELECT 1 FROM users WHERE id=?',(target,)).fetchone():raise APIError('Player not found.',404)
                db.execute('INSERT INTO wallets(user_id,shards) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET shards=excluded.shards',(target,amount))
            elif action=='delete-report':
                report=payload.get('reportId')
                if not isinstance(report,str) or not re.fullmatch(r'BUG-[A-F0-9]{10}',report):raise APIError('Invalid report reference.')
                if db.execute('DELETE FROM bug_reports WHERE id=?',(report,)).rowcount!=1:raise APIError('Report not found.',404)
            else:raise APIError('Unknown administrator action.')
        return {'ok':True}
    @staticmethod
    def admin_streak_action(db, actor, action, payload):
        from datetime import timedelta
        from daily import Daily
        from infinity import Infinity

        target = payload.get('userId')
        if type(target) is not int or not 1 <= target < 2**63:
            raise APIError('Choose a player.')
        if not db.execute('SELECT 1 FROM users WHERE id=?', (target,)).fetchone():
            raise APIError('Player not found.', 404)
        today = Daily.today()
        if action == 'read-streaks':
            return {'daily': Daily.display_streak(db, target, today), 'infinity': Infinity.display_streak(db, target)}
        mode, current, best = payload.get('mode'), payload.get('current'), payload.get('best')
        if mode not in ('daily', 'infinity'):
            raise APIError('Choose a streak.')
        if type(current) is not int or type(best) is not int or not 0 <= current <= best <= 1_000_000_000:
            raise APIError('Enter whole numbers with the best streak at least as high as the current streak.')
        anchor = None
        if mode == 'daily':
            completed = Daily.completed_streak(db, target, today)['completedToday']
            anchor = (today if completed else today - timedelta(days=1)).isoformat()
        else:
            db.execute('UPDATE infinity_runs SET revision=revision+1 WHERE user_id=?', (target,))
        db.execute('''INSERT INTO streak_adjustments(user_id,mode,current,best,anchor,updated_by,updated_at)
            VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,mode) DO UPDATE SET current=excluded.current,
                best=excluded.best,anchor=excluded.anchor,updated_by=excluded.updated_by,updated_at=excluded.updated_at''',
                   (target, mode, current, best, anchor, actor, int(time.time())))
        return {'ok': True}
    def picture(self,user):
        if not user:raise APIError('Sign in to continue.',401)
        with self.db() as db:
            row=db.execute('SELECT image FROM profile_pictures WHERE user_id=?',(user['id'],)).fetchone()
            return bytes(row['image']) if row else None
    def set_picture(self,user,payload):
        if not user:raise APIError('Sign in to continue.',401)
        from profile_images import clean_picture
        if 'image' not in payload:raise APIError('Choose a profile picture or remove the current one.')
        image=clean_picture(payload['image']) if payload.get('image') is not None else None
        with self.db() as db:
            if image:db.execute('INSERT INTO profile_pictures VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET image=excluded.image',(user['id'],image))
            else:db.execute('DELETE FROM profile_pictures WHERE user_id=?',(user['id'],))
        return {'hasPicture':image is not None}
    @contextmanager
    def db(self):
        db=sqlite3.connect(self.path,timeout=15);db.row_factory=sqlite3.Row;db.execute('PRAGMA foreign_keys=ON');db.execute('PRAGMA secure_delete=ON')
        try:
            with db:yield db
        finally:db.close()
    def throttle(self,ip):
        now=time.time()
        with self.guard:
            # Bound the limiter even when many clients use different addresses.
            for key in list(self.attempts):
                if not self.attempts[key] or self.attempts[key][-1]<now-600:del self.attempts[key]
            if len(self.attempts)>10000:raise APIError('Too many requests. Try again later.',429)
            attempts=self.attempts[ip]
            while attempts and attempts[0]<now-600:attempts.popleft()
            if len(attempts)>=15:raise APIError('Too many sign-in attempts. Try again in ten minutes.',429)
            attempts.append(now)
    def hash_password(self,password,salt=None):
        salt=salt or secrets.token_hex(16)
        with self.hash_slots:
            digest=hashlib.scrypt(password.encode(),salt=bytes.fromhex(salt),n=32768,r=8,p=3,maxmem=64*1024**2).hex()
        return f'scrypt${salt}${digest}'
    def check_password(self,password,encoded):
        _,salt,_=encoded.split('$');return hmac.compare_digest(self.hash_password(password,salt),encoded)
    def credentials(self,data):
        username=data.get('username','');password=data.get('password','')
        if not isinstance(username,str) or not re.fullmatch(r'[A-Za-z0-9_\-]{3,24}',username):raise APIError('Use 3–24 letters, numbers, underscores, or hyphens for your username.')
        if not isinstance(password,str) or not 12<=len(password)<=128:raise APIError('Use a password between 12 and 128 characters.')
        return username,password
    def auth(self,data,register,ip):
        self.throttle(ip);username,password=self.credentials(data)
        with self.db() as db:
            if register:
                encoded=self.hash_password(password)
                try:user_id=db.execute('INSERT INTO users(username,password,created) VALUES(?,?,?)',(username,encoded,int(time.time()))).lastrowid
                except sqlite3.IntegrityError:raise APIError('That username is already taken.',409)
            else:
                row=db.execute('SELECT * FROM users WHERE username=?',(username,)).fetchone()
                # Same password work for missing usernames to reduce timing differences.
                encoded=row['password'] if row else 'scrypt$'+'00'*16+'$'+'00'*64
                valid=self.check_password(password,encoded)
                if not row or not valid:raise APIError('Incorrect username or password.',401)
                user_id=row['id'];username=row['username']
            token=secrets.token_urlsafe(32)
            db.execute('DELETE FROM sessions WHERE expires<?',(int(time.time()),))
            db.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),user_id,int(time.time())+30*86400))
        return {'id':user_id,'username':username},token
    def user(self,token):
        if not token:return None
        with self.db() as db:
            row=db.execute('SELECT u.id,u.username,u.created FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',(hashlib.sha256(token.encode()).hexdigest(),int(time.time()))).fetchone()
            return dict(row) if row else None
    def logout(self,token):
        with self.db() as db:db.execute('DELETE FROM sessions WHERE token=?',(hashlib.sha256(token.encode()).hexdigest(),))
    def delete(self,user,password):
        if not isinstance(password,str) or not 12<=len(password)<=128:raise APIError('Enter your current password.')
        with self.db() as db:
            row=db.execute('SELECT password FROM users WHERE id=?',(user['id'],)).fetchone()
            if not row or not self.check_password(password,row['password']):raise APIError('Incorrect password.',401)
            tables={item['name'] for item in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if 'rooms' in tables:
                for room in db.execute('SELECT code,state FROM rooms').fetchall():
                    state=json.loads(room['state'])
                    if str(user['id']) in state.get('players',{}):
                        del state['players'][str(user['id'])]
                        db.execute('UPDATE rooms SET state=?,revision=revision+1 WHERE code=?',(json.dumps(state),room['code']))
            db.execute('DELETE FROM users WHERE id=?',(user['id'],))
    def export(self,user):
        with self.db() as db:
            account=db.execute('SELECT id,username,created FROM users WHERE id=?',(user['id'],)).fetchone()
            if not account:raise APIError('Sign in to continue.',401)
            result={'account':dict(account),'scores':[],'dailyClaims':[],'wallet':[],'cosmetics':[],'friendships':[],'rooms':[]}
            picture=db.execute('SELECT image FROM profile_pictures WHERE user_id=?',(user['id'],)).fetchone()
            if picture:
                import base64
                result['profilePicture']='data:image/png;base64,'+base64.b64encode(picture['image']).decode()
            tables={row['name'] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            for table,key in [('scores','scores'),('daily_claims','dailyClaims'),('wallets','wallet'),('cosmetics','cosmetics'),('equipped_cosmetics','equippedCosmetics'),('daily_attempts','dailyAttempts'),('infinity_runs','infinityRuns'),('achievements','achievements'),('my_list','myList'),('duel_ratings','duelRatings'),('duel_time_ratings','duelTimeRatings')]:
                if table in tables:result[key]=[dict(row) for row in db.execute(f'SELECT * FROM {table} WHERE user_id=?',(user['id'],))]
            if 'friendships' in tables:result['friendships']=[dict(row) for row in db.execute('SELECT * FROM friendships WHERE user_low=? OR user_high=?',(user['id'],user['id']))]
            if 'rooms' in tables and 'room_members' in tables:
                for row in db.execute('SELECT r.*,m.joined FROM rooms r JOIN room_members m ON m.code=r.code WHERE m.user_id=?',(user['id'],)):
                    state=json.loads(row['state']);result['rooms'].append({'code':row['code'],'mode':row['mode'],'joined':row['joined'],'updated':row['updated'],'ownProgress':state.get('players',{}).get(str(user['id'])),'sharedTeamProgress':state.get('team') if row['mode']=='coop' else None})
            result['notes']='No password hashes or session tokens are exported. Browser-only saves, custom media, and anonymous bug reports are not linked to this account.'
            return result
    @staticmethod
    def normalize(value):
        return ''.join(c for c in unicodedata.normalize('NFKD',str(value or '')).lower() if c.isalnum())
    def match(self,value,options):
        needle=self.normalize(value);return bool(needle) and any(needle==self.normalize(v) for v in options)
    def title_match(self,value,anime):
        names = [anime.get(key) for key in ('title','englishTitle','alternativeTitle','japaneseTitle','romajiTitle')]
        return self.match(value,[name for name in names if name] + anime.get('aliases',[]))
    @staticmethod
    def same_series(a,b):
        # Seasons of one show share a 'series' key in the pool; in Anidle any of them counts (core.js sameSeries).
        return bool(a and b) and (a.get('canonicalId', a['id']) == b.get('canonicalId', b['id']) or
                                  bool(a.get('series')) and a.get('series') == b.get('series'))
    def recalculate(self,run):
        if not isinstance(run,dict) or run.get('packKey')!=self.pack_key:raise APIError('Only complete rounds from the default pool can enter the leaderboard.')
        mode=run.get('mode');seed=run.get('seed')
        if mode not in {'daily','infinity'} or not isinstance(seed,str) or not 1<=len(seed)<=200:raise APIError('Invalid round identity.')
        if mode=='daily':
            # One result per user per UTC date. The game itself still resets at local midnight.
            prefix=seed.split(':')[0]
            from datetime import date
            try:day=date.fromisoformat(prefix)
            except ValueError:raise APIError('Invalid daily round date.')
            if abs((date.today()-day).days)>1:raise APIError('Only the current daily quiz can be submitted.')
            seed=prefix
        breakdown={}
        try:
            games = run['games']
            categories = ['screenshot', 'character', 'opening', 'ending', 'anidle']
            if mode == 'infinity' and 'zoom' in games:
                categories.append('zoom')
            for category in categories:
                game=games[category];count=1 if category=='anidle' else 3
                if game.get('done') is not True or len(game['questions'])!=count or len(game['answers'])!=count:raise ValueError()
                total=0
                for i,answer in enumerate(game['answers']):
                    if not isinstance(answer,dict):raise ValueError()
                    if category=='character':
                        questions=game['questions'][i];refs=game['characterRefs'][i];entries=answer['entries']
                        if len(questions)!=4 or len(refs)!=4 or len(entries)!=4:raise ValueError()
                        round_total=0
                        for anime_id,ref,entry in zip(questions,refs,entries):
                            anime=self.anime[anime_id];character=next(c for c in anime['characters'] if c['id']==ref)
                            round_total+=2000 if self.match(entry.get('characterValue'),[character['name'],*character.get('aliases',[])]) else 0
                            round_total+=500 if self.title_match(entry.get('animeValue'),anime) else 0
                        hints=answer.get('hints',[])
                        if hints not in ([],[1]):raise ValueError()
                        total+=max(0,round_total-1000*len(hints))  # voice clue, see core.js VOICE_CLUE_COST
                    else:
                        anime=self.anime[game['questions'][i]]
                        if category in {'opening','ending'} and not anime.get(category):raise ValueError()
                        scene = category in {'screenshot', 'zoom'}
                        if scene and not anime.get('screenshots'):raise ValueError()
                        if category=='anidle':
                            attempt=answer['attempt']
                            if type(attempt)!=int or not 1<=attempt<=22:raise ValueError()
                            guesses=game.get('guesses',[])
                            if len(guesses)>attempt or any(type(g.get('attempt'))!=int or not 1<=g['attempt']<=attempt for g in guesses):raise ValueError()
                            last=self.anime.get(guesses[-1].get('id')) if guesses else None
                            correct=self.title_match(answer.get('value'),anime) or bool(last and self.same_series(last,anime) and self.title_match(answer.get('value'),last))
                            if correct and (not last or not self.same_series(last,anime) or guesses[-1]['attempt']!=attempt):raise ValueError()
                            total+=max(0,10000-max(0,attempt-3)*500) if correct else 0
                        else:
                            hints=answer['hints']
                            if not isinstance(hints,list) or any(type(n)!=int for n in hints) or hints not in ([[],[1],[1,2],[1,2,3]] if scene else [[],[1]]):raise ValueError()
                            total+=max(0,(10000 if scene else 5000)-2500*len(hints)) if self.title_match(answer.get('value'),anime) else 0
                breakdown[category]=total
        except (KeyError,TypeError,ValueError,StopIteration,IndexError):raise APIError('This round is incomplete or uses an older save format. Complete a new round before submitting.')
        score=sum(breakdown.values())
        if not 0 <= score <= (130000 if 'zoom' in breakdown else 100000):raise APIError('Invalid score.')
        return mode,seed,score,breakdown
    def submit(self,user,run):
        mode,seed,score,breakdown=self.recalculate(run)
        with self.db() as db:
            try:db.execute('INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(?,?,?,?,?,?)',(user['id'],mode,seed,score,json.dumps(breakdown),int(time.time())))
            except sqlite3.IntegrityError:raise APIError('You have already submitted this round.',409)
        return {'score':score,'breakdown':breakdown}
    def leaderboard(self,mode='infinity',period='all'):
        if mode not in {'infinity','daily'} or period not in {'all','week','today'}:raise APIError('Invalid leaderboard filter.')
        now=int(time.time());since=0 if period=='all' else now-7*86400 if period=='week' else now-now%86400
        with self.db() as db:
            rows=db.execute('SELECT u.id,u.username,MAX(s.score) AS score,COUNT(*) AS rounds,MIN(s.created) AS first_result FROM scores s JOIN users u ON u.id=s.user_id WHERE s.mode=? AND s.created>=? GROUP BY u.id ORDER BY score DESC,rounds DESC,first_result ASC,u.username COLLATE NOCASE ASC LIMIT 100',(mode,since)).fetchall()
            entries = [{'rank': i+1, 'userId': r['id'], 'username': r['username'], 'score': r['score'], 'rounds': r['rounds']} for i,r in enumerate(rows)]
            self.add_public_looks(db, entries, 'userId')
        return {'mode': mode, 'period': period, 'entries': entries}
