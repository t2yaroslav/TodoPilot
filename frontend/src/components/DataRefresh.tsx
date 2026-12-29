import { useEffect } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { useTaskStore } from '@/stores/taskStore';
import { useSurveyStore } from '@/stores/surveyStore';
import { useFeedbackStore } from '@/stores/feedbackStore';
import { useAITaskStore } from '@/stores/aiTaskStore';
import { REFRESH_CHANNEL, REFRESH_STORAGE_KEY, LOCAL_SAVE_EVENT, refreshReaders,
  setRefreshAccount, type Invalidation } from '@/lib/dataRefresh';

// Reset synchronously, before a new account can render or old requests can finish.
useAuthStore.subscribe((state, previous) => {
  if (state.token === previous.token) return;
  setRefreshAccount(null);
  useTaskStore.setState(useTaskStore.getInitialState(), true);
  useSurveyStore.setState(useSurveyStore.getInitialState(), true);
  useFeedbackStore.setState(useFeedbackStore.getInitialState(), true);
  useAITaskStore.setState(useAITaskStore.getInitialState(), true);
});

export function DataRefresh() {
  const accountId = useAuthStore(s => s.user?.id);
  const token = useAuthStore(s => s.token);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'token' || event.key === null) {
        const nextToken = localStorage.getItem('token');
        if (nextToken !== useAuthStore.getState().token) {
          useAuthStore.setState({ token: nextToken, user: null, loading: !!nextToken });
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!accountId || !token) return;
    setRefreshAccount(accountId);
    let channel: BroadcastChannel | null = null;
    try { channel = new BroadcastChannel(REFRESH_CHANNEL); } catch { /* storage fallback */ }
    let disposed = false;
    let running = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const available = () => document.visibilityState === 'visible' && navigator.onLine;
    const run = async () => {
      timer = undefined;
      if (disposed || !available()) return;
      if (running) { pending = true; return; }
      running = true;
      pending = false;
      await refreshReaders();
      running = false;
      if (pending && !disposed) schedule();
    };
    const schedule = () => {
      if (disposed || !available()) return;
      if (running) { pending = true; return; }
      if (!timer) timer = setTimeout(() => { void run(); }, 200);
    };
    const received = new Set<string>();
    const receive = (message: Partial<Invalidation> | null) => {
      if (message?.accountId !== accountId || typeof message.id !== 'string' || received.has(message.id)) return;
      if (received.size >= 100) received.clear();
      received.add(message.id);
      schedule();
    };
    const saved = (event: Event) => {
      const message = (event as CustomEvent<Invalidation>).detail;
      if (message.accountId !== accountId) return;
      try {
        channel?.postMessage(message);
        localStorage.setItem(REFRESH_STORAGE_KEY, JSON.stringify(message));
      } catch {
        // A disabled/broken channel falls back to storage; periodic reads remain available.
        try { localStorage.setItem(REFRESH_STORAGE_KEY, JSON.stringify(message)); } catch { /* unavailable */ }
      }
      schedule();
    };
    // Listen to both transports: peers may support different browser capabilities.
    const storage = (event: StorageEvent) => {
      if (event.key !== REFRESH_STORAGE_KEY || !event.newValue) return;
      try { receive(JSON.parse(event.newValue)); } catch { /* invalid metadata */ }
    };
    if (channel) channel.onmessage = event => receive(event.data);
    window.addEventListener(LOCAL_SAVE_EVENT, saved);
    window.addEventListener('storage', storage);
    window.addEventListener('focus', schedule);
    window.addEventListener('online', schedule);
    document.addEventListener('visibilitychange', schedule);
    const interval = setInterval(schedule, 30_000);
    return () => {
      disposed = true;
      setRefreshAccount(null);
      clearTimeout(timer);
      clearInterval(interval);
      channel?.close();
      window.removeEventListener(LOCAL_SAVE_EVENT, saved);
      window.removeEventListener('storage', storage);
      window.removeEventListener('focus', schedule);
      window.removeEventListener('online', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [accountId, token]);
  return null;
}
