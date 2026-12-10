import { Server } from 'socket.io';
import env from '../config/env.js';
import logger from '../config/logger.js';
import { verifyAccessToken } from '../utils/token.util.js';
import { User } from '../models/User.js';
import conversationService from '../services/conversation.service.js';

let io = null;
const onlineSocketCounts = new Map();
const userRoom = (id) => `user:${id}`;
const conversationRoom = (id) => `conversation:${id}`;

const refreshSocketUser = async (socket) => {
  const userId = socket.data.user?._id;
  const user = userId && await User.findById(userId).select('name email role isActive avatar');
  if (!user || !user.isActive) {
    socket.disconnect(true);
    throw new Error('User is unavailable.');
  }
  socket.data.user = { _id: user._id, name: user.name, role: user.role, avatar: user.avatar };
  return socket.data.user;
};

export const emitConversationEvent = async (conversationId, event, payload, { exceptSocketId } = {}) => {
  if (!io) throw new Error('Socket.io has not been initialized yet!');
  const canonicalId = conversationId.toString().toLowerCase();
  const room = conversationRoom(canonicalId);
  const sockets = await io.in(room).fetchSockets();
  for (const socket of sockets) {
    try {
      const user = await refreshSocketUser(socket);
      await conversationService.authorizeConversation(canonicalId, user);
    } catch {
      await socket.leave(room);
    }
  }
  let target = io.to(room);
  if (exceptSocketId) target = target.except(exceptSocketId);
  target.emit(event, payload);
};

export const emitPublicAnalyticsUpdated = () => {
  if (!io) return;
  io.emit('analytics:updated');
  io.of('/public').emit('analytics:updated');
};

export const emitUserEvent = (userId, event, payload) => {
  if (!io || !userId) return;
  io.to(userRoom(userId.toString())).emit(event, payload);
};

const respond = (socket, acknowledgement, error, data) => {
  const result = error ? { success: false, error: error.message } : { success: true, data };
  if (typeof acknowledgement === 'function') acknowledgement(result);
  if (error) socket.emit('chat:error', result.error);
};

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: [
        env.CLIENT_URL,
        ...env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
        ...(env.NODE_ENV === 'production' ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173']),
      ],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
    pingTimeout: 60000,
  });

  const publicNamespace = io.of('/public');
  publicNamespace.use((socket, next) => {
    if (socket.handshake.auth?.scope !== 'public') {
      return next(new Error('Read-only public connection required.'));
    }
    return next();
  });

  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      const authorization = socket.handshake.headers.authorization;
      const bearerToken = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
      const token = authToken || bearerToken;
      if (!token) return next(new Error('Authentication required.'));
      const decoded = verifyAccessToken(token);
      if (!decoded?.id || decoded.purpose || decoded.type) return next(new Error('Invalid access token.'));
      const user = await User.findById(decoded.id).select('name email role isActive avatar');
      if (!user || !user.isActive) return next(new Error('User is unavailable.'));
      socket.data.user = { _id: user._id, name: user.name, role: user.role, avatar: user.avatar };
      return next();
    } catch {
      return next(new Error('Invalid or expired access token.'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const id = user._id.toString();
    const count = onlineSocketCounts.get(id) || 0;
    onlineSocketCounts.set(id, count + 1);
    socket.join(userRoom(id));
    if (count === 0) io.emit('presence:online', { userId: id });
    logger.info(`Authenticated socket connected: user=${id} socket=${socket.id}`);

    socket.on('chat:join', async ({ conversationId } = {}, acknowledgement) => {
      try {
        const actor = await refreshSocketUser(socket);
        const { conversation } = await conversationService.authorizeConversation(conversationId, actor);
        const canonicalId = conversation._id.toString();
        await socket.join(conversationRoom(canonicalId));
        respond(socket, acknowledgement, null, { conversationId: canonicalId });
      } catch (error) {
        respond(socket, acknowledgement, error);
      }
    });

    socket.on('chat:message', async ({ conversationId, body } = {}, acknowledgement) => {
      try {
        const actor = await refreshSocketUser(socket);
        const message = await conversationService.createMessage(conversationId, body, actor);
        await emitConversationEvent(message.conversationId, 'chat:new', message);
        respond(socket, acknowledgement, null, message);
      } catch (error) {
        respond(socket, acknowledgement, error);
      }
    });

    socket.on('chat:typing', async ({ conversationId, isTyping = true } = {}, acknowledgement) => {
      try {
        const actor = await refreshSocketUser(socket);
        const { conversation } = await conversationService.authorizeConversation(conversationId, actor);
        const canonicalId = conversation._id.toString();
        const data = { conversationId: canonicalId, userId: id, isTyping: Boolean(isTyping) };
        await emitConversationEvent(canonicalId, 'chat:typing', data, { exceptSocketId: socket.id });
        respond(socket, acknowledgement, null, data);
      } catch (error) {
        respond(socket, acknowledgement, error);
      }
    });

    socket.on('chat:read', async ({ conversationId, upToMessageId } = {}, acknowledgement) => {
      try {
        const actor = await refreshSocketUser(socket);
        const result = await conversationService.markConversationRead(conversationId, actor, upToMessageId);
        await emitConversationEvent(result.conversationId, 'chat:read', { ...result, userId: id });
        respond(socket, acknowledgement, null, result);
      } catch (error) {
        respond(socket, acknowledgement, error);
      }
    });

    socket.on('disconnect', async (reason) => {
      const remaining = Math.max(0, (onlineSocketCounts.get(id) || 1) - 1);
      if (remaining === 0) {
        onlineSocketCounts.delete(id);
        io.emit('presence:offline', { userId: id });
      } else {
        onlineSocketCounts.set(id, remaining);
      }
      logger.info(`Socket disconnected: user=${id} socket=${socket.id} reason=${reason}`);
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) throw new Error('Socket.io has not been initialized yet!');
  return io;
};

export default { initSocket, getIO };
