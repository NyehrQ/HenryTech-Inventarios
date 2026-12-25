import {createHash} from 'node:crypto';

export const emailFingerprint = email => fingerprint(email.trim().toLowerCase());
const fingerprint = value => createHash('sha256').update(value).digest('hex');

export function identityKeys(user) {
  const email = user.email.trim().toLowerCase();
  const [local, domain] = email.split('@');
  const keys = ['email:' + emailFingerprint(email)];
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const mailbox = local.split('+')[0].replaceAll('.', '') + '@gmail.com';
    keys.push('mailbox:' + emailFingerprint(mailbox));
  }
  if (user.google_sub) keys.push('google:' + fingerprint(user.google_sub));
  return keys;
}

export function rememberKeys(db, keys, createdAt, trialUsed) {
  const upsert = db.prepare(`INSERT INTO account_history VALUES(?, ?, ?)
    ON CONFLICT(identity_key) DO UPDATE SET
      first_created_at=min(first_created_at, excluded.first_created_at),
      trial_used=max(trial_used, excluded.trial_used)`);
  for (const key of keys) upsert.run(key, createdAt, Number(trialUsed));
}

export function rememberAccount(db, user, trialUsed = false) {
  rememberKeys(db, identityKeys(user), user.created_at, trialUsed);
}

export function hasUsedTrial(db, user) {
  const lookup = db.prepare('SELECT trial_used FROM account_history WHERE identity_key=?');
  return identityKeys(user).some(key => lookup.get(key)?.trial_used === 1);
}

export function seedAccountHistory(db) {
  const users = db.prepare(`SELECT u.*, s.id AS store_id FROM users u
    LEFT JOIN stores s ON s.owner_id=u.id WHERE u.email NOT LIKE 'retained:%'`).all();
  for (const user of users) rememberAccount(db, user, Boolean(user.store_id));
}
