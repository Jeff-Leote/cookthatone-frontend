import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Bloque brièvement une action refusée par le serveur (« réessaie dans un
 * instant »), pour éviter qu'un second clic ne la rejoue aussitôt. Une seule
 * action est bloquée à la fois, désignée par une clé (identifiant de ligne).
 */
export function useRetryLock() {
  const [lockedKey, setLockedKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const lock = useCallback((key: string, delayMs: number) => {
    // Une réponse qui arrive après le démontage ne crée ni minuteur ni mise à jour.
    if (!mounted.current) return;
    if (timer.current) clearTimeout(timer.current);
    setLockedKey(key);
    timer.current = setTimeout(() => setLockedKey(null), delayMs);
  }, []);

  const isLocked = useCallback((key: string) => lockedKey === key, [lockedKey]);

  return { isLocked, lock };
}
