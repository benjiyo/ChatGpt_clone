import { Bot, Microscope, Code2, Sparkles } from 'lucide-react';
import ChatMessage from '../ChatMessage/ChatMessage';
import styles from './MessageList.module.css';

const STARTER_PROMPTS = {
  chat: [
    'Explain how OAuth 2.0 and JWT authentication work together',
    'Create a 4-week study roadmap for mastering system design',
    'Compare PostgreSQL vs MySQL for a high-write SaaS app',
    'Summarize the key differences between REST, GraphQL, and gRPC',
  ],
  deep_research: [
    'Compare the latest open-weight LLMs for local coding in 2026',
    'Analyze the economics and scalability of serverless Postgres vs MySQL',
    'Deep dive into WebGPU adoption and browser compatibility',
    'What are the top AI agent frameworks and when should teams pick each?',
  ],
  codex: [
    'Write a thread-safe rate limiter middleware in Node.js Express',
    'Design a responsive React accessible modal dialog hook',
    'Optimize a slow SQL query with composite indexes and EXPLAIN',
    'Refactor an async retry helper with exponential backoff and AbortSignal',
  ],
};

export default function MessageList({
  conversations,
  isLoading,
  loadingStatus,
  activeMode,
  user,
  messagesEndRef,
  onSelectStarter,
  onRegenerate,
}) {
  const lastAssistantId = [...conversations]
    .reverse()
    .find(m => m.role === 'assistant')?.id;

  const emptyHeading =
    activeMode === 'deep_research'
      ? 'What would you like to research?'
      : activeMode === 'codex'
        ? 'What are we building today?'
        : 'What are you working on?';

  const starters = STARTER_PROMPTS[activeMode] || STARTER_PROMPTS.chat;

  return (
    <div className={styles.messages}>
      {conversations.length === 0 ? (
        <div className={styles.emptyWrap}>
          <div className={styles.emptyIcon} aria-hidden='true'>
            {activeMode === 'deep_research' ? (
              <Microscope size={26} />
            ) : activeMode === 'codex' ? (
              <Code2 size={26} />
            ) : (
              <Sparkles size={26} />
            )}
          </div>
          <h1 className={styles.empty}>{emptyHeading}</h1>
          <div className={styles.startersGrid}>
            {starters.map(prompt => (
              <button
                key={prompt}
                type='button'
                className={styles.starterCard}
                onClick={() => onSelectStarter(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      ) : (
        conversations.map(msg => (
          <ChatMessage
            key={msg.id}
            role={msg.role}
            content={msg.content}
            mode={msg.mode}
            sources={msg.sources}
            userAvatarUrl={user?.avatarUrl}
            userName={user?.name}
            isLastAssistant={msg.id === lastAssistantId}
            isStreaming={Boolean(msg.isStreaming)}
            onRegenerate={onRegenerate}
          />
        ))
      )}

      {isLoading && !conversations.some(m => m.isStreaming) && (
        <div className={styles.loadingContainer}>
          <div className={styles.loadingAvatar}>
            <Bot size={18} color='white' />
          </div>
          <div className={styles.loading}>
            <div className={styles.dots}>
              <div className={styles.loadingDot}></div>
              <div className={styles.loadingDot}></div>
              <div className={styles.loadingDot}></div>
            </div>
            {loadingStatus && (
              <span className={styles.loadingText}>{loadingStatus}</span>
            )}
          </div>
        </div>
      )}
      <div ref={messagesEndRef} />
    </div>
  );
}
