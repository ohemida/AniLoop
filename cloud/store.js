import {GameError, check} from './engine.js';
import {dailyStreak} from './streaks.js';
export class CloudRepository {
  constructor(url, secret, fetcher = fetch) {
    this.url = url;
    this.secret = secret;
    this.serviceSecret = secret;
    this.fetcher = fetcher;
  }
  async request(path, payload, token = this.secret) {
    const response = await this.fetcher(this.url + path, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: {apikey: this.secret, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      ...(payload === undefined ? {} : {body: JSON.stringify(payload)}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (data?.code === '23505') throw new GameError('This record already exists.', 409);
      throw new GameError(
        response.status >= 500
          ? 'Cloud service temporarily unavailable.'
          : data?.message?.includes('Administrator')
            ? 'Administrator access required.'
            : 'Cloud request failed. Check the installed AniLoop SQL.',
        response.status === 403 ? 403 : 503,
      );
    }
    return data;
  }
  // PATCH / DELETE / plain INSERT for administrator tools (service role only).
  async mutate(method, path, payload, prefer = 'return=minimal') {
    const response = await this.fetcher(this.url + path, {
      method,
      headers: {
        apikey: this.secret,
        Authorization: 'Bearer ' + this.secret,
        'Content-Type': 'application/json',
        Prefer: prefer,
      },
      ...(payload === undefined ? {} : {body: JSON.stringify(payload)}),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      if (data?.code === '23505') throw new GameError('This name or record already exists.', 409);
      throw new GameError('Cloud request failed. Check the installed AniLoop SQL.', 503);
    }
    return true;
  }
  async accountBriefs(ids) {
    const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 250);
    if (!unique.length) return [];
    return this.request(
      '/rest/v1/aniloop_runtime?' +
        new URLSearchParams({
          key: 'in.(' + unique.map((id) => `"account:${id}"`).join(',') + ')',
          select:
            'owner_id,equipped:value->>equipped,owned:value->owned,slots:value->slots,pictureStatus:value->>pictureStatus,hasPicture:value->>pictureType',
        }),
    );
  }
  async bestScores(ids) {
    const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!unique.length) return [];
    return this.request(
      '/rest/v1/aniloop_scores?' +
        new URLSearchParams({
          user_id: 'in.(' + unique.join(',') + ')',
          select: 'user_id,mode,score',
          order: 'score.desc',
          limit: '5000',
        }),
    );
  }
  async profile(id) {
    return (
      (
        await this.request(
          '/rest/v1/aniloop_profiles?' + new URLSearchParams({id: 'eq.' + id, select: 'id,username,created_at'}),
        )
      )[0] || null
    );
  }
  async findProfile(name) {
    return (
      (
        await this.request(
          '/rest/v1/aniloop_profiles?' +
            new URLSearchParams({username: 'eq.' + name, select: 'id,username,created_at'}),
        )
      )[0] || null
    );
  }
  async isAdmin(id) {
    return (
      (await this.request('/rest/v1/aniloop_admins?' + new URLSearchParams({user_id: 'eq.' + id, select: 'user_id'})))
        .length > 0
    );
  }
  async list(prefix, limit = 100) {
    return this.request(
      '/rest/v1/aniloop_runtime?' +
        new URLSearchParams({
          key: 'like.' + prefix + '%',
          select: 'key,owner_id,value,revision',
          order: 'updated_at.desc',
          limit: String(limit),
        }),
    );
  }
  async dailyResults(prefix) {
    const results = [];
    const params = new URLSearchParams({select: 'key,value', order: 'key.asc', limit: '1000'});
    let after;
    for (;;) {
      const prefixFilter = 'key.like.' + prefix + '*';
      params.set('and', '(' + prefixFilter + (after ? ',key.gt.' + after : '') + ')');
      const page = await this.request('/rest/v1/aniloop_runtime?' + params);
      if (!page.length) return results;
      for (const row of page) results.push(row.value);
      after = page.at(-1).key;
    }
  }
  async cacheRuntime(key, value) {
    return this.mutate(
      'POST',
      '/rest/v1/aniloop_runtime?on_conflict=key',
      {key, value},
      'resolution=merge-duplicates,return=minimal',
    );
  }
  async wrappedRows(actor, from, to) {
    const rows = [];
    const params = new URLSearchParams({
      user_id: 'eq.' + actor,
      and: `(created_at.gte.${from}T00:00:00Z,created_at.lt.${to}T00:00:00Z)`,
      select: 'id,mode,score,breakdown,quiz_day,created_at',
      order: 'id.asc',
      limit: '1000',
    });
    // Supabase may cap the page size below our requested limit.
    for (;;) {
      const page = await this.request('/rest/v1/aniloop_scores?' + params);
      if (!page.length) break;
      rows.push(...page);
      params.set('id', 'gt.' + page.at(-1).id);
    }
    return rows;
  }
  async usernames(ids) {
    const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 250);
    if (!unique.length) return new Map();
    const rows = await this.request(
      '/rest/v1/aniloop_profiles?' + new URLSearchParams({id: 'in.(' + unique.join(',') + ')', select: 'id,username'}),
    );
    return new Map(rows.map((row) => [row.id, row.username]));
  }
  async getRuntime(key) {
    return (
      (
        await this.request(
          '/rest/v1/aniloop_runtime?' + new URLSearchParams({key: 'eq.' + key, select: 'key,owner_id,value,revision'}),
        )
      )[0] || null
    );
  }
  // Public look (equipped frame + picture fields) of many players in one query.
  async looks(ids) {
    const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 250);
    if (!unique.length) return [];
    const rows = await this.request(
      '/rest/v1/aniloop_runtime?' +
        new URLSearchParams({
          key: 'in.(' + unique.map((id) => `"account:${id}"`).join(',') + ')',
          select: 'owner_id,value',
        }),
    );
    return rows.map(({owner_id, value}) => ({
      owner_id,
      equipped: value?.equipped,
      slots: value?.slots,
      pictureStatus: value?.pictureStatus,
      pictureType: value?.pictureType,
      picture: value?.picture,
    }));
  }
  async scoreRows(ids, mode, since) {
    const unique = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!unique.length) return [];
    const params = new URLSearchParams({
      user_id: 'in.(' + unique.join(',') + ')',
      mode: 'eq.' + mode,
      select: 'user_id,score,created_at',
      order: 'created_at.asc',
      limit: '20000',
    });
    if (since) params.set('created_at', 'gte.' + since);
    return this.request('/rest/v1/aniloop_scores?' + params);
  }
  /** Which Loops (aniloop, gameloop, toonloop share this project) have a scored Daily from `actor` on `day`. */
  async loopDailies(actor, day, loops) {
    const done = await Promise.all(
      loops.map(async (loop) => {
        const params = new URLSearchParams({
          user_id: 'eq.' + actor,
          mode: 'eq.daily',
          quiz_day: 'eq.' + day,
          select: 'id',
          limit: '1',
        });
        try {
          return (await this.request(`/rest/v1/${loop}_scores?` + params)).length ? loop : null;
        } catch {
          return null; // A Loop that is not installed in this project simply does not count.
        }
      }),
    );
    return done.filter(Boolean);
  }
  async dailyStreak(actor, day, adjustment = null) {
    return dailyStreak(await this.dailyDates(actor, day), day, adjustment);
  }
  async dailyDates(actor, day) {
    const days = [];
    const params = new URLSearchParams({
      user_id: 'eq.' + actor,
      mode: 'eq.daily',
      quiz_day: 'lte.' + day,
      select: 'id,quiz_day',
      order: 'id.asc',
      limit: '1000',
    });
    // Supabase may cap the page size below our requested limit.
    for (;;) {
      const rows = await this.request('/rest/v1/aniloop_scores?' + params);
      if (!rows.length) break;
      for (const row of rows) days.push(row.quiz_day);
      params.set('id', 'gt.' + rows.at(-1).id);
    }
    return days;
  }
  async pendingPictures(limit = 50) {
    return this.request(
      '/rest/v1/aniloop_runtime?' +
        new URLSearchParams({
          key: 'like.account:%',
          'value->>pictureStatus': 'in.(pending,private)',
          select: 'owner_id,picture:value->>picture,pictureType:value->>pictureType',
          order: 'updated_at.desc',
          limit: String(limit),
        }),
    );
  }
  transaction(actor) {
    return new CloudTransaction(this, actor);
  }
}
export class CloudTransaction {
  constructor(repository, actor) {
    this.repository = repository;
    this.actor = actor;
    this.rows = new Map();
    this.writes = new Map();
    this.score = null;
    this.admin = false;
  }
  async get(key) {
    if (this.writes.has(key)) return this.writes.get(key).delete ? null : this.writes.get(key).value;
    if (!this.rows.has(key)) {
      const rows = await this.repository.request(
        '/rest/v1/aniloop_runtime?' + new URLSearchParams({key: 'eq.' + key, select: 'key,owner_id,value,revision'}),
      );
      this.rows.set(key, rows[0] || {key, revision: 0, value: null});
    }
    return this.rows.get(key).value;
  }
  async put(key, value, owner = null) {
    await this.get(key);
    this.writes.set(key, {key, value, owner});
  }
  async remove(key) {
    await this.get(key);
    this.writes.set(key, {key, delete: true});
  }
  async commit() {
    if (!this.writes.size && !this.score) return true;
    return this.repository.request('/rest/v1/rpc/aniloop_cloud_commit', {
      p_actor: this.actor,
      p_reads: [...this.rows.values()].map(({key, revision}) => ({key, revision})),
      p_writes: [...this.writes.values()],
      p_score: this.score,
      p_admin: this.admin,
    });
  }
}
export async function transaction(repository, actor, operation) {
  for (let i = 0; i < 4; i++) {
    const tx = repository.transaction(actor);
    const result = await operation(tx);
    if (await tx.commit()) return result;
  }
  throw new GameError('Another player updated the game. Please try again.', 409);
}
