// AURVETRA: the active session owns its controls even when docked in the window header.
import { createContext } from 'react';
export const SessionToolbar = createContext<HTMLDivElement | null>(null);
