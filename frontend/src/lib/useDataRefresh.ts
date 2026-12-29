import { useEffect, useRef } from 'react';
import api from '@/api/client';
import { useAuthStore } from '@/stores/authStore';
import { registerRefresh } from './dataRefresh';

// Register only mounted views. Cleanup prevents late responses updating a new route/filter.
export function useDataRefresh<T>(url: string | null, params: Record<string, unknown> | undefined,
  apply: (data: T) => void, onError?: (error: unknown) => void) {
  const key = JSON.stringify(params);
  const accountId = useAuthStore(s => s.user?.id);
  const token = useAuthStore(s => s.token);
  const callbacks = useRef({ apply, onError });
  callbacks.current = { apply, onError };
  useEffect(() => {
    if (!url || !accountId) return;
    let active = true;
    const unregister = registerRefresh(async () => {
      if (useAuthStore.getState().token !== token) return;
      try {
        const { data } = await api.get<T>(url, { params, backgroundRefresh: true, timeout: 15_000 });
        if (active && useAuthStore.getState().token === token) callbacks.current.apply(data);
      } catch (error) {
        if (active && useAuthStore.getState().token === token) callbacks.current.onError?.(error);
      }
    });
    return () => { active = false; unregister(); };
  }, [url, key, accountId, token]);
}
