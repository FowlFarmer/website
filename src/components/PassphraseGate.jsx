import React, { useEffect, useState } from 'react';
import { getToken, login } from '../privateAuth.js';

// Wraps an unlisted page: asks for the passphrase until a token is stored. `children` is a
// function of onDenied(), which the page calls when the API answers 401 (expired or rotated).
export default function PassphraseGate({ children }) {
  const [authed, setAuthed] = useState(() => !!getToken());
  const [value, setValue] = useState('');
  const [state, setState] = useState('idle'); // idle | busy | wrong | error

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  if (authed) return children(() => setAuthed(false));

  const submit = async (event) => {
    event.preventDefault();
    setState('busy');
    try {
      if (await login(value)) setAuthed(true);
      else setState('wrong');
    } catch {
      setState('error');
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#14161a', color: '#e8e8ea', font: '16px system-ui, sans-serif' }}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 'min(320px, 86vw)' }}>
        <input
          type="password" autoFocus autoComplete="current-password" aria-label="Passphrase" placeholder="Passphrase"
          value={value} onChange={(e) => { setValue(e.target.value); setState('idle'); }}
          style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #3a3f48', background: '#1d2026', color: 'inherit', font: 'inherit' }}
        />
        <button type="submit" disabled={state === 'busy' || !value}
          style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #3a3f48', background: '#262a31', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
          {state === 'busy' ? 'Checking…' : 'Enter'}
        </button>
        <div role="alert" style={{ minHeight: '1.2em', color: '#ff6b6b', fontSize: 14 }}>
          {state === 'wrong' && 'Wrong passphrase.'}
          {state === 'error' && "Couldn't check it. Try again."}
        </div>
      </form>
    </div>
  );
}
