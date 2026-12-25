import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDb,transact} from '../server/db.mjs';
test('SQLite persists across restarts, transactions roll back and backups reopen',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'henrytech-persistence-'));const database=path.join(directory,'central.sqlite');let db;
  try{db=openDb(database);db.prepare('INSERT INTO users(id,email,verified,created_at) VALUES(?,?,?,?)').run('user-persist','persist@example.test',1,Date.now());assert.throws(()=>transact(db,()=>{db.prepare('DELETE FROM users').run();throw new Error('Crash simulation');}));assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,1);db.close();db=openDb(database);assert.equal(db.prepare('SELECT email FROM users').get().email,'persist@example.test');const backup=path.join(directory,'backup.sqlite');db.prepare('VACUUM INTO ?').run(backup);const restored=openDb(backup);assert.equal(restored.prepare('SELECT count(*) n FROM users').get().n,1);restored.close();}finally{db?.close();const resolved=path.resolve(directory);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'henrytech-persistence-'));fs.rmSync(resolved,{recursive:true,force:true});}
});
