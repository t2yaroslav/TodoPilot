import { create } from 'zustand';
import { getMe, updateMe } from '@/api/client';

interface User {
  id: string;
  email: string;
  name: string | null;
  profile_text: string | null;
  settings: Record<string, unknown> | null;
  is_admin: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null;
  loading: boolean;
  setToken: (token: string) => void;
  logout: () => void;
  fetchUser: () => Promise<void>;
  updateUser: (data: Partial<User>) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: localStorage.getItem('token'),
  loading: true,

  setToken: (token) => {
    localStorage.setItem('token', token);
    set({ token, user: null, loading: true });
  },

  logout: () => {
    localStorage.removeItem('token');
    set({ user: null, token: null });
  },

  fetchUser: async () => {
    const token = useAuthStore.getState().token;
    try {
      const { data } = await getMe();
      if (token === useAuthStore.getState().token) set({ user: data, loading: false });
    } catch {
      if (token === useAuthStore.getState().token) set({ loading: false });
    }
  },

  updateUser: async (updates) => {
    const { data } = await updateMe(updates);
    set({ user: data });
  },
}));
