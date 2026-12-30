// Minimal mailer over Resend's HTTP API. Env: RESEND_API_KEY, MAIL_FROM.
// Without RESEND_API_KEY nothing is sent and the message is logged server-side only.
const API_KEY = process.env.RESEND_API_KEY || '';
const FROM = process.env.MAIL_FROM || 'Pass or Cash <no-reply@passorcash.com>';
const enabled = !!API_KEY;

async function send({ to, subject, text, html }) {
  if (!enabled) {
    console.log(JSON.stringify({ event: 'mail-not-sent', reason: 'RESEND_API_KEY missing', to, subject, text }));
    return { sent: false };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('Resend error', res.status, body.slice(0, 300));
    return { sent: false };
  }
  return { sent: true };
}

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function sendPasswordReset(to, username, link) {
  return send({
    to,
    subject: 'Reset your Pass or Cash password',
    text: `Hi ${username},\n\nSomeone asked to reset the password for your Pass or Cash account. Use this link within 1 hour:\n\n${link}\n\nIf this wasn't you, ignore this email. Your password stays the same.\n`,
    html: `<p>Hi ${esc(username)},</p><p>Someone asked to reset the password for your Pass or Cash account. This link works once, for 1 hour:</p><p><a href="${esc(link)}">Reset my password</a></p><p>If this wasn't you, ignore this email. Your password stays the same.</p>`
  });
}

module.exports = { enabled, send, sendPasswordReset };
