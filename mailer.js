// Minimal mailer over Resend's HTTP API. Env: RESEND_API_KEY, MAIL_FROM.
// Without RESEND_API_KEY nothing is sent and the message is logged server-side only.
const API_KEY = process.env.RESEND_API_KEY || '';
const FROM = process.env.MAIL_FROM || 'Pass or Cash <no-reply@passorcash.com>';
const enabled = !!API_KEY;

async function send({ to, subject, text, html, replyTo }) {
  if (!enabled) {
    console.log(JSON.stringify({ event: 'mail-not-sent', reason: 'RESEND_API_KEY missing', to, subject, text }));
    return { sent: false };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) })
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

const REPLY_TO = process.env.MAIL_REPLY_TO || 'codingdonnell@gmail.com';

// Sent once to each new member after their $20 join payment is credited.
async function sendWelcome(to, username, { referralTokens = 0 } = {}) {
  const name = username || 'there';
  const extra = referralTokens > 0 ? ` Because a friend referred you, you also got +${referralTokens} referral tokens.` : '';
  return send({
    to, replyTo: REPLY_TO,
    subject: 'Welcome to Pass or Cash!',
    text: `Hi ${name},\n\nThank you for joining Pass or Cash.\n\nYour membership is active and your 50 join tokens are in your wallet.${extra} A few things to try:\n• Claim your free daily bonus tokens each day\n• Check today's challenges at passorcash.com/challenges for extra tokens\n• Post to your profile and get likes from other players\n\nIf anything looks off or you have ideas, just reply to this email. I read every one.\n\nWelcome aboard,\nDonnell\nAncient Intelligenz LLC\n`,
    html: `<p>Hi ${esc(name)},</p><p>Thank you for joining Pass or Cash.</p><p>Your membership is active and your 50 join tokens are in your wallet.${esc(extra)} A few things to try:</p><ul><li>Claim your free daily bonus tokens each day</li><li>Check today's challenges at <a href="https://passorcash.com/challenges">passorcash.com/challenges</a> for extra tokens</li><li>Post to your profile and get likes from other players</li></ul><p>If anything looks off or you have ideas, just reply to this email. I read every one.</p><p>Welcome aboard,<br>Donnell<br>Ancient Intelligenz LLC</p>`
  });
}

// Sent after a banned account pays to be reinstated.
async function sendWelcomeBack(to, username) {
  const name = username || 'there';
  return send({
    to, replyTo: REPLY_TO,
    subject: 'Your Pass or Cash account is back',
    text: `Hi ${name},\n\nYour Pass or Cash account has been reinstated and your membership is active. As our Terms say, reinstated accounts start from 0 tokens, and earlier balances and pending cash-outs were forfeited.\n\nPlease keep to the Community Guidelines (passorcash.com/guidelines). Another ban may not be reversible.\n\nDonnell\nAncient Intelligenz LLC\n`,
    html: `<p>Hi ${esc(name)},</p><p>Your Pass or Cash account has been reinstated and your membership is active. As our Terms say, reinstated accounts start from 0 tokens, and earlier balances and pending cash-outs were forfeited.</p><p>Please keep to the <a href="https://passorcash.com/guidelines">Community Guidelines</a>. Another ban may not be reversible.</p><p>Donnell<br>Ancient Intelligenz LLC</p>`
  });
}

module.exports = { enabled, send, sendPasswordReset, sendWelcome, sendWelcomeBack };
