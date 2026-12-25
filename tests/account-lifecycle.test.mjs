import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fixture} from './srs-fixture.mjs';
import {writeCentralBackup,writeStoreBackup} from '../server/backups.mjs';
import {restoreIsolated} from '../server/restore.mjs';
import {hash} from '../server/auth.mjs';
import {DAY} from '../shared/domain.mjs';

async function register(f,email) {
  const result=await f.req('/api/auth/signup',{email,password:'prueba-123'});
  assert.equal(result.status,201);
  const link=new URL(f.app.outbox.at(-1).url);
  assert.equal((await f.req(link.pathname+link.search)).status,200);
  return result.body.token;
}

const newShop={name:'La tienda',category:'kiosco'};

test('Conservar datos revoca la cuenta y recupera la misma tienda y el mismo vencimiento al verificar la identidad',async()=>{
  const f=fixture();
  try{
    const owner='storeowner@example.test',first=await register(f,owner);
    const created=await f.req('/api/stores',newShop,first);
    assert.equal(created.status,201);
    const {store}=created.body;
    assert.equal(store.trialEnd-store.createdAt,15*DAY);
    const product={id:'product-123',name:'Harina',category:'Alimentos',unit:'kg',expectedVersion:0,
      variants:[{id:'variant-123',name:'Única',priceCents:null,stockMilli:1500}]};
    assert.equal((await f.req('/api/sync',{commands:[{id:'store-create-product',type:'product.save',data:product}]},first)).body.failure,null);
    assert.equal((await f.req('/api/account/delete',{mode:'keep',confirm:'NO'},first)).status,400);
    assert.equal((await f.req('/api/account/delete',{mode:'keep',confirm:'ELIMINAR'},first)).status,200);
    assert.equal((await f.req('/api/me',undefined,first)).status,401);
    const other=await register(f,'otherowner@example.test');
    assert.equal((await f.req('/api/me',undefined,other)).body.canRestoreStore,false);
    const rejoined=await register(f,owner),profile=await f.req('/api/me',undefined,rejoined);
    assert.equal(profile.body.trialAvailable,false);
    assert.equal(profile.body.canRestoreStore,true);
    const restored=await f.req('/api/stores',{},rejoined);
    assert.equal(restored.status,201);
    assert.equal(restored.body.store.id,store.id);
    assert.equal(restored.body.store.trialEnd,store.trialEnd);
    assert.equal(restored.body.state.products[0].variants[0].stockMilli,1500);
    assert.equal(restored.body.state.products[0].variants[0].priceCents,null);
  }finally{f.close();}
});

test('Eliminar datos invalida los respaldos recuperables y una segunda alta no obtiene prueba ni gracia',async()=>{
  const f=fixture();
  try{
    const owner='henry.store+primera@gmail.com',first=await register(f,owner);
    const result=await f.req('/api/stores',newShop,first),store=result.body.store;
    const weekly=writeStoreBackup(f.app.db,f.app.config.backupDir,store.id,{weekly:true});
    const full=writeCentralBackup(f.app.db,f.app.config.backupDir);
    await f.req('/api/catalog/recovery-request',{email:owner});
    const link=new URL(f.app.outbox.at(-1).url);
    assert.equal((await f.req(link.pathname+link.search)).status,200);
    assert.equal((await f.req('/api/account/delete',{mode:'full',confirm:'ELIMINAR'},first)).status,200);
    assert.equal((await f.req(link.pathname+link.search)).status,400);
    assert.equal(f.app.db.prepare('SELECT id FROM stores WHERE id=?').get(store.id),undefined);
    const {existsSync,writeFileSync}=await import('node:fs');
    assert.equal(existsSync(weekly.path),false);
    const ledger=path.join(f.dir,'latest.jsonl');
    writeFileSync(ledger,f.app.registry.entries.map(JSON.stringify).join('\n')+'\n');
    assert.equal(restoreIsolated({backup:full.path,currentLedger:ledger,destination:path.join(f.dir,'restore')}).stores,0);
    const second=await register(f,'henrystore+segunda@googlemail.com');
    assert.equal((await f.req('/api/me',undefined,second)).body.trialAvailable,false);
    const newStore=(await f.req('/api/stores',newShop,second)).body;
    assert.equal(newStore.license.phase,'expired');
    assert.equal(newStore.license.graceEnd,newStore.license.end);
    const payment=await f.req('/admin/api/payment',{id:'pay-first-month',storeId:newStore.store.id,amountCents:1000,periods:1,reference:'12'},null,true);
    assert.equal(payment.body.graceUsed,0);
  }finally{f.close();}
});

test('El registro vincula el uso de la prueba al identificador estable de Google',async()=>{
  const f=fixture();
  try{
    const {userId,token}=f.seed('google-owner');
    f.app.db.prepare('UPDATE users SET google_sub=? WHERE id=?').run('test-google-sub',userId);
    assert.equal((await f.req('/api/account/delete',{mode:'full',confirm:'ELIMINAR'},token)).status,200);
    const owner='replacement-google-owner',newToken='fixture-replacement-google-session-token';
    f.app.db.prepare('INSERT INTO users(id,email,google_sub,verified,created_at) VALUES(?,?,?,1,?)').run(owner,'new-email@example.test','test-google-sub',Date.now());
    f.app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(newToken),owner,Date.now()+DAY);
    assert.equal((await f.req('/api/stores',newShop,newToken)).body.license.phase,'expired');
  }finally{f.close();}
});
