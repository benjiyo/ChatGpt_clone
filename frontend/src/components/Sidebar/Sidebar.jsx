import { useMemo, useState } from 'react';
import {
  SquarePen,
  Search,
  Microscope,
  Code2,
  PanelLeftClose,
  Pencil,
  Trash2,
  Check,
  X,
  LogOut,
  LogIn,
} from 'lucide-react';
import styles from './Sidebar.module.css';

function groupChatsByDate(chats) {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfToday.getDate() - 1);
  const startOf7Days = new Date(startOfToday);
  startOf7Days.setDate(startOfToday.getDate() - 7);

  const groups = {
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Older: [],
  };

  for (const chat of chats) {
    const d = new Date(chat.updatedAt || chat.createdAt);
    if (d >= startOfToday) {
      groups.Today.push(chat);
    } else if (d >= startOfYesterday) {
      groups.Yesterday.push(chat);
    } else if (d >= startOf7Days) {
      groups['Previous 7 days'].push(chat);
    } else {
      groups.Older.push(chat);
    }
  }

  return Object.entries(groups).filter(([, list]) => list.length > 0);
}

function getInitials(name) {
  if (!name) return 'G';
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase() || '')
    .join('');
}

export default function Sidebar({
  isOpen,
  onToggleSidebar,
  chats,
  activeChatId,
  activeMode,
  user,
  onNewChat,
  onSelectChat,
  onOpenSearch,
  onSelectMode,
  onRenameChat,
  onDeleteChat,
  onOpenAuth,
  onLogout,
}) {
  const [editingChatId, setEditingChatId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const groupedChats = useMemo(() => groupChatsByDate(chats), [chats]);

  const startRename = chat => {
    setEditingChatId(chat.id);
    setEditingTitle(chat.title);
  };

  const cancelRename = () => {
    setEditingChatId(null);
    setEditingTitle('');
  };

  const submitRename = async chatId => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      cancelRename();
      return;
    }
    await onRenameChat(chatId, trimmed);
    cancelRename();
  };

  return (
    <>
      {isOpen && (
        <button
          type='button'
          className={styles.mobileBackdrop}
          aria-label='Close sidebar'
          onClick={onToggleSidebar}
        />
      )}

      <aside
        className={`${styles.sidebar} ${isOpen ? styles.open : styles.collapsed}`}
        aria-label='Sidebar'
      >
        <div className={styles.header}>
          <button
            type='button'
            className={styles.iconBtn}
            aria-label='Close sidebar'
            onClick={onToggleSidebar}
          >
            <PanelLeftClose size={20} />
          </button>

          <button
            type='button'
            className={styles.iconBtn}
            aria-label='New chat'
            onClick={() => onNewChat('chat')}
          >
            <SquarePen size={19} />
          </button>
        </div>

        <nav className={styles.nav} aria-label='Primary'>
          <button
            type='button'
            className={`${styles.item} ${activeChatId === null && activeMode === 'chat' ? styles.activeItem : ''}`}
            onClick={() => onNewChat('chat')}
          >
            <SquarePen size={17} aria-hidden='true' />
            <span>New chat</span>
            <span className={styles.shortcut}>Ctrl+Shift+O</span>
          </button>

          <button
            type='button'
            className={styles.item}
            onClick={onOpenSearch}
          >
            <Search size={17} aria-hidden='true' />
            <span>Search chats</span>
            <span className={styles.shortcut}>Ctrl+K</span>
          </button>

          <button
            type='button'
            className={`${styles.item} ${activeMode === 'deep_research' ? styles.activeResearch : ''}`}
            onClick={() => onSelectMode('deep_research')}
          >
            <Microscope size={17} aria-hidden='true' />
            <span>Deep research</span>
          </button>

          <button
            type='button'
            className={`${styles.item} ${activeMode === 'codex' ? styles.activeCodex : ''}`}
            onClick={() => onSelectMode('codex')}
          >
            <Code2 size={17} aria-hidden='true' />
            <span>Codex</span>
          </button>
        </nav>

        <div className={styles.historyContainer}>
          {groupedChats.length === 0 ? (
            <div className={styles.emptyHistory}>
              No chats yet. Start a conversation!
            </div>
          ) : (
            <nav aria-label='Chat history' className={styles.historyNav}>
              {groupedChats.map(([label, items]) => (
                <div key={label} className={styles.historyGroup}>
                  <div className={styles.groupLabel}>{label}</div>
                  <ul className={styles.historyList}>
                    {items.map(chat => (
                      <li key={chat.id}>
                        {editingChatId === chat.id ? (
                          <div className={styles.renameRow}>
                            <input
                              type='text'
                              className={styles.renameInput}
                              value={editingTitle}
                              aria-label='Rename chat title'
                              onChange={e => setEditingTitle(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') submitRename(chat.id);
                                if (e.key === 'Escape') cancelRename();
                              }}
                              autoFocus
                            />
                            <button
                              type='button'
                              className={styles.actionBtn}
                              aria-label='Save chat title'
                              onClick={() => submitRename(chat.id)}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type='button'
                              className={styles.actionBtn}
                              aria-label='Cancel rename'
                              onClick={cancelRename}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <div
                            className={`${styles.chatRow} ${chat.id === activeChatId ? styles.activeChat : ''}`}
                          >
                            <button
                              type='button'
                              className={styles.chatSelectBtn}
                              onClick={() => onSelectChat(chat.id)}
                            >
                              {chat.mode === 'deep_research' && (
                                <Microscope
                                  size={14}
                                  className={styles.modeTagResearch}
                                  aria-hidden='true'
                                />
                              )}
                              {chat.mode === 'codex' && (
                                <Code2
                                  size={14}
                                  className={styles.modeTagCodex}
                                  aria-hidden='true'
                                />
                              )}
                              <span className={styles.chatTitle}>
                                {chat.title}
                              </span>
                            </button>

                            <div className={styles.chatActions}>
                              <button
                                type='button'
                                className={styles.actionBtn}
                                aria-label={`Rename ${chat.title}`}
                                onClick={() => startRename(chat)}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type='button'
                                className={`${styles.actionBtn} ${styles.deleteBtn}`}
                                aria-label={`Delete ${chat.title}`}
                                onClick={() => onDeleteChat(chat.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          )}
        </div>

        <div className={styles.footer}>
          {user ? (
            <div className={styles.userCard}>
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className={styles.avatarImg}
                  width={32}
                  height={32}
                  referrerPolicy='no-referrer'
                />
              ) : (
                <div className={styles.avatar}>{getInitials(user.name)}</div>
              )}
              <div className={styles.userInfo}>
                <span className={styles.userName}>{user.name}</span>
                <span className={styles.userPlan}>{user.email}</span>
              </div>
              <button
                type='button'
                className={styles.iconBtn}
                aria-label='Sign out'
                onClick={onLogout}
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <button
              type='button'
              className={styles.loginBtn}
              onClick={onOpenAuth}
            >
              <LogIn size={16} aria-hidden='true' />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
