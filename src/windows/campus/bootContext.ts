/* Which opening of the campus window (boot.ts) a campus belongs to:
   CampusBoot provides it; outside one, nothing is reported. */
import { createContext, useContext } from 'react';
import { NO_BOOT, type Boot } from './boot';

export const BootContext = createContext<Boot>(NO_BOOT);

/** The opening this campus window is part of (a no-op outside CampusBoot) */
export const useBoot = () => useContext(BootContext);
