/**
 * Split-screen: which player's part of the screen a story screen, document, artifact or conversation is open on
 * (null: the whole screen, as in a game alone). Its keys go to that player only (focusKeys.ts screenKeys).
 */
import { createContext, useContext } from 'react';

export const ScreenOwner = createContext<number | null>(null);

/** The player whose part of the screen this is (null: the whole screen). */
export const useScreenOwner = (): number | null => useContext(ScreenOwner);
