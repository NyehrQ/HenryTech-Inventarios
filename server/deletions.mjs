import {readFileSync,appendFileSync,mkdirSync,existsSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {emailFingerprint,identityKeys,rememberKeys} from './account-history.mjs';
import {transact} from './db.mjs';

const parkedOwner = userId => 'retained:' + userId;

// The ledger lives outside SQLite so restoring an older file cannot restore deleted access.
export function deletionRegistry(file = null) {
  if (file) {
    mkdirSync(path.dirname(file), {recursive:true});
    if (!existsSync(file)) writeFileSync(file, '', {mode:0o600,flag:'wx'});
  }
  const entries = file ? readFileSync(file,'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

  function applyEntry(db, entry) {
    const {userId,storeId,mode,at} = entry;
    rememberKeys(db, entry.identityKeys ?? ['email:' + entry.emailHash], entry.createdAt ?? at, Boolean(storeId));
    if (mode === 'keep' && storeId) {
      const store = db.prepare('SELECT owner_id FROM stores WHERE id=?').get(storeId);
      if (store?.owner_id === userId) {
        const owner = parkedOwner(userId);
        db.prepare('INSERT OR IGNORE INTO users(id,email,created_at) VALUES(?,?,?)').run(owner,owner,at);
        db.prepare('UPDATE stores SET owner_id=? WHERE id=?').run(owner,storeId);
      }
    } else if (mode === 'full' && storeId) {
      const store = db.prepare('SELECT owner_id FROM stores WHERE id=?').get(storeId);
      db.prepare('DELETE FROM stores WHERE id=?').run(storeId);
      db.prepare('DELETE FROM catalog_recovery WHERE store_id=?').run(storeId);
      if (store?.owner_id.startsWith('retained:')) db.prepare('DELETE FROM users WHERE id=?').run(store.owner_id);
    }
    db.prepare('DELETE FROM users WHERE id=?').run(userId);
  }

  return {
    entries,
    record(user, storeId, mode = 'legacy') {
      const entry = {userId:user.id,emailHash:emailFingerprint(user.email),identityKeys:identityKeys(user),
        storeId:storeId??null,createdAt:user.created_at,mode,at:Date.now()};
      if (file) appendFileSync(file, JSON.stringify(entry)+'\n', {mode:0o600,flush:true});
      entries.push(entry);
      return entry;
    },
    applyEntry,
    apply(db) { transact(db, () => { for (const entry of entries) applyEntry(db,entry); }); },
    isPurged(storeId) {return entries.some(entry => entry.mode==='full' && entry.storeId===storeId);},
    retainedStore(db,user) {
      if (!user.verified) return null;
      const keys = identityKeys(user).filter(key => !key.startsWith('mailbox:'));
      const lookup = db.prepare('SELECT * FROM stores WHERE id=? AND owner_id=?');
      for (let index=entries.length-1; index>=0; index--) {
        const entry = entries[index];
        if (entry.mode!=='keep' || !entry.storeId || !entry.identityKeys.some(key => keys.includes(key))) continue;
        const store = lookup.get(entry.storeId,parkedOwner(entry.userId));
        if (store) return store;
      }
      return null;
    },
  };
}
