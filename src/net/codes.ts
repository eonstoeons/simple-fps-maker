/**
 * Join codes: the few facts two browsers need to find each other, packed
 * into text a player can copy and paste (in a chat message, an e-mail…).
 *
 * A browser describes its side of a connection with an "SDP" (a page of
 * text). Most of it is always the same for a game connection, so a code
 * keeps only what differs: a user name and password for the connection
 * check, the fingerprint of the encryption key, and the addresses to try.
 * The other side rebuilds the full description from those.
 *
 *   SFM1-I-…  an invite (made by the host, pasted by the player joining)
 *   SFM1-R-…  a reply   (made by the player joining, pasted by the host)
 */

export type CodeKind = 'invite' | 'reply';

interface Packed {
  /** Connection check user name and password. */
  u: string;
  p: string;
  /** The encryption key's SHA-256 fingerprint (base64). */
  f: string;
  /** Who starts the encryption: a(ctpass), c (active) or p(assive). */
  s: 'a' | 'c' | 'p';
  /** Addresses to try: [h(ost) | s(erver reflexive) | r(elay), address, port]. */
  c: [string, string, number][];
  /** An invite: when it was made (minutes since 1970), so an old one is turned down plainly (spec §7.7). */
  t?: number;
  /** A reply: the invite it answers (that invite's connection check user name), so a reply to another invite is caught. */
  i?: string;
}

/** How long an invite can be used (minutes). */
export const INVITE_MINUTES = 30;

const PREFIX = 'SFM1-';
const SETUP = { actpass: 'a', active: 'c', passive: 'p' } as const;
const SETUP_BACK = { a: 'actpass', c: 'active', p: 'passive' } as const;
const TYPE = { host: 'h', srflx: 's', relay: 'r', prflx: 's' } as const;
const TYPE_BACK: Record<string, string> = { h: 'host', s: 'srflx', r: 'relay' };
const PRIORITY: Record<string, number> = { h: 2122260223, s: 1686052607, r: 41885439 };

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Pack a browser's connection description (with its addresses gathered) into a code. `answers`: a reply's invite (its id). */
export function packCode(kind: CodeKind, sdp: string, answers?: string): string {
  const line = (name: string) => sdp.match(new RegExp(`^a=${name}:(.*)$`, 'm'))?.[1]?.trim() ?? '';
  const fp = line('fingerprint').split(' ');
  if (fp[0]?.toLowerCase() !== 'sha-256' || !fp[1]) throw new Error('This browser describes its connection in a way the game does not understand.');
  const fpBytes = new Uint8Array(fp[1].split(':').map((h) => parseInt(h, 16)));
  const setup = (line('setup') || 'actpass') as keyof typeof SETUP;
  const cands: [string, string, number][] = [];
  for (const m of sdp.matchAll(/^a=candidate:(.*)$/gm)) {
    // foundation component protocol priority address port "typ" type …
    const w = m[1].trim().split(/\s+/);
    if (w[1] !== '1' || w[2].toLowerCase() !== 'udp') continue;
    const t = TYPE[w[7] as keyof typeof TYPE];
    if (!t) continue;
    const c: [string, string, number] = [t, w[4], Number(w[5])];
    if (!cands.some((x) => x[1] === c[1] && x[2] === c[2])) cands.push(c);
  }
  const packed: Packed = { u: line('ice-ufrag'), p: line('ice-pwd'), f: b64url(fpBytes), s: SETUP[setup] ?? 'a', c: cands.slice(0, 8) };
  if (kind === 'invite') packed.t = Math.floor(Date.now() / 60_000);
  else if (answers) packed.i = answers;
  return `${PREFIX}${kind === 'invite' ? 'I' : 'R'}-${b64url(new TextEncoder().encode(JSON.stringify(packed)))}`;
}

/**
 * Read a code back into a full connection description. Throws a plain-language Error. `id`: the code's own
 * connection id; `made`: an invite's minute (older codes: none); `answers`: the invite a reply was made for.
 */
export function unpackCode(code: string): { kind: CodeKind; sdp: string; addresses: number; id: string; made?: number; answers?: string } {
  const text = code.replace(/\s+/g, '');
  const m = text.match(/^SFM(\d+)-([IR])-([A-Za-z0-9_-]+)$/);
  if (!m) throw new Error('That is not a join code. Codes start with SFM1- (copy the whole code).');
  if (m[1] !== '1') throw new Error('That code comes from a different version of Simple FPS Maker - Retro.');
  let packed: Packed;
  try {
    packed = JSON.parse(new TextDecoder().decode(unb64url(m[3]))) as Packed;
  } catch {
    throw new Error('That code is damaged or cut short. Copy the whole code again.');
  }
  if (!packed?.u || !packed.p || !packed.f || !Array.isArray(packed.c)) throw new Error('That code is damaged or cut short. Copy the whole code again.');
  const fp = [...unb64url(packed.f)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const lines = [
    'v=0',
    `o=- ${Math.floor(Math.random() * 1e15)} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    ...packed.c.map(
      ([t, addr, port], i) =>
        `a=candidate:${i + 1} 1 udp ${(PRIORITY[t] ?? PRIORITY.h) - i} ${addr} ${port} typ ${TYPE_BACK[t] ?? 'host'}${t === 'h' ? '' : ' raddr 0.0.0.0 rport 0'}`,
    ),
    'a=end-of-candidates',
    `a=ice-ufrag:${packed.u}`,
    `a=ice-pwd:${packed.p}`,
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${SETUP_BACK[packed.s] ?? 'actpass'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
  ];
  return {
    kind: m[2] === 'I' ? 'invite' : 'reply',
    sdp: lines.join('\r\n') + '\r\n',
    addresses: packed.c.length,
    id: packed.u,
    ...(typeof packed.t === 'number' && Number.isFinite(packed.t) ? { made: packed.t } : {}),
    ...(typeof packed.i === 'string' ? { answers: packed.i } : {}),
  };
}
