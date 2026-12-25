import {ensureWeeklyBackups} from '../server/weekly-backups.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,copyFileSync,renameSync} from 'node:fs';
import {deletionRegistry} from '../server/deletions.mjs';
import {purgeStoreBackups} from '../server/backups.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const directory=path.resolve(process.argv[2]??path.join(root,'backups'));mkdirSync(directory,{recursive:true});
const db=new DatabaseSync(path.join(process.env.DATA_DIR??path.join(root,'data'),'central.sqlite'),{readOnly:true});
const file=path.join(directory,'central-'+new Date().toISOString().replaceAll(':','-')+'.sqlite');
try{
  const ledger=path.join(process.env.DATA_DIR??path.join(root,'data'),'account-deletions.jsonl');const registry=deletionRegistry(ledger);const ledgerBackup=path.join(directory,'account-deletions-current.jsonl');copyFileSync(ledger,ledgerBackup+'.part');renameSync(ledgerBackup+'.part',ledgerBackup);
  for(const entry of registry.entries)if(entry.mode==='full'&&entry.storeId)purgeStoreBackups(directory,entry.storeId);
  db.prepare('VACUUM INTO ?').run(file);console.log('Respaldo consistente creado: '+file);
  for(const saved of ensureWeeklyBackups(db,directory))console.log('Respaldo semanal de tienda: '+saved.path);
}finally{db.close();}
