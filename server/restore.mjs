import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,copyFileSync} from 'node:fs';
import path from 'node:path';
import {check} from '../shared/domain.mjs';
import {openDb} from './db.mjs';
import {deletionRegistry} from './deletions.mjs';
// Restore into a new, isolated directory. The current deletion ledger is mandatory.
export function restoreIsolated({backup,currentLedger,destination}){
  check(existsSync(backup)&&existsSync(currentLedger),'Indicá un respaldo y el registro actual de bajas.');
  const target=path.resolve(destination);check(!existsSync(target),'La carpeta de destino debe ser nueva.');
  mkdirSync(target,{recursive:true});const file=path.join(target,'central.sqlite'),source=new DatabaseSync(backup,{readOnly:true});
  try{check(source.prepare('PRAGMA quick_check').get().quick_check==='ok','Respaldo inválido.');source.prepare('VACUUM INTO ?').run(file);}finally{source.close();}
  const ledger=path.join(target,'account-deletions.jsonl');copyFileSync(currentLedger,ledger);const db=openDb(file);
  try{deletionRegistry(ledger).apply(db);check(db.prepare('PRAGMA quick_check').get().quick_check==='ok','La restauración no pasó la verificación.');return {file,ledger,users:db.prepare('SELECT count(*) n FROM users').get().n,stores:db.prepare('SELECT count(*) n FROM stores').get().n};}finally{db.close();}
}
