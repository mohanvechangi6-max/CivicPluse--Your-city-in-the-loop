import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { getAccessToken, setAccessToken, unwrap } from '../lib/api';

const AuthContext = createContext(null);

export const roleHome = (role) => ({ admin: '/admin', officer: '/officer', citizen: '/citizen' }[role] || '/');

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    try {
      if (!getAccessToken()) {
        const refreshed = await api.post('/auth/refresh-token').then(unwrap);
        setAccessToken(refreshed?.accessToken);
      }
      const profile = await api.get('/auth/me').then(unwrap);
      setUser(profile);
    } catch {
      setUser(null);
      setAccessToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUser();
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [loadUser]);

  const login = useCallback(async (credentials) => {
    const result = await api.post('/auth/login', credentials).then(unwrap);
    setAccessToken(result.accessToken);
    setUser(result.user);
    return result.user;
  }, []);

  const register = useCallback(async (details) => api.post('/auth/register', details).then(unwrap), []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* local session is still cleared */ }
    setAccessToken(null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, reloadUser: loadUser }), [user, loading, login, register, logout, loadUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
