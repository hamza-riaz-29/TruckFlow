import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { clearToken, getToken, setToken, replaceToken } from '../api/client';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({ company_name: 'TruckFlow Logistics', currency: 'PKR', allow_signup: true });

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data);
      return data;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api.get('/settings/public').then((r) => setSettings(r.data)).catch(() => {});
    const onLogout = () => setUser(null);
    window.addEventListener('tf:logout', onLogout);
    return () => window.removeEventListener('tf:logout', onLogout);
  }, [refresh]);

  const login = async (email, password, remember, portal = 'user') => {
    const { data } = await api.post('/auth/login', { email, password, remember_me: remember, portal });
    setToken(data.token, remember);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* ignore */
    }
    clearToken();
    setUser(null);
  };

  const value = useMemo(() => {
    const isAdmin = user?.role === 'admin';
    const perms = new Set(user?.permissions || []);
    return {
      user, setUser, loading, login, logout, refresh, settings, setSettings, isAdmin,
      isSuper: !!user?.is_super,
      can: (p) => isAdmin || perms.has(p),
      updateToken: replaceToken,
      money: (v) =>
        `${settings.currency} ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
    };
  }, [user, loading, settings, refresh]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
