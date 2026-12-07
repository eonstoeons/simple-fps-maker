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
import { packCode, unpackCode } from './codes';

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
    const timer = setTimeout(
      () => fail('The connection did not open in time. Check both codes were copied whole, or try "Same network only" if you are on the same Wi-Fi.'),
      ms,
    );
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed')
        fail('Could not connect. The two networks may block direct connections (some company and mobile networks do); try on the same Wi-Fi.');
    });
    const check = () => {
      if (!done && ch.rel.readyState === 'open' && ch.fast.readyState === 'open') {
        done = true;
        clearTimeout(timer);
        resolve(wrap(pc, ch));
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

function wrap(pc: RTCPeerConnection, ch: { rel: RTCDataChannel; fast: RTCDataChannel }): Pipe {
  let open = true;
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
    onmessage: () => {},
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
  const stop: { now?: () => void } = {};
  let spent = false;
  return {
    code,
    async accept(reply) {
      const r = unpackCode(reply);
      if (r.kind !== 'reply') throw new Error('That is an invite code. Paste the reply code the other player sent back.');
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
  const pc = makePc(internet);
  const ch = channels(pc);
  await pc.setRemoteDescription({ type: 'offer', sdp: inv.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc, internet ? 5000 : 2500);
  const stop: { now?: () => void } = {};
  return {
    reply: packCode('reply', pc.localDescription!.sdp),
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
