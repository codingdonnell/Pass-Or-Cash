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

const REPLY_TO = 'support@passorcash.com'; // public support inbox (lifecycle emails reply here)

// Sent once to each new member after their $10 join payment is credited.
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
    text: `Hi ${name},\n\nYour Pass or Cash account has been reinstated and your membership is active. As our Terms say, reinstated accounts start from 0 tokens, and earlier balances were forfeited.\n\nPlease keep to the Community Guidelines (passorcash.com/guidelines). Another ban may not be reversible.\n\nDonnell\nAncient Intelligenz LLC\n`,
    html: `<p>Hi ${esc(name)},</p><p>Your Pass or Cash account has been reinstated and your membership is active. As our Terms say, reinstated accounts start from 0 tokens, and earlier balances were forfeited.</p><p>Please keep to the <a href="https://passorcash.com/guidelines">Community Guidelines</a>. Another ban may not be reversible.</p><p>Donnell<br>Ancient Intelligenz LLC</p>`
  });
}

// ---------- Membership + safety emails (compliance, 2026-12-31) ----------
// Every function goes through module.exports.send so tests (and a future provider) can swap the transport.
const SITE = (process.env.PUBLIC_URL || 'https://passorcash.com').replace(/\/+$/, '');
const CANCEL_LINK = `${SITE}/?account=cancel`;
const APPEAL_LINK = `${SITE}/?account=strikes`;
const FOOTER = `\n--\nAncient Intelligenz LLC · 431 W Thomas Street, Danville, VA 24540, United States\nSupport, advertising & business inquiries: ${REPLY_TO} · Phone: (434) 347-9316\n`;
const usd = (c) => `$${(c / 100).toFixed(2)}`;
const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
const htmlOf = (text) => text.split('\n\n').map((p) => `<p>${esc(p).replace(/\n/g, '<br>').replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join('');
const mail = (to, subject, text) => module.exports.send({ to, replyTo: REPLY_TO, subject, text: text + FOOTER, html: htmlOf(text + FOOTER) });

// Sent when a membership (the $10 join or the $40 reinstatement) is paid. Terms, renewal date and cancel steps (Visa,
// Mastercard, Va. Code §59.1-207.46(A)(3)).
async function sendMembershipConfirmation(to, username, { kind = 'join', chargedCents = 1000, firstChargeAt, monthlyCents = 199, referralTokens = 0 } = {}) {
  const name = username || 'there';
  const what = kind === 'reinstate'
    ? `Your Pass or Cash account has been reinstated. You paid ${usd(chargedCents)} today (one-time reinstatement fee, including your first 30 days of membership). Reinstated accounts start from 0 tokens.`
    : `Thank you for joining Pass or Cash. You paid ${usd(chargedCents)} today for your first 30 days of membership, and your 50 join tokens are in your wallet.${referralTokens > 0 ? ` Because a friend referred you, you also got +${referralTokens} referral tokens.` : ''}`;
  return mail(to, kind === 'reinstate' ? 'Your Pass or Cash account is back: your membership terms' : 'Welcome to Pass or Cash: your membership terms',
    `Hi ${name},\n\n${what}\n\nYour membership terms:\n• ${usd(monthlyCents)}/month starts on ${day(firstChargeAt)} and renews automatically every month until you cancel.\n• We'll email you a reminder at least 7 days before that first ${usd(monthlyCents)} charge, and a receipt after every charge.\n• Cancel anytime: ${CANCEL_LINK} (Account settings → Cancel membership). You keep access until the end of the period you paid for.\n• Terms: ${SITE}/terms · Refund Policy: ${SITE}/refunds\n\nWelcome aboard,\nDonnell`);
}
async function sendFirstChargeReminder(to, username, { chargeAt, monthlyCents = 199 } = {}) {
  return mail(to, `Reminder: your Pass or Cash membership renews at ${usd(monthlyCents)}/month on ${day(chargeAt)}`,
    `Hi ${username || 'there'},\n\nYour first 30 days of Pass or Cash membership end soon. On ${day(chargeAt)} we'll charge ${usd(monthlyCents)} to your payment method on file, and then ${usd(monthlyCents)} every month until you cancel.\n\nDon't want to continue? Cancel before ${day(chargeAt)} at ${CANCEL_LINK} (Account settings → Cancel membership). You keep access until then and won't be charged.\n\nTerms: ${SITE}/terms · Refund Policy: ${SITE}/refunds`);
}
async function sendReceipt(to, username, { amountCents, description, paidAt = new Date(), nextChargeAt = null, monthlyCents = 199, recurring = true } = {}) {
  return mail(to, `Your Pass or Cash receipt: ${usd(amountCents)}`,
    `Hi ${username || 'there'},\n\nWe received your payment.\n\n${description}: ${usd(amountCents)}\nDate: ${day(paidAt)}\nMerchant: Ancient Intelligenz LLC, Danville, Virginia, United States · support@passorcash.com · (434) 347-9316\n\n${recurring ? `Your membership renews at ${usd(monthlyCents)}/month${nextChargeAt ? ` (next charge ${day(nextChargeAt)})` : ''} until you cancel. Cancel anytime at ${CANCEL_LINK}.` : 'This was a one-time purchase, not a subscription.'}\n\nRefund Policy: ${SITE}/refunds`);
}
async function sendAnnualReminder(to, username, { monthlyCents = 199, nextChargeAt = null } = {}) {
  return mail(to, 'Your yearly Pass or Cash membership reminder',
    `Hi ${username || 'there'},\n\nThis is your yearly reminder that your Pass or Cash membership renews automatically at ${usd(monthlyCents)}/month${nextChargeAt ? ` (next charge ${day(nextChargeAt)})` : ''} until you cancel.\n\nCancel anytime at ${CANCEL_LINK} (Account settings → Cancel membership). You keep access until the end of the period you paid for.\n\nTerms: ${SITE}/terms`);
}
async function sendCancelConfirmation(to, username, { endsAt } = {}) {
  return mail(to, 'Your Pass or Cash membership is canceled',
    `Hi ${username || 'there'},\n\nYour Pass or Cash membership is canceled. You won't be charged again.\n\nYou keep paid access until ${day(endsAt)}; after that your account moves to free membership. You can join again anytime.\n\nIf you're charged for a renewal within 3 days of meaning to cancel, reply to this email and we'll refund it.`);
}
async function sendPriceChangeNotice(to, username, { oldCents = 199, newCents, effectiveAt } = {}) {
  return mail(to, `Pass or Cash membership price change on ${day(effectiveAt)}`,
    `Hi ${username || 'there'},\n\nThe Pass or Cash membership price changes from ${usd(oldCents)}/month to ${usd(newCents)}/month starting with your first renewal on or after ${day(effectiveAt)}.\n\nIf you don't want to continue at the new price, cancel before then at ${CANCEL_LINK}; you won't be charged the new price.`);
}
async function sendStrikeNotice(to, username, { action, level, reason, lockedUntil } = {}) {
  const what = action === 'warning' ? 'This is a warning. Nothing else changes, but another upheld report within 90 days locks your account for 7 days.'
    : action === 'lock' ? `This is your 2nd strike within 90 days, so your account is locked until ${day(lockedUntil)}. You can still log in, read our rules, appeal, and finish shipping Shop orders you already have.`
      : 'This is your 3rd strike within 90 days, so your account has been banned.';
  return mail(to, action === 'warning' ? 'Pass or Cash: warning (strike 1)' : action === 'lock' ? 'Pass or Cash: your account is locked for 7 days' : 'Pass or Cash: your account was banned',
    `Hi ${username || 'there'},\n\nOur team reviewed a report about your account and upheld it${reason ? ` (${reason})` : ''}. ${what}\n\nStrikes expire 90 days after they're issued. Appeals are free and reviewed by a person: ${APPEAL_LINK}${action === 'ban' ? ' (or tap Appeal on the login screen)' : ''}.\n\nCommunity Guidelines: ${SITE}/guidelines`);
}
async function sendAppealDecision(to, username, { upheld, note } = {}) {
  return mail(to, upheld ? 'Pass or Cash: your appeal was accepted' : 'Pass or Cash: your appeal was reviewed',
    `Hi ${username || 'there'},\n\n${upheld ? 'We reviewed your appeal and accepted it. The strike has been removed, and any lock or ban that came from it has been lifted.' : 'We reviewed your appeal and the decision stands.'}${note ? `\n\nNote from our team: ${note}` : ''}`);
}

module.exports = { enabled, send, sendPasswordReset, sendWelcome, sendWelcomeBack, sendMembershipConfirmation, sendFirstChargeReminder, sendReceipt,
  sendAnnualReminder, sendCancelConfirmation, sendPriceChangeNotice, sendStrikeNotice, sendAppealDecision, CANCEL_LINK, APPEAL_LINK };
