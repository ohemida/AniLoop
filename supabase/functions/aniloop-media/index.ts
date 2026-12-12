// Serves sealed quiz images (cloud/media.js) on their own. The main aniloop function loads the whole pool when it
// starts, so an image request that hit a cold instance waited for that; this one only opens the token.
// Same key as the main function (cloud/service.js mediaSecret), so links sealed there open here.
import {mediaResponse} from '../../../cloud/media.js';

const url = Deno.env.get('SUPABASE_URL') || '';
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || secretKeys.default || '';
const secret = Deno.env.get('ANILOOP_DAILY_SECRET') || serviceKey;
const publicUrl = url ? url + '/functions/v1/aniloop-media' : '';

Deno.serve((request) => {
  const token = new URL(request.url).pathname.match(/\/media\/([A-Za-z0-9_-]+)$/)?.[1];
  if (!token) return new Response('Unknown media.', {status: 404, headers: {'Access-Control-Allow-Origin': '*'}});
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, {status: 405});
  if (!secret) return new Response('Media is not configured.', {status: 503});
  return mediaResponse(secret, token, fetch, {publicUrl});
});
