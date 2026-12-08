// The one redaction used by the container log (lib/diagnostics.mjs) and the error reporting (lib/error-reporting.mjs).

const SECRET_NAME = /(KEY|SECRET|TOKEN|PASSWORD|PASS|JWT|CREDENTIAL)/i;
const text = (value, limit) => String(value ?? '').slice(0, limit);

// Secrets are removed three ways: the exact value of any secret-looking setting, anything shaped like a token or key, and
// short digit runs (an authenticator code, a one-time password).
export function redact(value, env = process.env, limit = 400) {
  let out = text(value, limit * 4);
  for (const [name, secret] of Object.entries(env)) if (SECRET_NAME.test(name) && typeof secret === 'string' && secret.length >= 6) out = out.split(secret).join('[redacted]');
  return out
    .replace(/eyJ[\w-]{6,}\.[\w-]{6,}\.?[\w-]*/g, '[redacted]')
    .replace(/(bearer\s+)\S+/gi, '$1[redacted]')
    .replace(/[A-Za-z0-9_+=-]{32,}/g, '[redacted]')
    .replace(/\b\d{6,8}\b/g, '[digits]')
    .slice(0, limit);
}
