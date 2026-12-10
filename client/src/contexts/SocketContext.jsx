import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import api, { getAccessToken, SOCKET_URL } from '../lib/api';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const seenNotificationIds = useRef(new Set());

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const response = await api.get('/notifications', { params: { limit: 20 } });
      const items = response.data.data || [];
      seenNotificationIds.current = new Set(items.map((item) => String(item._id)));
      setNotifications(items);
      setUnreadCount(response.data.meta?.unreadCount || 0);
    } catch { /* notification history is an enhancement to the live connection */ }
  }, [user]);

  useEffect(() => {
    if (authLoading) return undefined;
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      seenNotificationIds.current.clear();
    }
    const client = io(user ? SOCKET_URL : `${SOCKET_URL}/public`, {
      auth: user ? { token: getAccessToken() } : { scope: 'public' },
      transports: ['websocket', 'polling'],
    });
    setSocket(client);
    client.on('connect', () => {
      setConnected(true);
      if (user) refreshNotifications();
    });
    client.on('disconnect', () => setConnected(false));
    if (user) {
      client.on('notification', (notification) => {
        const notificationId = String(notification._id || '');
        const alreadySeen = notificationId && seenNotificationIds.current.has(notificationId);
        if (notificationId) seenNotificationIds.current.add(notificationId);
        setNotifications((items) => [notification, ...items.filter((item) => item._id !== notification._id)].slice(0, 20));
        if (!alreadySeen) setUnreadCount((count) => count + 1);
      });
    }
    const reconnectWithFreshToken = () => {
      if (client.connected) client.disconnect();
      client.auth = { token: getAccessToken() };
      client.connect();
    };
    if (user) window.addEventListener('auth:token', reconnectWithFreshToken);
    return () => {
      if (user) window.removeEventListener('auth:token', reconnectWithFreshToken);
      client.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [authLoading, user, refreshNotifications]);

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
