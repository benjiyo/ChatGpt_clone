import { useCallback, useEffect, useRef, useState } from 'react';
import Sidebar from './components/Sidebar/Sidebar';
import ChatHeader from './components/ChatHeader/ChatHeader';
import MessageList from './components/MessageList/MessageList';
import ChatInput from './components/ChatInput/ChatInput';
import AuthDialog from './components/AuthDialog/AuthDialog';
import SearchChatsDialog from './components/SearchChatsDialog/SearchChatsDialog';
import {
  api,
  clearAuthSession,
  getStoredToken,
  getStoredUser,
  saveAuthSession,
  streamPost,
} from './utils/api';
import './App.css';

function App() {
  const [user, setUser] = useState(() => getStoredUser());
  const [googleClientId, setGoogleClientId] = useState(
    () => import.meta.env.VITE_GOOGLE_CLIENT_ID || null,
  );
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeMode, setActiveMode] = useState('chat');
  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash');

  const [isLoading, setIsLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 768,
  );
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversations, isLoading, loadingStatus]);

  const loadChats = useCallback(async () => {
    try {
      const res = await api.get('/chat/chats');
      if (res.data?.success) {
        setChats(res.data.data.chats || []);
      }
    } catch (err) {
      if (err.response?.status === 401) {
        clearAuthSession();
        setUser(null);
      }
      console.error('Error loading chats:', err);
    }
  }, []);

  // Load auth config and verify any stored session on mount
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const cfgRes = await api.get('/auth/config');
        if (!cancelled && cfgRes.data?.data?.googleClientId) {
          setGoogleClientId(cfgRes.data.data.googleClientId);
        }
      } catch {
        // Ignore config fetch failure
      }

      if (getStoredToken()) {
        try {
          const meRes = await api.get('/auth/me');
          if (!cancelled && meRes.data?.data?.user) {
            setUser(meRes.data.data.user);
          }
        } catch {
          clearAuthSession();
          if (!cancelled) setUser(null);
        }
      }

      if (!cancelled) {
        await loadChats();
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadChats]);

  const handleNewChat = useCallback((mode = 'chat') => {
    abortControllerRef.current?.abort();
    setActiveChatId(null);
    setConversations([]);
    setActiveMode(mode);
    setIsLoading(false);
    setLoadingStatus('');
  }, []);

  // Global keyboard shortcuts: Ctrl/Cmd+K (Search chats), Ctrl/Cmd+Shift+O (New chat)
  useEffect(() => {
    const onKeyDown = e => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleNewChat('chat');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat]);

  const handleSelectChat = async chatId => {
    abortControllerRef.current?.abort();
    setIsLoading(false);
    setLoadingStatus('');
    try {
      const res = await api.get(`/chat/chats/${chatId}`);
      if (res.data?.success) {
        const { chat, messages } = res.data.data;
        setActiveChatId(chat.id);
        setActiveMode(chat.mode || 'chat');
        setConversations(messages || []);
      }
    } catch (err) {
      console.error('Error opening chat:', err);
    }
  };

  const handleRenameChat = async (chatId, title) => {
    try {
      const res = await api.patch(`/chat/chats/${chatId}`, { title });
      if (res.data?.success) {
        const updated = res.data.data.chat;
        setChats(prev => prev.map(c => (c.id === chatId ? updated : c)));
      }
    } catch (err) {
      console.error('Failed to rename chat:', err);
    }
  };

  const handleDeleteChat = async chatId => {
    try {
      await api.delete(`/chat/chats/${chatId}`);
      setChats(prev => prev.filter(c => c.id !== chatId));
      if (activeChatId === chatId) {
        handleNewChat('chat');
      }
    } catch (err) {
      console.error('Failed to delete chat:', err);
    }
  };

  const handleLoginSuccess = async ({ token, user: loggedInUser }) => {
    saveAuthSession(token, loggedInUser);
    setUser(loggedInUser);
    setActiveChatId(null);
    setConversations([]);
    try {
      const res = await api.get('/chat/chats');
      if (res.data?.success) {
        setChats(res.data.data.chats || []);
      }
    } catch (err) {
      console.error('Failed to load user chats:', err);
    }
  };

  const handleLogout = async () => {
    clearAuthSession();
    setUser(null);
    setActiveChatId(null);
    setConversations([]);
    try {
      const res = await api.get('/chat/chats');
      if (res.data?.success) {
        setChats(res.data.data.chats || []);
      }
    } catch {
      setChats([]);
    }
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
    setLoadingStatus('');
    setConversations(prev =>
      prev.map(m => (m.isStreaming ? { ...m, isStreaming: false } : m)),
    );
  };

  const handleSendMessage = async question => {
    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-assistant-${Date.now()}`;

    setConversations(prev => [
      ...prev,
      { id: tempUserId, role: 'user', content: question, mode: activeMode },
    ]);
    setIsLoading(true);
    setLoadingStatus(
      activeMode === 'deep_research'
        ? 'Starting Deep Research...'
        : 'Thinking...',
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let streamPath = activeChatId
      ? `/chat/chats/${activeChatId}/messages/stream`
      : '/chat/messages/stream';

    let hasCreatedStreamBubble = false;

    try {
      await streamPost(
        streamPath,
        {
          chatId: activeChatId,
          question,
          mode: activeMode,
          model: selectedModel,
        },
        {
          signal: controller.signal,
          onEvent: event => {
            if (event.type === 'init') {
              if (event.chat) {
                setActiveChatId(event.chat.id);
                setChats(prev => {
                  const exists = prev.some(c => c.id === event.chat.id);
                  return exists
                    ? prev.map(c => (c.id === event.chat.id ? event.chat : c))
                    : [event.chat, ...prev];
                });
              }
              if (event.userConversation) {
                setConversations(prev =>
                  prev.map(m =>
                    m.id === tempUserId ? event.userConversation : m,
                  ),
                );
              }
            } else if (event.type === 'status') {
              setLoadingStatus(event.status || '');
            } else if (event.type === 'delta') {
              if (!hasCreatedStreamBubble) {
                hasCreatedStreamBubble = true;
                setLoadingStatus('');
                setConversations(prev => [
                  ...prev,
                  {
                    id: tempAssistantId,
                    role: 'assistant',
                    content: event.delta || '',
                    mode: activeMode,
                    isStreaming: true,
                  },
                ]);
              } else {
                setConversations(prev =>
                  prev.map(m =>
                    m.id === tempAssistantId
                      ? { ...m, content: `${m.content}${event.delta || ''}` }
                      : m,
                  ),
                );
              }
            } else if (event.type === 'done') {
              if (event.chat) {
                setActiveChatId(event.chat.id);
                setChats(prev => [
                  event.chat,
                  ...prev.filter(c => c.id !== event.chat.id),
                ]);
              }
              if (event.assistantConversation) {
                setConversations(prev => {
                  const hasTemp = prev.some(m => m.id === tempAssistantId);
                  if (hasTemp) {
                    return prev.map(m =>
                      m.id === tempAssistantId
                        ? event.assistantConversation
                        : m,
                    );
                  }
                  return [...prev, event.assistantConversation];
                });
              }
            } else if (event.type === 'error') {
              throw new Error(
                event.message || 'There was an error generating a response.',
              );
            }
          },
        },
      );
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('Error streaming conversation:', error);
      setConversations(prev => [
        ...prev.filter(m => m.id !== tempAssistantId),
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content:
            error.message || 'There was an error generating a response.',
          mode: activeMode,
        },
      ]);
    } finally {
      abortControllerRef.current = null;
      setIsLoading(false);
      setLoadingStatus('');
    }
  };

  const handleRegenerate = async () => {
    if (!activeChatId || isLoading) return;

    const tempAssistantId = `temp-regen-${Date.now()}`;
    setConversations(prev => {
      const copy = [...prev];
      if (copy.length > 0 && copy[copy.length - 1].role === 'assistant') {
        copy.pop();
      }
      return copy;
    });

    setIsLoading(true);
    setLoadingStatus(
      activeMode === 'deep_research'
        ? 'Re-running Deep Research...'
        : 'Regenerating...',
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let hasCreatedStreamBubble = false;

    try {
      await streamPost(
        `/chat/chats/${activeChatId}/regenerate`,
        { mode: activeMode, model: selectedModel },
        {
          signal: controller.signal,
          onEvent: event => {
            if (event.type === 'status') {
              setLoadingStatus(event.status || '');
            } else if (event.type === 'delta') {
              if (!hasCreatedStreamBubble) {
                hasCreatedStreamBubble = true;
                setLoadingStatus('');
                setConversations(prev => [
                  ...prev,
                  {
                    id: tempAssistantId,
                    role: 'assistant',
                    content: event.delta || '',
                    mode: activeMode,
                    isStreaming: true,
                  },
                ]);
              } else {
                setConversations(prev =>
                  prev.map(m =>
                    m.id === tempAssistantId
                      ? { ...m, content: `${m.content}${event.delta || ''}` }
                      : m,
                  ),
                );
              }
            } else if (event.type === 'done') {
              if (event.chat) {
                setChats(prev => [
                  event.chat,
                  ...prev.filter(c => c.id !== event.chat.id),
                ]);
              }
              if (event.assistantConversation) {
                setConversations(prev => {
                  const hasTemp = prev.some(m => m.id === tempAssistantId);
                  if (hasTemp) {
                    return prev.map(m =>
                      m.id === tempAssistantId
                        ? event.assistantConversation
                        : m,
                    );
                  }
                  return [...prev, event.assistantConversation];
                });
              }
            } else if (event.type === 'error') {
              throw new Error(event.message || 'Failed to regenerate.');
            }
          },
        },
      );
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('Regenerate error:', error);
      setConversations(prev => [
        ...prev.filter(m => m.id !== tempAssistantId),
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: error.message || 'Failed to regenerate response.',
          mode: activeMode,
        },
      ]);
    } finally {
      abortControllerRef.current = null;
      setIsLoading(false);
      setLoadingStatus('');
    }
  };

  const handleSelectModeFromSidebar = mode => {
    if (activeChatId !== null && conversations.length > 0) {
      handleNewChat(mode);
    } else {
      setActiveMode(prev => (prev === mode ? 'chat' : mode));
    }
  };

  return (
    <div className='app'>
      <Sidebar
        isOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
        chats={chats}
        activeChatId={activeChatId}
        activeMode={activeMode}
        user={user}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onOpenSearch={() => setIsSearchOpen(true)}
        onSelectMode={handleSelectModeFromSidebar}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
      />

      <main className='chat'>
        <ChatHeader
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
          onNewChat={handleNewChat}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          activeMode={activeMode}
          user={user}
          onOpenAuth={() => setIsAuthOpen(true)}
          onLogout={handleLogout}
        />

        <MessageList
          conversations={conversations}
          isLoading={isLoading}
          loadingStatus={loadingStatus}
          activeMode={activeMode}
          user={user}
          messagesEndRef={messagesEndRef}
          onSelectStarter={handleSendMessage}
          onRegenerate={handleRegenerate}
        />

        <ChatInput
          handleSendMessage={handleSendMessage}
          onStopGenerating={handleStopGenerating}
          isLoading={isLoading}
          activeMode={activeMode}
          onToggleMode={setActiveMode}
        />
      </main>

      <AuthDialog
        isOpen={isAuthOpen}
        googleClientId={googleClientId}
        onClose={() => setIsAuthOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      <SearchChatsDialog
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onSelectChat={handleSelectChat}
        onNewChat={() => handleNewChat('chat')}
      />
    </div>
  );
}

export default App;
