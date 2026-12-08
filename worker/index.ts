import { Room } from './room';
import { EVENTS, Stats, type StatEvent } from './stats';

export { Room, Stats };

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<Room>;
  STATS: DurableObjectNamespace<Stats>;
  /** Cloudflare TURN（Realtime）のキー。Cloudflare の画面の「Variables and Secrets」に入れる */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

const STUN: { urls: string | string[]; username?: string; credential?: string }[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

/**
 * 声の通話のための道案内（ICE サーバー）を返す。
 * TURN のキーがあれば、その場限り（24時間）の TURN の合い言葉を Cloudflare に発行してもらう。
 * キーそのものは画面側には渡さない。
 */
async function iceServers(env: Env) {
  // 理由は画面に出しても困らない言葉だけにする（キーそのものは出さない）
  if (!env.TURN_KEY_ID && !env.TURN_KEY_API_TOKEN) return { iceServers: STUN, turn: false, reason: 'キーが2つとも見つからない' };
  if (!env.TURN_KEY_ID) return { iceServers: STUN, turn: false, reason: 'TURN_KEY_ID が見つからない' };
  if (!env.TURN_KEY_API_TOKEN) return { iceServers: STUN, turn: false, reason: 'TURN_KEY_API_TOKEN が見つからない' };
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 }),
    });
    if (!res.ok) return { iceServers: STUN, turn: false, reason: `Cloudflare が断った（${res.status}）。キーの値が違うかも` };
    const data = (await res.json()) as { iceServers: { urls: string | string[]; username?: string; credential?: string }[] };
    // ブラウザによっては 53番ポートを止めるので外しておく
    const servers = data.iceServers.map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)) }));
    return { iceServers: [...STUN, ...servers], turn: true };
  } catch {
    return { iceServers: STUN, turn: false, reason: 'Cloudflare につながらなかった' };
  }
}

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N}._:\-/ （）()]/gu, '').slice(0, 40) : '');

const ROOM_PATH = /^\/api\/room\/([\w-]{1,32})$/;

/**
 * 入口。/api/room/<部屋名> は部屋サーバー（Durable Object）へ、それ以外は画面のファイルを返す。
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(ROOM_PATH);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(match[1]));
      return stub.fetch(request);
    }
    // アクセスの集計：できごとを1つ数える（匿名の回数だけ）
    if (url.pathname === '/api/track' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { event?: string; detail?: string };
        if (EVENTS.includes(body.event as StatEvent)) {
          const stub = env.STATS.get(env.STATS.idFromName('all'));
          await stub.add(body.event as StatEvent, clean(body.detail));
        }
      } catch {
        /* 壊れた送信は数えない */
      }
      return new Response(null, { status: 204 });
    }
    // 声の通話の道案内
    if (url.pathname === '/api/ice') {
      return Response.json(await iceServers(env), { headers: { 'cache-control': 'no-store' } });
    }
    // 集計を見るページ
    if (url.pathname === '/api/stats') {
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
      const html = await env.STATS.get(env.STATS.idFromName('all')).page(days);
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
