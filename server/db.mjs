import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export function openDb(path) {
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password TEXT,google_sub TEXT UNIQUE,verified INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS stores(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,trial_end INTEGER NOT NULL,paid_until INTEGER,blocked INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS operations(store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,id TEXT NOT NULL,digest TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(store_id,id));
    CREATE TABLE IF NOT EXISTS operation_results(store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,operation_id TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(store_id,operation_id));
    CREATE TABLE IF NOT EXISTS catalog_recovery(hash TEXT PRIMARY KEY,email_hash TEXT NOT NULL,store_id TEXT NOT NULL,backup_name TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS account_history(identity_key TEXT PRIMARY KEY,first_created_at INTEGER NOT NULL,trial_used INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS delivery_notifications(store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,shipment_id TEXT NOT NULL,schedule_key TEXT NOT NULL,sent_at INTEGER NOT NULL,PRIMARY KEY(store_id,shipment_id,schedule_key));
    CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,at INTEGER NOT NULL,amount INTEGER NOT NULL,reference TEXT NOT NULL,periods INTEGER NOT NULL,period_start INTEGER NOT NULL,period_end INTEGER NOT NULL,grace_used INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,store_id TEXT REFERENCES stores(id) ON DELETE CASCADE,at INTEGER NOT NULL,action TEXT NOT NULL,details TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS links(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth(id TEXT PRIMARY KEY,secret_hash TEXT NOT NULL,state TEXT NOT NULL UNIQUE,nonce TEXT NOT NULL,verifier TEXT NOT NULL,expires INTEGER NOT NULL,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,used INTEGER NOT NULL DEFAULT 0,completion_hash TEXT);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    PRAGMA user_version=1;`);
  if(!db.prepare('PRAGMA table_info(oauth)').all().some(c=>c.name==='completion_hash'))db.exec('ALTER TABLE oauth ADD COLUMN completion_hash TEXT');
  if(!db.prepare('PRAGMA table_info(stores)').all().some(c=>c.name==='trial_skipped'))db.exec('ALTER TABLE stores ADD COLUMN trial_skipped INTEGER NOT NULL DEFAULT 0');
  return db;
}
export function transact(db,fn) {db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
export function storeView(row) {return row?{id:row.id,name:row.name,ownerId:row.owner_id,trialEnd:row.trial_end,trialSkipped:!!row.trial_skipped,paidUntil:row.paid_until,blocked:!!row.blocked,createdAt:row.created_at}:null;}
