import { useEffect, useId, useRef, useState } from 'react';
import {
  Search,
  X,
  MessageSquare,
  Microscope,
  Code2,
  SquarePen,
} from 'lucide-react';
import { api } from '../../utils/api';
import styles from './SearchChatsDialog.module.css';

function ModeIcon({ mode }) {
  if (mode === 'deep_research') return <Microscope size={16} />;
  if (mode === 'codex') return <Code2 size={16} />;
  return <MessageSquare size={16} />;
}

export default function SearchChatsDialog({
  isOpen,
  onClose,
  onSelectChat,
  onNewChat,
}) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const titleId = useId();
  const inputId = useId();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      setQuery('');
      dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const outside = e => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = e => {
      pressedOutside = outside(e);
    };
    const onPointerUp = e => {
      if (pressedOutside && outside(e)) dialog.close();
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const res = await api.get('/chat/chats', {
          params: query.trim() ? { q: query.trim() } : {},
        });
        if (!cancelled && res.data?.success) {
          setResults(res.data.data.chats || []);
        }
      } catch (err) {
        console.error('Failed to search chats:', err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      closedby='any'
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className={styles.container}>
        <h1 id={titleId} className={styles.srOnly}>
          Search chats
        </h1>

        <search className={styles.searchBar}>
          <Search size={18} className={styles.searchIcon} aria-hidden='true' />
          <label htmlFor={inputId} className={styles.srOnly}>
            Search chat titles and messages
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type='search'
            className={styles.input}
            placeholder='Search chats...'
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoFocus
          />
          <button
            type='button'
            className={styles.closeBtn}
            aria-label='Close search'
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </search>

        <div className={styles.body}>
          <button
            type='button'
            className={styles.newChatRow}
            onClick={() => {
              onNewChat();
              onClose();
            }}
          >
            <SquarePen size={16} aria-hidden='true' />
            <span>New chat</span>
          </button>

          <div className={styles.sectionLabel}>
            {query.trim() ? 'Matching chats' : 'Recent chats'}
          </div>

          {isLoading ? (
            <div className={styles.empty}>Searching...</div>
          ) : results.length === 0 ? (
            <div className={styles.empty}>
              {query.trim()
                ? `No chats found matching "${query.trim()}"`
                : 'No saved chats yet.'}
            </div>
          ) : (
            <ul className={styles.list}>
              {results.map(chat => (
                <li key={chat.id}>
                  <button
                    type='button'
                    className={styles.resultBtn}
                    onClick={() => {
                      onSelectChat(chat.id);
                      onClose();
                    }}
                  >
                    <span className={styles.resultIcon} aria-hidden='true'>
                      <ModeIcon mode={chat.mode} />
                    </span>
                    <span className={styles.resultText}>
                      <span className={styles.resultTitle}>{chat.title}</span>
                      {chat.snippet && (
                        <span className={styles.resultSnippet}>
                          {chat.snippet}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
