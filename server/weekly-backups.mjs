import {readdirSync,statSync,unlinkSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {writeStoreBackup} from './backups.mjs';
import {check} from '../shared/domain.mjs';
const WEEK=7*86400000;
export function weeklyFiles(directory,now=Date.now()){
  try{return readdirSync(directory).filter(name=>/^semanal-tienda-[a-zA-Z0-9_-]+-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.sqlite$/.test(name)).map(name=>{const match=name.match(/^(semanal-tienda-(.+))-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.(\d{3})Z-/),createdAt=Date.parse(match[3]+'T'+match[4]+':'+match[5]+':'+match[6]+'.'+match[7]+'Z'),file=path.join(path.resolve(directory),name);return {name,path:file,storeId:match[2],createdAt,bytes:statSync(file).size,expired:false};}).sort((a,b)=>b.createdAt-a.createdAt);}catch(error){if(error.code==='ENOENT')return [];throw error;}
}
export function ensureWeeklyBackups(db,directory,{now=Date.now(),force=false}={}){
  const saved=[];for(const store of db.prepare("SELECT id FROM stores WHERE owner_id NOT LIKE 'retained:%'").all()){const latest=weeklyFiles(directory,now).find(file=>file.storeId===store.id);if(force||!latest||now-latest.createdAt>=WEEK)saved.push(writeStoreBackup(db,directory,store.id,{weekly:true,cutoff:now}));}
  const retained=new Map();for(const file of weeklyFiles(directory,now)){const count=retained.get(file.storeId)??0;if(file.expired||count>=3)unlinkSync(file.path);else retained.set(file.storeId,count+1);}return saved;
}
export function readBackupState(file){const db=new DatabaseSync(file,{readOnly:true});try{const row=db.prepare('SELECT * FROM store').get();check(row,'El respaldo no contiene la tienda.');const meta=db.prepare('SELECT value FROM metadata WHERE key=?').get('createdAt');return {id:row.id,name:row.name,email:row.email,state:JSON.parse(row.state),cutoff:meta?JSON.parse(meta.value):null};}finally{db.close();}}
export function findRecoveryBackup(directory,email,now=Date.now(),isPurged=()=>false){
  for(const file of weeklyFiles(directory,now).filter(f=>!f.expired&&!isPurged(f.storeId))){const row=readBackupState(file.path);if(row.email.trim().toLowerCase()===email)return {...file,id:row.id,storeName:row.name,email:row.email,state:row.state,cutoff:row.cutoff};}return null;
}
