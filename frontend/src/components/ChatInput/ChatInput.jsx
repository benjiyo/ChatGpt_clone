import { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Mic,
  MicOff,
  ArrowUp,
  Square,
  Microscope,
  Code2,
  FileText,
  X,
} from 'lucide-react';
import styles from './ChatInput.module.css';

const MAX_FILE_BYTES = 100 * 1024;

export default function ChatInput({
  handleSendMessage,
  onStopGenerating,
  isLoading,
  activeMode,
  onToggleMode,
}) {
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [isListening, setIsListening] = useState(false);

  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const submitPrompt = () => {
    const trimmed = input.trim();
    if ((!trimmed && !attachment) || isLoading) return;

    const finalQuestion = attachment
      ? `${trimmed ? `${trimmed}\n\n` : ''}Attached file (${attachment.name}):\n\`\`\`\n${attachment.content}\n\`\`\``
      : trimmed;

    handleSendMessage(finalQuestion);
    setInput('');
    setAttachment(null);
  };

  const handleSubmit = e => {
    e.preventDefault();
    submitPrompt();
  };

  const handleKeyDown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  };

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_FILE_BYTES) {
      alert('Please attach a text/code file smaller than 100 KB.');
      return;
    }

    const content = await file.text();
    setAttachment({ name: file.name, content });
    textareaRef.current?.focus();
  };

  const toggleVoiceInput = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Voice dictation is not supported in this browser.');
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.onresult = event => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(prev => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const placeholder =
    activeMode === 'deep_research'
      ? 'Ask a topic for Deep Research...'
      : activeMode === 'codex'
        ? 'Ask Codex to write, review, or debug code...'
        : 'Ask anything';

  return (
    <div className={styles.container}>
      <form className={styles.form} onSubmit={handleSubmit}>
        {attachment && (
          <div className={styles.attachmentRow}>
            <div className={styles.attachmentChip}>
              <FileText size={14} aria-hidden='true' />
              <span>{attachment.name}</span>
              <button
                type='button'
                className={styles.removeAttachmentBtn}
                aria-label={`Remove ${attachment.name}`}
                onClick={() => setAttachment(null)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          className={styles.textarea}
          placeholder={placeholder}
          aria-label={placeholder}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isLoading}
        />

        <div className={styles.toolbar}>
          <div className={styles.toolsLeft}>
            <input
              ref={fileInputRef}
              type='file'
              hidden
              accept='.txt,.md,.json,.js,.jsx,.ts,.tsx,.py,.css,.html,.sql,.csv,.yml,.yaml,.log'
              onChange={handleFileChange}
            />
            <button
              type='button'
              className={styles.iconBtn}
              aria-label='Attach text or code file'
              disabled={isLoading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Plus size={19} />
            </button>

            <button
              type='button'
              className={`${styles.modePill} ${activeMode === 'deep_research' ? styles.researchActive : ''}`}
              aria-pressed={activeMode === 'deep_research'}
              disabled={isLoading}
              onClick={() =>
                onToggleMode(
                  activeMode === 'deep_research' ? 'chat' : 'deep_research',
                )
              }
            >
              <Microscope size={15} aria-hidden='true' />
              <span>Deep research</span>
            </button>

            <button
              type='button'
              className={`${styles.modePill} ${activeMode === 'codex' ? styles.codexActive : ''}`}
              aria-pressed={activeMode === 'codex'}
              disabled={isLoading}
              onClick={() =>
                onToggleMode(activeMode === 'codex' ? 'chat' : 'codex')
              }
            >
              <Code2 size={15} aria-hidden='true' />
              <span>Codex</span>
            </button>
          </div>

          <div className={styles.toolsRight}>
            <button
              type='button'
              className={`${styles.iconBtn} ${isListening ? styles.listening : ''}`}
              aria-label={isListening ? 'Stop voice input' : 'Voice dictation'}
              disabled={isLoading}
              onClick={toggleVoiceInput}
            >
              {isListening ? <MicOff size={18} /> : <Mic size={18} />}
            </button>

            {isLoading ? (
              <button
                type='button'
                className={styles.stopBtn}
                aria-label='Stop generating'
                onClick={onStopGenerating}
              >
                <Square size={14} fill='currentColor' />
              </button>
            ) : (
              <button
                type='submit'
                className={styles.submitBtn}
                aria-label='Send message'
                disabled={!input.trim() && !attachment}
              >
                <ArrowUp size={18} />
              </button>
            )}
          </div>
        </div>
      </form>
      <p className={styles.disclaimer}>
        ChatGPT Clone can make mistakes. Verify important information.
      </p>
    </div>
  );
}
