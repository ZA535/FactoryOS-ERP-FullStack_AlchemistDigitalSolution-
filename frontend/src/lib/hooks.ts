import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { api, ApiError } from './api';

/** Fetch JSON from the API; re-fetches when the path or query changes. */
export function useApi<T>(path: string | null, query?: Record<string, unknown>, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const key = path ? path + JSON.stringify(query ?? {}) : null;
  const seq = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      if (!path) return;
      const mine = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const res = await api<T>(path, { query });
        if (mine === seq.current) {
          setData(res);
          setError(null);
        }
      } catch (e) {
        if (mine === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!opts.pollMs) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load(true);
    }, opts.pollMs);
    return () => clearInterval(id);
  }, [load, opts.pollMs]);

  return { data, error, loading, reload: () => load(true) };
}

/** Run a mutation with a toast on success / failure. Never throws; returns undefined on error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      success?: string | ((r: T) => string),
      onError?: (e: ApiError) => void,
    ): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast.success(typeof success === 'function' ? success(r) : success);
        return r;
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : 'Something went wrong');
        toast.error(err.message);
        onError?.(err);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [],
  );
  return { busy, run };
}

/** Re-render every `ms` (for live clocks). */
export function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
