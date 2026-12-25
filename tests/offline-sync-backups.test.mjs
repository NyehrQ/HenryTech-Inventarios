import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createService} from '../server/server.mjs';
import {hash} from '../server/auth.mjs';
import {DAY,GRACE,OFFLINE,emptyState} from '../shared/domain.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function fixture(directory,now){
  const app=createService({dbPath:':memory:',dataDir:directory,backupDir:directory,adminKey:'fixture-offline-backup-key-123456789012345',production:false,publicUrl:'https://fixture.example'});
  for(const suffix of ['one','two']){const user='offline-user-'+suffix,store='offline-store-'+suffix,token='fixture-session-with-adequate-length-'+suffix;
    app.db.prepare('INSERT INTO users(id,email,verified,created_at) VALUES(?,?,1,?)').run(user,suffix+'@example.test',now);
    app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),user,now+60*DAY);
    app.db.prepare('INSERT INTO stores(id,owner_id,name,trial_end,created_at,state) VALUES(?,?,?,?,?,?)').run(store,user,'Tienda '+suffix,now-GRACE+1000,now,JSON.stringify(emptyState()));
  }
  async function req(route,data,{suffix='one',admin=false,adminKey=app.adminKey}={}){
    const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:admin?{'x-admin-key':adminKey}:{authorization:'Bearer fixture-session-with-adequate-length-'+suffix},socket:{remoteAddress:'127.0.0.1'}});
    let status,body;await app.handle(request,{setHeader(){},writeHead(s){status=s;},end(b){body=JSON.parse(b.toString());}},admin);return {status,body};
  }
  return {app,req};
}
const productData={id:'offline-product',expectedVersion:0,name:'Remera de niña',category:'Indumentaria',unit:'un.',variants:[{id:'offline-variant',name:'Única',attributes:[],recipe:[],priceCents:10000,stockMilli:5000}]};
test('Al reconectar se aceptan los registros autorizados durante las 72 horas, aunque el plan ya venció; no admite permisos alterados ni de otra tienda',async()=>{
  const directory=mkdtempSync(path.join(root,'.offline-test-')),realNow=Date.now,start=Date.UTC(2026,10,19,12);let now=start;Date.now=()=>now;
  const {app,req}=fixture(directory,start);
  try{
    const snapshot=(await req('/api/snapshot')).body;assert.equal(snapshot.license.phase,'grace');assert.equal(snapshot.license.offlineUntil,start+OFFLINE);assert.ok(snapshot.license.offlinePermit);
    now=start+4*DAY;const command={id:'offline-product-op',type:'product.save',createdAt:start+2*DAY,offlinePermit:snapshot.license.offlinePermit,data:productData};
    const synced=await req('/api/sync',{commands:[command]});assert.deepEqual(synced.body.accepted,[command.id]);assert.equal(synced.body.state.products[0].name,'Remera de niña');assert.equal(synced.body.license.phase,'expired');assert.equal(synced.body.license.canWrite,false);
    assert.deepEqual((await req('/api/sync',{commands:[command]})).body.accepted,[command.id]);assert.equal((await req('/api/snapshot')).body.state.products.length,1);
    for(const changed of [{...command,id:'offline-late-op',createdAt:start+OFFLINE},{...command,id:'offline-tampered-op',offlinePermit:'x'+command.offlinePermit},{...command,id:'offline-no-permit-op',offlinePermit:undefined}])assert.equal((await req('/api/sync',{commands:[changed]})).body.failure.code,'READ_ONLY');
    assert.equal((await req('/api/sync',{commands:[command]},{suffix:'two'})).body.failure.code,'READ_ONLY');
    app.db.prepare('UPDATE stores SET blocked=1 WHERE id=?').run('offline-store-one');
    const stock={id:'offline-stock-op',type:'stock.adjust',createdAt:start+DAY,offlinePermit:command.offlinePermit,data:{productId:productData.id,variantId:productData.variants[0].id,deltaMilli:1000,reason:'Carga realizada en el teléfono'}};
    assert.equal((await req('/api/sync',{commands:[stock]})).body.failure.code,'READ_ONLY');assert.equal((await req('/api/snapshot')).body.state.products[0].variants[0].stockMilli,5000);
  }finally{app.close();Date.now=realNow;assert.ok(directory.startsWith(root+path.sep+'.offline-test-'));rmSync(directory,{recursive:true,force:true});}
});
test('La central guarda una SQLite individual verificable y un respaldo general; las rutas públicas y claves incorrectas no acceden',async()=>{
  const directory=mkdtempSync(path.join(root,'.backup-test-')),{app,req}=fixture(directory,Date.now());
  try{
    await req('/api/sync',{commands:[{id:'backup-product-operation',type:'product.save',data:productData}]});
    assert.equal((await req('/admin/api/backup',{storeId:'offline-store-one'})).status,401);assert.equal((await req('/admin/api/backup',{storeId:'offline-store-one'},{admin:true,adminKey:'invalid'})).status,401);
    assert.equal((await req('/admin/api/backup',{storeId:'../escape'},{admin:true})).status,400);
    const result=await req('/admin/api/backup',{storeId:'offline-store-one'},{admin:true});assert.equal(result.status,201);assert.ok(result.body.path.startsWith(directory+path.sep));assert.ok(existsSync(result.body.path));
    const backup=new DatabaseSync(result.body.path,{readOnly:true});try{assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');const data=JSON.parse(backup.prepare('SELECT state FROM store').get().state);assert.equal(data.products[0].name,'Remera de niña');assert.equal(backup.prepare('SELECT COUNT(*) n FROM products').get().n,1);const tables=backup.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);assert.ok(!tables.includes('sessions'));assert.ok(!tables.includes('users'));assert.ok(!tables.includes('oauth'));}finally{backup.close();}
    const store=(await req('/admin/api/store?id=offline-store-one',undefined,{admin:true})).body;assert.equal(store.backups.length,1);assert.equal(store.state.products[0].name,'Remera de niña');assert.equal((await req('/admin/api/store?id=offline-store-two',undefined,{admin:true})).body.backups.length,0);
    const all=await req('/admin/api/backup',{}, {admin:true});assert.equal(all.status,201);const full=new DatabaseSync(all.body.path,{readOnly:true});try{assert.equal(full.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(full.prepare('SELECT COUNT(*) n FROM stores').get().n,2);}finally{full.close();}
  }finally{app.close();assert.ok(directory.startsWith(root+path.sep+'.backup-test-'));rmSync(directory,{recursive:true,force:true});}
});
