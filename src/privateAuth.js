// Client side of the passphrase gate for unlisted pages (/analytics, later the timeline).
// The passphrase is checked by api/auth.py against a Vercel environment variable; this only
// keeps the signed token it hands back. Data endpoints verify that token themselves.
const KEY = 'private_token';

export const getToken = () => {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
};
export const clearToken = () => {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
};
export const authHeaders = () => {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

// Resolves true when the passphrase was accepted (token stored), false when wrong.
export async function login(passphrase) {
  const r = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passphrase }),
  });
  if (r.status === 401) return false;
  if (!r.ok) throw new Error(`auth ${r.status}`);
  const { token } = await r.json();
  try { localStorage.setItem(KEY, token); } catch { /* ignore */ }
  return true;
}
