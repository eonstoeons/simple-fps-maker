/**
 * A direct connection between two browsers (WebRTC), set up by swapping two
 * codes by hand: the host makes an invite, the player joining pastes it and
 * gets a reply, the host pastes the reply. No game server is involved: the
 * game's messages go straight from one computer to the other, encrypted.
 *
 * Over the internet, each browser first asks a free public "STUN" server
 * what its address looks like from outside (that is all it does: it never
 * sees the game). With `internet` off, only addresses on the same network
 * are tried and nothing outside is contacted.
 *
 * Some networks (strict company or mobile networks) block direct connections
 * between players; those would need a relay server, which this game does not
 * use. Playing on the same network always works.
 */
import { INVITE_MINUTES, packCode, unpackCode } from './codes';

/** Plain words for connections that fail (spec §7.7); the technical reason goes to the console. */
export const CONNECT_FAILED = 'Connection failed. Try again, or ask the other player to try a different network.';
export const INVITE_EXPIRED = 'That invitation has expired. Ask the host for a new code.';
export const REPLY_INVALID = 'That reply code is not valid. Ask the other player to copy the whole code again.';
export const REPLY_OTHER = 'That reply code is not valid: it answers a different invite code. Ask the player to paste your newest invite code.';

/** A free public STUN server (it only tells a browser its outside address). */
export const STUN_SERVER = 'stun:stun.l.google.com:19302';

/** Both ends of a connection: messages that always arrive in order, and quick ones that may get lost. */
export interface Pipe {
  send(data: string, reliable?: boolean): void;
  onmessage: (data: string, reliable: boolean) => void;
  onclose: () => void;
  readonly open: boolean;
  close(): void;
  /** Resolves when little is waiting to be sent (for big transfers). */
  drain(): Promise<void>;
}

const makePc = (internet: boolean) => new RTCPeerConnection({ iceServers: internet ? [{ urls: STUN_SERVER }] : [] });

/** The two message channels, agreed in advance on both sides (no extra round trip). */
function channels(pc: RTCPeerConnection) {
  const rel = pc.createDataChannel('sure', { negotiated: true, id: 0, ordered: true });
  const fast = pc.createDataChannel('quick', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  return { rel, fast };
}

/** Wait until the browser has found its addresses (or a few seconds have gone by). */
function gathered(pc: RTCPeerConnection, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

/** Thrown (as the message) when the player cancelled before the connection opened. */
export const CANCELLED = 'Cancelled.';

/**
 * Resolves with a Pipe when both channels are open; rejects if the connection
 * fails or takes too long, or at once when `stop.now()` is called (cancelled).
 */
function opened(pc: RTCPeerConnection, ch: { rel: RTCDataChannel; fast: RTCDataChannel }, ms: number, stop: { now?: () => void } = {}): Promise<Pipe> {
  // NET (MPX-5): a message can come on one channel before the other has opened (the other side's hello): keep it for
  // whoever takes the pipe, rather than losing it (the join then hung with "The host is choosing.").
  const early: [string, boolean][] = [];
  ch.rel.onmessage = (e) => early.push([String(e.data), true]);
  ch.fast.onmessage = (e) => early.push([String(e.data), false]);
  const p = new Promise<Pipe>((resolve, reject) => {
    let done = false;
    const fail = (why: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      pc.close();
      reject(new Error(why));
    };
    stop.now = () => fail(CANCELLED);
    const timer = setTimeout(() => {
      console.info('Online game: the connection did not open in time.', { ice: pc.iceConnectionState, state: pc.connectionState });
      fail(`${CONNECT_FAILED} (Check both codes were copied whole; on the same Wi-Fi, "Same network only" can help.)`);
    }, ms);
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed') {
        console.info('Online game: the connection failed.', { ice: pc.iceConnectionState });
        fail(`${CONNECT_FAILED} (Some company and mobile networks block direct connections; the same Wi-Fi always works.)`);
      }
    });
    const check = () => {
      if (!done && ch.rel.readyState === 'open' && ch.fast.readyState === 'open') {
        done = true;
        clearTimeout(timer);
        resolve(wrap(pc, ch, early));
      }
    };
    ch.rel.addEventListener('open', check);
    ch.fast.addEventListener('open', check);
    check();
  });
  // Nobody may be waiting any more when it is cancelled.
  p.catch(() => {});
  return p;
}

function wrap(pc: RTCPeerConnection, ch: { rel: RTCDataChannel; fast: RTCDataChannel }, early: [string, boolean][] = []): Pipe {
  let open = true;
  // Messages before anyone listens are kept, and handed over (in order) once someone does.
  let listener: ((data: string, reliable: boolean) => void) | null = null;
  const pipe: Pipe = {
    send(data, reliable = true) {
      if (!open) return;
      const c = reliable ? ch.rel : ch.fast;
      if (c.readyState !== 'open') return;
      // Quick messages are dropped rather than queued when the line is busy.
      if (!reliable && c.bufferedAmount > 64 * 1024) return;
      try {
        c.send(data);
      } catch {
        /* closing */
      }
    },
    get onmessage() {
      return listener ?? ((data: string, reliable: boolean) => void early.push([data, reliable]));
    },
    set onmessage(f: (data: string, reliable: boolean) => void) {
      listener = f;
      while (early.length && listener === f) {
        const [data, reliable] = early.shift()!;
        f(data, reliable);
      }
    },
    onclose: () => {},
    get open() {
      return open;
    },
    close() {
      if (!open) return;
      open = false;
      pc.close();
      pipe.onclose();
    },
    drain() {
      if (ch.rel.bufferedAmount < 256 * 1024) return Promise.resolve();
      return new Promise((resolve) => {
        ch.rel.bufferedAmountLowThreshold = 64 * 1024;
        const go = () => {
          ch.rel.removeEventListener('bufferedamountlow', go);
          resolve();
        };
        ch.rel.addEventListener('bufferedamountlow', go);
        setTimeout(go, 2000);
      });
    },
  };
  ch.rel.onmessage = (e) => pipe.onmessage(String(e.data), true);
  ch.fast.onmessage = (e) => pipe.onmessage(String(e.data), false);
  const closed = () => {
    if (!open) return;
    open = false;
    pc.close();
    pipe.onclose();
  };
  ch.rel.onclose = closed;
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closed();
  });
  return pipe;
}

export interface Invite {
  /** The code to give the player joining. */
  code: string;
  /** Paste their reply code: resolves when connected. */
  accept(reply: string): Promise<Pipe>;
  /** A reply was tried with it: it cannot be used again (after a failed connection, make a new invite). */
  readonly spent: boolean;
  /** Close it; a connection still opening fails at once. */
  cancel(): void;
}

/** Host: make an invite for one player. */
export async function makeInvite(internet: boolean): Promise<Invite> {
  const pc = makePc(internet);
  const ch = channels(pc);
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc, internet ? 5000 : 2500);
  const code = packCode('invite', pc.localDescription!.sdp);
  const made = Date.now();
  const myId = unpackCode(code).id;
  const stop: { now?: () => void } = {};
  let spent = false;
  return {
    code,
    async accept(reply) {
      let r: ReturnType<typeof unpackCode>;
      try {
        r = unpackCode(reply);
      } catch (e) {
        console.info('Online game: a reply code could not be read.', e);
        throw new Error(REPLY_INVALID);
      }
      if (r.kind !== 'reply') throw new Error('That is an invite code. Paste the reply code the other player sent back.');
      // A reply made for another invite (an older one, or someone else's) would never connect: say so now.
      if (r.answers && r.answers !== myId) throw new Error(REPLY_OTHER);
      if (Date.now() - made > INVITE_MINUTES * 60_000) throw new Error('That invitation has expired. Make a new invite code and send it again.');
      spent = true;
      await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
      return opened(pc, ch, 30000, stop);
    },
    get spent() {
      return spent;
    },
    cancel: () => {
      stop.now?.();
      pc.close();
    },
  };
}

export interface Joining {
  /** The code to send back to the host. */
  reply: string;
  /** Resolves when the host has pasted the reply and the connection is open (rejects with CANCELLED after cancel()). */
  ready: Promise<Pipe>;
  cancel(): void;
}

/** Player joining: answer an invite. Throws a plain-language Error for a bad code. */
export async function answerInvite(code: string, internet: boolean): Promise<Joining> {
  const inv = unpackCode(code);
  if (inv.kind !== 'invite') throw new Error('That is a reply code. Paste the invite code the host gave you.');
  if (!inv.addresses) throw new Error('That invite has no addresses in it. Ask the host to make a new one.');
  // Made more than INVITE_MINUTES ago (a few minutes' leeway for the two computers' clocks).
  if (inv.made !== undefined && Date.now() / 60_000 - inv.made > INVITE_MINUTES + 5) throw new Error(INVITE_EXPIRED);
  const pc = makePc(internet);
  const ch = channels(pc);
  await pc.setRemoteDescription({ type: 'offer', sdp: inv.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc, internet ? 5000 : 2500);
  const stop: { now?: () => void } = {};
  return {
    reply: packCode('reply', pc.localDescription!.sdp, inv.id),
    ready: opened(pc, ch, 10 * 60_000, stop),
    cancel: () => {
      stop.now?.();
      pc.close();
    },
  };
}

/** Two connected pipes in one page (tests, and playing against bots uses no pipe at all). */
export function pipePair(): [Pipe, Pipe] {
  const make = (): Pipe & { other?: Pipe } => {
    let open = true;
    const p: Pipe & { other?: Pipe } = {
      send(data, reliable = true) {
        if (!open) return;
        const o = p.other!;
        setTimeout(() => o.open && o.onmessage(data, reliable), 0);
      },
      onmessage: () => {},
      onclose: () => {},
      get open() {
        return open;
      },
      close() {
        if (!open) return;
        open = false;
        p.onclose();
        const o = p.other!;
        setTimeout(() => o.close(), 0);
      },
      drain: () => Promise.resolve(),
    };
    return p;
  };
  const a = make();
  const b = make();
  a.other = b;
  b.other = a;
  return [a, b];
}
