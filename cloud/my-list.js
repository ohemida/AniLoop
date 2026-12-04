import series from '../data/anilist-series.json' with {type: 'json'};
import {GameError, check} from './engine.js';

const QUERY = `query ($name: String!, $chunk: Int!) {
  MediaListCollection(userName: $name, type: ANIME, status_in: [CURRENT, COMPLETED], chunk: $chunk, perChunk: 500) {
    hasNextChunk
    lists { entries { mediaId } }
  }
}`;
export function matchAniListIds(entries, mediaIds) {
  const ids = new Set(mediaIds);
  return entries
    .filter((entry) => {
      const members = entry.anilistIds || (entry.seasons ? series[entry.id] : null) || [entry.anilistId];
      return members.some((member) => ids.has(member));
    })
    .map(({id}) => id);
}
export async function fetchAniList(name, fetcher = fetch) {
  check(typeof name === 'string' && /^[A-Za-z0-9_-]{1,50}$/.test(name), 'Enter a public AniList username.');
  const ids = new Set();
  for (let chunk = 1; chunk <= 22; chunk++) {
    let response, body;
    try {
      response = await fetcher('https://graphql.anilist.co', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify({query: QUERY, variables: {name, chunk}}),
        signal: AbortSignal.timeout(10000),
      });
      body = await response.json();
    } catch {
      throw new GameError('AniList is unavailable. Try again in a few minutes.', 503);
    }
    const error = body?.errors?.[0]?.status || response.status;
    if (error === 429) throw new GameError('AniList is limiting requests. Try again in a minute.', 429);
    if (error === 403 || error === 404)
      throw new GameError(
        'That AniList account or list is unavailable. Check that the username and list are public.',
        404,
      );
    const list = body?.data?.MediaListCollection;
    check(
      response.ok && !body.errors?.length && Array.isArray(list?.lists),
      'AniList could not return that list.',
      502,
    );
    for (const group of list.lists)
      for (const entry of group.entries || []) if (Number.isSafeInteger(entry.mediaId)) ids.add(entry.mediaId);
    if (!list.hasNextChunk) return ids;
  }
  throw new GameError('That AniList library is too large to import.', 422);
}
