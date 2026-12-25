import {Readable} from 'node:stream';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createService} from '../server/server.mjs';
import {hash} from '../server/auth.mjs';
import {emptyState,DAY} from '../shared/domain.mjs';
export function fixture(options={}){
  const dir=mkdtempSync(path.join(os.tmpdir(),'henrytech-srs-')),app=createService({dataDir:dir,dbPath:':memory:',backupDir:path.join(dir,'backups'),publicUrl:'https://fixture.test',production:false,mailKey:'',adminKey:'fixture-admin-key-for-isolated-tests-123456789',...options});
  async function req(route,data,token,admin=false){const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(admin?{'x-admin-key':app.adminKey}:{})},socket:{remoteAddress:'127.0.0.1'}});let status,bytes;const headers={};await app.handle(request,{setHeader(k,v){headers[k]=v;},writeHead(s,h){status=s;Object.assign(headers,h);},end(value){bytes=Buffer.from(value??'');}},admin);let body;try{body=JSON.parse(bytes.toString());}catch{body=bytes.toString();}return {status,body,bytes,headers};}
  function seed(suffix='one',state=emptyState()){
    const userId='fixture-user-'+suffix,storeId='fixture-store-'+suffix,token='fixture-session-token-at-least-32-characters-'+suffix,now=Date.now();app.db.prepare('INSERT INTO users(id,email,verified,created_at) VALUES(?,?,1,?)').run(userId,suffix+'@example.test',now);app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),userId,now+30*DAY);app.db.prepare('INSERT INTO stores(id,owner_id,name,trial_end,paid_until,blocked,created_at,state) VALUES(?,?,?,?,?,0,?,?)').run(storeId,userId,'Tienda '+suffix,now+15*DAY,null,now,JSON.stringify(state));return {userId,storeId,token};
  }
  return {dir,app,req,seed,close(){app.close();const resolved=path.resolve(dir);if(!resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'henrytech-srs-'))throw new Error('Invalid cleanup');rmSync(resolved,{recursive:true,force:true});}};
}
