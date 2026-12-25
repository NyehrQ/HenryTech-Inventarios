import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,renameSync,unlinkSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {check,id} from '../shared/domain.mjs';
export const DATA_COLLECTIONS=['products','supplies','costSheets','expenses','sales','shipments','priceHistory','activity','creditNotes','cashMovements','stockMovements'];
export function writeStoreBackup(db,directory,storeId,{weekly=false,cutoff=Date.now()}={}){
  id(storeId);const row=db.prepare('SELECT s.*,u.email FROM stores s JOIN users u ON u.id=s.owner_id WHERE s.id=?').get(storeId);check(row,'Tienda inexistente.');
  const state=JSON.parse(row.state),payments=db.prepare('SELECT * FROM payments WHERE store_id=? ORDER BY at').all(storeId),audit=db.prepare('SELECT * FROM audit WHERE store_id=? ORDER BY at').all(storeId);
  const root=path.resolve(directory);mkdirSync(root,{recursive:true});
  const createdAt=cutoff,name=(weekly?'semanal-tienda-':'tienda-')+storeId+'-'+new Date(createdAt).toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)+'.sqlite',file=path.join(root,name),temporary=file+'.part';
  const output=new DatabaseSync(temporary);
  try{
    output.exec('PRAGMA journal_mode=DELETE;BEGIN;CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE store(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL,state TEXT NOT NULL);');
    const meta=output.prepare('INSERT INTO metadata VALUES(?,?)');
    for(const [key,value]of Object.entries({format:'henrytech-store-backup-v1',createdAt,revision:state.revision,store:{id:row.id,name:row.name,ownerId:row.owner_id,trialEnd:row.trial_end,trialSkipped:!!row.trial_skipped,paidUntil:row.paid_until,blocked:!!row.blocked,createdAt:row.created_at}}))meta.run(key,JSON.stringify(value));
    output.prepare('INSERT INTO store VALUES(?,?,?,?)').run(row.id,row.name,row.email,row.state);
    for(const [table,records]of [...DATA_COLLECTIONS.map(name=>[name,state[name]??[]]),['payments',payments],['audit',audit]]){
      output.exec('CREATE TABLE "'+table+'"(position INTEGER PRIMARY KEY,id TEXT,data TEXT NOT NULL)');const insert=output.prepare('INSERT INTO "'+table+'" VALUES(?,?,?)');records.forEach((record,index)=>insert.run(index,String(record.id??index),JSON.stringify(record)));
    }
    output.exec('COMMIT');check(output.prepare('PRAGMA quick_check').get().quick_check==='ok','El respaldo no paso la verificacion.');output.close();renameSync(temporary,file);
  }catch(error){try{output.close();}catch{}try{unlinkSync(temporary);}catch{}throw error;}
  return {name,path:file,createdAt,storeId,revision:state.revision,bytes:statSync(file).size};
}
export function writeCentralBackup(db,directory){
  const root=path.resolve(directory);mkdirSync(root,{recursive:true});const createdAt=Date.now(),name='central-'+new Date(createdAt).toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)+'.sqlite',file=path.join(root,name);
  db.prepare('VACUUM INTO ?').run(file);return {name,path:file,createdAt,bytes:statSync(file).size};
}
export function listStoreBackups(directory,storeId){
  id(storeId);const root=path.resolve(directory);try{return readdirSync(root).filter(name=>(name.startsWith('tienda-'+storeId+'-')||name.startsWith('semanal-tienda-'+storeId+'-'))&&/^(?:semanal-)?tienda-[a-zA-Z0-9_-]+-[0-9TZ.-]+-[a-f0-9]{8}\.sqlite$/.test(name)).map(name=>{const file=path.join(root,name),stat=statSync(file);return {name,path:file,bytes:stat.size,createdAt:stat.mtimeMs};}).sort((a,b)=>b.createdAt-a.createdAt);}catch(error){if(error.code==='ENOENT')return [];throw error;}
}
export function purgeStoreBackups(directory,storeId) {
  for (const backup of listStoreBackups(directory,storeId)) {
    try { unlinkSync(backup.path); } catch (error) { if (error.code!=='ENOENT') throw error; }
  }
}
