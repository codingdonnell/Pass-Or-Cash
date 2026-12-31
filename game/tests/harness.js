// Test harness: pg-mem in place of Postgres (run with NODE_PATH pointing at a node_modules that has pg-mem + playwright).
// db.js is loaded from a patched temp copy (pg-mem can't run a few of its statements); nothing here is used in production.
const { newDb } = require('pg-mem');
const fs = require('fs');
const path = require('path');
const os = require('os');
const Module = require('module');
const ROOT = path.resolve(__dirname, '../..');
const mem = newDb();
mem.public.registerFunction({ name: 'length', args: ['text'], returns: 'integer', implementation: (s) => (s == null ? null : String(s).length) });
mem.public.registerFunction({ name: 'lower', args: ['text'], returns: 'text', implementation: (s) => (s == null ? null : String(s).toLowerCase()) });
const { Pool } = mem.adapters.createPg();
const src = fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8')
  .replace(/ CHECK \((tokens|earned) >= 0\)/g, '')
  .replace(/ALTER TABLE users ADD COLUMN IF NOT EXISTS (last_daily|bio|avatar|accent|banner|headline|filters) [^;]+;/g, '')
  .replace("is_banned BOOLEAN NOT NULL DEFAULT FALSE,", "is_banned BOOLEAN NOT NULL DEFAULT FALSE, bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT 'x', accent TEXT NOT NULL DEFAULT 'pink', banner TEXT NOT NULL DEFAULT 'sunset', headline TEXT NOT NULL DEFAULT '', filters TEXT[] NOT NULL DEFAULT '{}',")
  .replace("require('pg')", '({ Pool: global.__MemPool })');
global.__MemPool = function () { return new Pool(); };
const DBTEST = path.join(os.tmpdir(), `poc-game-dbtest-${process.pid}.js`);
fs.writeFileSync(DBTEST, src.replace(/require\('\.\//g, `require('${ROOT}/`));
process.env.DATABASE_URL = 'x';
process.env.MODERATION_OFF = '1';
const testDb = require(DBTEST);
const orig = Module._load;
Module._load = function (r, parent, ...a) {
  if ((r === './db' || r === '../db') && parent && parent.filename.startsWith(ROOT + '/')) return testDb;
  return orig.call(this, r, parent, ...a);
};
process.on('exit', () => { try { fs.unlinkSync(DBTEST); } catch {} });
module.exports = { mem, db: testDb, ROOT };
