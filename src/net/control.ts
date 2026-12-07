/**
 * NET builder: the open Multiplayer menu's online game, for the automation API (sfm.play.players, invite,
 * acceptReply, kick, join). The menu (src/player/Multiplayer.tsx) puts its latest one here while it is open.
 */
import type { MenuPlayer } from '../player/MatchMenu';

export interface OnlineControl {
  /** Hosting, joined, or neither (the menu is open but not online). */
  role: 'host' | 'guest' | null;
  players(): MenuPlayer[];
  /** Host: a fresh invite code ('' when it could not be made: the menu shows why). */
  invite(): Promise<string>;
  /** Host: paste the reply to the newest invite. True once connected. */
  connect(reply: string): Promise<boolean>;
  /** Host: kick a player (or take a bot out). */
  kick(slot: number): boolean;
  /** Join: paste an invite; resolves with the reply code for the host ('' when the code is no good: the menu shows why). */
  join(code: string): Promise<string>;
  /** The message on the menu (why something failed), or ''. */
  error(): string;
}

let control: OnlineControl | null = null;
export const onlineControl = (): OnlineControl | null => control;
export const setOnlineControl = (c: OnlineControl | null): void => {
  control = c;
};
