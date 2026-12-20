import { useState } from 'react';
import {
  User,
  Bot,
  Copy,
  Check,
  RotateCcw,
  Microscope,
  ExternalLink,
  Search,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import styles from './ChatMessage.module.css';

function CodeBlock({ inline, className, children, ...props }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const codeText = String(children).replace(/\n$/, '');
  const isBlock = !inline && (match || codeText.includes('\n'));

  if (!isBlock) {
    return (
      <code className={styles.inlineCode} {...props}>
        {children}
      </code>
    );
  }

  const language = match?.[1] || 'text';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className={styles.codeBlockWrap}>
      <div className={styles.codeBlockHeader}>
        <span className={styles.codeLang}>{language}</span>
        <button
          type='button'
          className={styles.copyCodeBtn}
          onClick={handleCopy}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? 'Copied' : 'Copy code'}</span>
        </button>
      </div>
      <SyntaxHighlighter
        style={vscDarkPlus}
        language={language}
        PreTag='div'
        customStyle={{
          margin: 0,
          borderRadius: '0 0 10px 10px',
          background: '#0d0d0d',
          fontSize: '13.5px',
        }}
      >
        {codeText}
      </SyntaxHighlighter>
    </div>
  );
}

export default function ChatMessage({
  role,
  content,
  mode,
  sources,
  userAvatarUrl,
  userName,
  isLastAssistant,
  isStreaming,
  onRegenerate,
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const hasSources =
    sources &&
    ((sources.links && sources.links.length > 0) ||
      (sources.queries && sources.queries.length > 0) ||
      (sources.plan && sources.plan.length > 0));

  return (
    <div className={`${styles.message} ${styles[role]}`}>
      <div className={`${styles.avatar} ${styles[role]}`}>
        {role === 'user' ? (
          userAvatarUrl ? (
            <img
              src={userAvatarUrl}
              alt={userName || 'You'}
              className={styles.avatarImg}
              width={30}
              height={30}
              referrerPolicy='no-referrer'
            />
          ) : (
            <User size={17} color='white' />
          )
        ) : (
          <Bot size={17} color='white' />
        )}
      </div>

      <div className={styles.contentWrap}>
        {role === 'assistant' && mode === 'deep_research' && (
          <div className={styles.modeBanner}>
            <Microscope size={13} aria-hidden='true' />
            <span>Deep Research Report</span>
          </div>
        )}

        <div className={styles.content}>
          {role === 'user' ? (
            content
          ) : (
            <div className={styles.markdownBody}>
              <ReactMarkdown components={{ code: CodeBlock }}>
                {content}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {role === 'assistant' && hasSources && (
          <details className={styles.sourcesBox}>
            <summary className={styles.sourcesSummary}>
              <Search size={14} aria-hidden='true' />
              <span>
                Research details &amp; sources (
                {sources.links?.length || 0} cited)
              </span>
            </summary>

            <div className={styles.sourcesBody}>
              {sources.plan?.length > 0 && (
                <div className={styles.sourcesSection}>
                  <div className={styles.sourcesHeading}>Research steps</div>
                  <ul className={styles.sourcesList}>
                    {sources.plan.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}

              {sources.queries?.length > 0 && (
                <div className={styles.sourcesSection}>
                  <div className={styles.sourcesHeading}>Search queries</div>
                  <div className={styles.queryChips}>
                    {sources.queries.map((q, idx) => (
                      <span key={idx} className={styles.queryChip}>
                        {q}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {sources.links?.length > 0 && (
                <div className={styles.sourcesSection}>
                  <div className={styles.sourcesHeading}>Web sources</div>
                  <ul className={styles.linksList}>
                    {sources.links.map((link, idx) => (
                      <li key={idx}>
                        <a
                          href={link.url}
                          target='_blank'
                          rel='noopener noreferrer'
                          className={styles.sourceLink}
                        >
                          <span>{link.title}</span>
                          <ExternalLink size={12} aria-hidden='true' />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        )}

        {role === 'assistant' && !isStreaming && content && (
          <div className={styles.actions}>
            <button
              type='button'
              className={styles.actionBtn}
              aria-label='Copy response'
              onClick={handleCopyMessage}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {isLastAssistant && onRegenerate && (
              <button
                type='button'
                className={styles.actionBtn}
                aria-label='Regenerate response'
                onClick={onRegenerate}
              >
                <RotateCcw size={14} />
                <span>Regenerate</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
