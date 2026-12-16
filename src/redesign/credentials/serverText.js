// The server's own `error` text, kept for QA only (the claim record and the dev log; never shown in
// the UI). Cut to 200 characters; anything that looks like a key, a signature, a token or an
// address is replaced first. null when there is no text.
export const serverTextOf = value => {
  const raw = typeof value === 'string' ? value : value && typeof value === 'object' && typeof value.message === 'string' ? value.message : null;
  if (!raw) return null;
  const text = raw
    .replace(/\b(bearer|token|secret|signature|key|authorization)\b\s*[:=]?\s*\S+/gi, '$1 [hidden]')
    .replace(/\b0x[0-9a-f]{8,}\b/gi, '[hidden]')
    .replace(/[A-Za-z0-9+/=_-]{24,}/g, '[hidden]')
    .replace(/\b[iR][1-9A-HJ-NP-Za-km-z]{25,34}\b/g, '[hidden]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return text || null;
};
