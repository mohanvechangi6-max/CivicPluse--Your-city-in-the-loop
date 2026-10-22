import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import api, { getAccessToken, SOCKET_URL } from '../lib/api';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const response = await api.get('/notifications', { params: { limit: 20 } });
      setNotifications(response.data.data || []);
      setUnreadCount(response.data.meta?.unreadCount || 0);
    } catch { /* notification history is an enhancement to the live connection */ }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setConnected(false);
      setNotifications([]);
      setUnreadCount(0);
      return undefined;
    }
    const client = io(SOCKET_URL, { auth: { token: getAccessToken() }, transports: ['websocket', 'polling'] });
    setSocket(client);
    client.on('connect', () => setConnected(true));
    client.on('disconnect', () => setConnected(false));
    client.on('notification', (notification) => {
      setNotifications((items) => [notification, ...items.filter((item) => item._id !== notification._id)].slice(0, 20));
      setUnreadCount((count) => count + 1);
    });
    refreshNotifications();
    const reconnectWithFreshToken = () => {
      if (client.connected) client.disconnect();
      client.auth = { token: getAccessToken() };
      client.connect();
    };
    window.addEventListener('auth:token', reconnectWithFreshToken);
    return () => {
      window.removeEventListener('auth:token', reconnectWithFreshToken);
      client.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [user, refreshNotifications]);

  const markRead = useCallback(async (notificationId) => {
    try {
      await api.patch(`/notifications/${notificationId}/read`);
      setNotifications((items) => items.map((item) => item._id === notificationId ? { ...item, isRead: true } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch { /* leave notification unread when the server did not confirm */ }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((items) => items.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch { /* server remains the source of truth */ }
  }, []);

  const value = useMemo(() => ({ socket, connected, notifications, unreadCount, refreshNotifications, markRead, markAllRead }), [socket, connected, notifications, unreadCount, refreshNotifications, markRead, markAllRead]);
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);
