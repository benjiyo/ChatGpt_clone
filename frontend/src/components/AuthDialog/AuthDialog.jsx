import { useEffect, useId, useRef, useState } from 'react';
import { X, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../../utils/api';
import styles from './AuthDialog.module.css';

let gsiScriptPromise = null;

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Failed to load Google Sign-In script.'));
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

export default function AuthDialog({ isOpen, googleClientId, onClose, onLoginSuccess }) {
  const dialogRef = useRef(null);
  const googleBtnRef = useRef(null);
  const titleId = useId();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      setError('');
      dialog.showModal();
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
    if (!isOpen || !googleClientId) return;
    let cancelled = false;

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) {
          return;
        }

        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: async response => {
            if (!response?.credential) {
              setError('Google did not return a valid credential.');
              return;
            }
            setIsSubmitting(true);
            setError('');
            try {
              const res = await api.post('/auth/google', {
                credential: response.credential,
              });
              if (res.data?.success) {
                onLoginSuccess(res.data.data);
                onClose();
              }
            } catch (err) {
              setError(
                err.response?.data?.message ||
                  'Failed to sign in with Google.',
              );
            } finally {
              setIsSubmitting(false);
            }
          },
        });

        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 310,
        });
      })
      .catch(err => {
        if (!cancelled) setError(err.message);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, googleClientId, onClose, onLoginSuccess]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      closedby='any'
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className={styles.panel}>
        <button
          type='button'
          className={styles.closeBtn}
          aria-label='Close sign in dialog'
          onClick={onClose}
          autoFocus
        >
          <X size={18} />
        </button>

        <div className={styles.badge}>
          <Sparkles size={20} />
        </div>

        <h1 id={titleId} className={styles.title}>
          Welcome back
        </h1>
        <p className={styles.subtitle}>
          Sign in with your Google account to sync your chats, Deep Research
          reports, and history across devices.
        </p>

        {error && (
          <div role='alert' className={styles.error}>
            {error}
          </div>
        )}

        {googleClientId ? (
          <div className={styles.googleWrap}>
            <div ref={googleBtnRef} className={styles.googleBtnSlot} />
            {isSubmitting && (
              <p className={styles.statusText}>Signing you in...</p>
            )}
          </div>
        ) : (
          <div className={styles.setupNotice}>
            <ShieldCheck size={18} />
            <div>
              <strong>Google OAuth not configured yet</strong>
              <p>
                Set <code>GOOGLE_CLIENT_ID</code> in your backend environment
                variables (with your site origin added to Authorized JavaScript
                origins in Google Cloud Console) to enable Google Sign-In.
              </p>
            </div>
          </div>
        )}

        <button
          type='button'
          className={styles.guestBtn}
          onClick={onClose}
        >
          Continue as guest
        </button>
      </div>
    </dialog>
  );
}
