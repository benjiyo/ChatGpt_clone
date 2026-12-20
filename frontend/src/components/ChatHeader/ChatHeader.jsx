import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  PanelLeftOpen,
  SquarePen,
  Check,
  Microscope,
  Code2,
  LogOut,
  LogIn,
} from 'lucide-react';
import styles from './ChatHeader.module.css';

const MODELS = [
  {
    id: 'auto',
    label: 'Auto (Default)',
    desc: 'Uses server default with automatic fallback',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    desc: 'Fastest with higher free-tier quota',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    desc: 'Balanced everyday responses',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    desc: 'Lightweight fast responses',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    desc: 'Deeper reasoning & analysis',
  },
];

function getInitials(name) {
  if (!name) return 'G';
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase() || '')
    .join('');
}

export default function ChatHeader({
  isSidebarOpen,
  onToggleSidebar,
  onNewChat,
  selectedModel,
  onSelectModel,
  activeMode,
  user,
  onOpenAuth,
  onLogout,
}) {
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const modelWrapRef = useRef(null);
  const userWrapRef = useRef(null);

  useEffect(() => {
    const onDocClick = e => {
      if (modelWrapRef.current && !modelWrapRef.current.contains(e.target)) {
        setModelMenuOpen(false);
      }
      if (userWrapRef.current && !userWrapRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = e => {
      if (e.key === 'Escape') {
        setModelMenuOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const currentModel = MODELS.find(m => m.id === selectedModel) || MODELS[0];

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        {!isSidebarOpen && (
          <div className={styles.collapsedControls}>
            <button
              type='button'
              className={styles.iconBtn}
              aria-label='Open sidebar'
              onClick={onToggleSidebar}
            >
              <PanelLeftOpen size={20} />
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
        )}

        <div className={styles.menuWrap} ref={modelWrapRef}>
          <button
            type='button'
            className={styles.modelBtn}
            aria-expanded={modelMenuOpen}
            aria-haspopup='menu'
            onClick={() => setModelMenuOpen(prev => !prev)}
          >
            <span className={styles.brand}>ChatGPT</span>
            <span className={styles.modelTag}>{currentModel.label}</span>
            <ChevronDown size={16} aria-hidden='true' />
          </button>

          {modelMenuOpen && (
            <div className={styles.dropdown} role='menu' aria-label='Select model'>
              {MODELS.map(model => (
                <button
                  key={model.id}
                  type='button'
                  role='menuitemradio'
                  aria-checked={selectedModel === model.id}
                  className={styles.dropdownItem}
                  onClick={() => {
                    onSelectModel(model.id);
                    setModelMenuOpen(false);
                  }}
                >
                  <div className={styles.dropdownText}>
                    <span className={styles.dropdownTitle}>{model.label}</span>
                    <span className={styles.dropdownDesc}>{model.desc}</span>
                  </div>
                  {selectedModel === model.id && (
                    <Check size={16} className={styles.checkIcon} />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeMode === 'deep_research' && (
          <span className={`${styles.modeBadge} ${styles.researchBadge}`}>
            <Microscope size={14} aria-hidden='true' />
            Deep research
          </span>
        )}
        {activeMode === 'codex' && (
          <span className={`${styles.modeBadge} ${styles.codexBadge}`}>
            <Code2 size={14} aria-hidden='true' />
            Codex
          </span>
        )}
      </div>

      <div className={styles.right} ref={userWrapRef}>
        {user ? (
          <div className={styles.menuWrap}>
            <button
              type='button'
              className={styles.avatarBtn}
              aria-label='Account menu'
              aria-expanded={userMenuOpen}
              aria-haspopup='menu'
              onClick={() => setUserMenuOpen(prev => !prev)}
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className={styles.avatarImg}
                  width={30}
                  height={30}
                  referrerPolicy='no-referrer'
                />
              ) : (
                <span className={styles.avatar}>{getInitials(user.name)}</span>
              )}
            </button>

            {userMenuOpen && (
              <div
                className={`${styles.dropdown} ${styles.userDropdown}`}
                role='menu'
              >
                <div className={styles.userSummary}>
                  <span className={styles.dropdownTitle}>{user.name}</span>
                  <span className={styles.dropdownDesc}>{user.email}</span>
                </div>
                <button
                  type='button'
                  role='menuitem'
                  className={styles.dropdownItem}
                  onClick={() => {
                    setUserMenuOpen(false);
                    onLogout();
                  }}
                >
                  <LogOut size={15} aria-hidden='true' />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type='button'
            className={styles.signInBtn}
            onClick={onOpenAuth}
          >
            <LogIn size={15} aria-hidden='true' />
            <span>Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
