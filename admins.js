// Who is an admin: usernames listed in ADMIN_USERNAMES (comma-separated, case-insensitive; unset → 'ancientintelligenz').
// Admin accounts also count as paid members everywhere membership is checked (db.userFromToken and db.memberStatus report
// them as 'active'), so the owner can sell, boost, match, message and go live without a subscription or tokens.
function adminNames() {
  const raw = process.env.ADMIN_USERNAMES ?? 'ancientintelligenz';
  return raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}
function isAdmin(user) { return !!user && adminNames().includes(String(user.username || '').toLowerCase()); }
module.exports = { adminNames, isAdmin };
