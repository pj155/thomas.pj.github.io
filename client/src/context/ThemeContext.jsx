import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_MOTIF, MOTIFS, getMotif } from '../lib/motifs';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'convoy:motif';

function readStored() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v && MOTIFS[v] ? v : null;
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }) {
  const [motifId, setMotifId] = useState(() => readStored() || DEFAULT_MOTIF);

  useEffect(() => {
    document.documentElement.dataset.motif = motifId;
  }, [motifId]);

  /** `persist: false` previews a motif (or applies a profile default) without overriding the user's saved choice. */
  const setMotif = useCallback((id, { persist = true } = {}) => {
    if (!MOTIFS[id]) return;
    setMotifId(id);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, id);
      } catch {
        /* private mode: theme simply won't persist */
      }
    }
  }, []);

  // Stable identity: consumers depend on it inside effects.
  const hasStoredChoice = useCallback(() => !!readStored(), []);

  const value = useMemo(
    () => ({ motifId, motif: getMotif(motifId), setMotif, hasStoredChoice }),
    [motifId, setMotif, hasStoredChoice],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
