import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1').replace(/\/+$/, '');
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || API_BASE.replace(/\/api\/v1\/?$/, '');
const TOKEN_KEY = 'civicpulse.accessToken';
let refreshPromise;

export const getAccessToken = () => localStorage.getItem(TOKEN_KEY);
export const setAccessToken = (token) => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event('auth:token'));
};

const api = axios.create({ baseURL: API_BASE, withCredentials: true, timeout: 20000 });

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use((response) => response, async (error) => {
  const request = error.config;
  if (error.response?.status !== 401 || !request || request._retry || request.url?.includes('/auth/refresh-token') || request.url?.includes('/auth/login')) {
    return Promise.reject(error);
  }
  request._retry = true;
  try {
    refreshPromise ||= axios.post(`${API_BASE}/auth/refresh-token`, {}, { withCredentials: true })
      .then((response) => {
        const token = response.data?.data?.accessToken;
        if (!token) throw new Error('Session refresh did not return an access token.');
        setAccessToken(token);
        return token;
      })
      .finally(() => { refreshPromise = undefined; });
    const token = await refreshPromise;
    request.headers.Authorization = `Bearer ${token}`;
    return api(request);
  } catch (refreshError) {
    setAccessToken(null);
    window.dispatchEvent(new Event('auth:expired'));
    return Promise.reject(refreshError);
  }
});

export const unwrap = (response) => response.data?.data;
export const getErrorMessage = (error) => error.response?.data?.message || error.message || 'Something went wrong.';
export default api;
