import { useEffect, useRef, useState } from 'react';
import { ArrowUp, LoaderCircle, MessageCircle, Radio } from 'lucide-react';
import api, { getErrorMessage, unwrap } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { EmptyState, Notice } from './ui';

const messageText = (message) => typeof message.senderId === 'object' ? message.senderId?.name : '';

export default function ChatPanel({ issueId, conversationId: initialConversationId }) {
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const [conversationId, setConversationId] = useState(initialConversationId || null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const conversation = initialConversationId ? { _id: initialConversationId } : await api.post(`/conversations/issues/${issueId}`).then(unwrap);
        if (!active) return;
        setConversationId(conversation._id);
        let result = await api.get(`/conversations/${conversation._id}/messages`, { params: { limit: 100, page: 1 } }).then(unwrap);
        if (result.meta?.totalPages > 1) {
          result = await api.get(`/conversations/${conversation._id}/messages`, { params: { limit: 100, page: result.meta.totalPages } }).then(unwrap);
        }
        if (!active) return;
        setMessages(result || []);
        await api.post(`/conversations/${conversation._id}/read`, {}).catch(() => {});
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError));
      } finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [issueId, initialConversationId]);

  useEffect(() => {
    if (!socket || !connected || !conversationId) return undefined;
    socket.emit('chat:join', { conversationId });
    const handleMessage = (message) => {
      if (message.conversationId?.toString() !== conversationId) return;
      setMessages((current) => current.some((item) => item._id === message._id) ? current : [...current, message]);
      if (message.senderId?._id !== user?._id) socket.emit('chat:read', { conversationId, upToMessageId: message._id });
    };
    const handleTyping = (data) => { if (data.conversationId === conversationId && data.userId !== user?._id) { setTyping(data.isTyping); if (data.isTyping) setTimeout(() => setTyping(false), 1800); } };
    socket.on('chat:new', handleMessage);
    socket.on('chat:typing', handleTyping);
    return () => { socket.off('chat:new', handleMessage); socket.off('chat:typing', handleTyping); };
  }, [socket, connected, conversationId, user?._id]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, typing]);

  const send = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !conversationId || sending) return;
    setSending(true); setError(''); setDraft('');
    try {
      if (connected && socket) {
        const result = await new Promise((resolve, reject) => socket.timeout(7000).emit('chat:message', { conversationId, body }, (timeoutError, response) => {
          if (timeoutError) reject(new Error('Chat connection timed out. Try again when it reconnects.'));
          else if (!response?.success) reject(new Error(response?.error || 'Message could not be sent.'));
          else resolve(response.data);
        }));
        setMessages((current) => current.some((item) => item._id === result._id) ? current : [...current, result]);
      } else {
        const result = await api.post(`/conversations/${conversationId}/messages`, { body }).then(unwrap);
        setMessages((current) => [...current, result]);
      }
    } catch (sendError) { setDraft(body); setError(getErrorMessage(sendError)); }
    finally { setSending(false); }
  };

  const updateDraft = (event) => {
    setDraft(event.target.value);
    if (connected && socket && conversationId) socket.emit('chat:typing', { conversationId, isTyping: true });
  };

  return <section className="chat-card"><div className="chat-heading"><div className="chat-heading-icon"><MessageCircle size={18} /></div><div><h3>Conversation</h3><p>Talk with the people working on this report</p></div><span className={`chat-connection ${connected ? 'is-connected' : ''}`}><i />{connected ? 'Live' : 'Offline'}</span></div>
    {error && <Notice>{error}</Notice>}
    <div className="chat-messages">{loading ? <div className="chat-loading"><LoaderCircle className="spin" size={20} /> Loading conversation…</div> : messages.length ? messages.map((message) => {
      const own = (typeof message.senderId === 'object' ? message.senderId?._id : message.senderId)?.toString() === user?._id?.toString();
      return <div key={message._id} className={`chat-message-row ${own ? 'chat-own' : ''}`}><span className="chat-avatar">{(messageText(message) || 'U').slice(0, 1).toUpperCase()}</span><div className="chat-bubble-wrap"><div className="chat-author">{own ? 'You' : messageText(message) || 'Team member'} <time>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><div className="chat-bubble">{message.body}</div></div></div>;
    }) : <EmptyState icon={MessageCircle} title="Start the conversation" description="Send a message to the people following this issue." />}{typing && <div className="chat-typing"><span /><span /><span /> Someone is typing</div>}<div ref={bottomRef} /></div>
    <form className="chat-composer" onSubmit={send}><input value={draft} onChange={updateDraft} placeholder="Write a message…" maxLength={2000} disabled={!conversationId || loading} aria-label="Message" /><span className="chat-limit">{draft.length}/2000</span><button disabled={!draft.trim() || sending || !conversationId} aria-label="Send message">{sending ? <LoaderCircle className="spin" size={17} /> : <ArrowUp size={17} />}</button></form><div className="chat-footnote"><Radio size={12} /> Messages are saved securely with this issue.</div>
  </section>;
}
