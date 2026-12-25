import {addCalendarMonths} from '../shared/calendar.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {createService} from '../server/server.mjs';
import {hash} from '../server/auth.mjs';
import {DAY,GRACE,MONTH} from '../shared/domain.mjs';
test('End-to-end: accounts, isolation, sync, duplicate requests, billing, suspension and deletion',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'henrytech-test-'));const app=createService({dataDir:dir,dbPath:':memory:',adminKey:'test-key-12345678901234567890123456',production:false});
  // Invoke the real HTTP handler in-process; the execution sandbox disallows loopback sockets.
  async function req(route,data,token,central=false,extraHeaders={}){const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(central?{'x-admin-key':app.adminKey}:{}),...extraHeaders},socket:{remoteAddress:'127.0.0.1'}});let status=200,output='';const response={setHeader(){},writeHead(s){status=s;},end(x){output=x?.toString()??'';}};await app.handle(request,response,central);let result;try{result=JSON.parse(output);}catch{result=output;}return {status,body:result};}
  try{
    const signup=await req('/api/auth/signup',{email:'one@example.test',password:'CorrectPassword123!'});assert.equal(signup.status,201);const t=signup.body.token;assert.equal(signup.body.user.verified,false);
    assert.equal((await req('/api/stores',{name:'Matt'},t)).status,403);
    const verifyUrl=new URL(app.outbox[0].url);const verification=await req(verifyUrl.pathname+verifyUrl.search);assert.equal(verification.status,200);
    const created=await req('/api/stores',{name:'Matt'},t);assert.equal(created.status,201);const store=created.body.store;assert.ok(Math.abs(store.trialEnd-Date.now()-15*DAY)<2000);
    assert.equal((await req('/api/stores',{name:'Abuso'},t)).status,400);
    const another=await req('/api/auth/signup',{email:'two@example.test',password:'AnotherPassword123!'});assert.equal((await req('/api/snapshot',undefined,another.body.token)).body.code,'NO_STORE');
    app.db.prepare('INSERT INTO oauth(id,secret_hash,state,nonce,verifier,expires,user_id,used,completion_hash) VALUES(?,?,?,?,?,?,?,?,?)').run('oauth-test-flow',hash('device-secret-123'),'unique-test-state','test-nonce','test-verifier',Date.now()+60000,signup.body.user.id,1,hash('browser-only-code'));
    assert.equal((await req('/api/auth/google/exchange',{id:'oauth-test-flow',secret:'device-secret-123',ticket:'wrong-code'})).status,400);
    assert.equal((await req('/api/auth/google/exchange',{id:'oauth-test-flow',secret:'wrong-secret',ticket:'browser-only-code'})).status,400);
    const exchanged=await req('/api/auth/google/exchange',{id:'oauth-test-flow',secret:'device-secret-123',ticket:'browser-only-code'});assert.equal(exchanged.status,200);assert.equal(exchanged.body.user.id,signup.body.user.id);
    assert.equal((await req('/api/auth/google/exchange',{id:'oauth-test-flow',secret:'device-secret-123',ticket:'browser-only-code'})).status,400);
    const command={id:'operation_0001',type:'product.save',data:{id:'product_0001',expectedVersion:0,name:'Zapatilla',category:'Calzado',unit:'un.',sku:'ZAP1',variants:[{id:'variant_0001',name:'42',priceCents:1000000,costCents:600000,stockMilli:5000,attributes:[],recipe:[]}]}};
    const first=await req('/api/sync',{commands:[command]},t);assert.equal(first.body.accepted.length,1);const twice=await req('/api/sync',{commands:[command]},t);assert.equal(twice.body.state.products.length,1);assert.equal(twice.body.state.activity.length,1);
    const changed=structuredClone(command);changed.data.name='Overwrite';assert.equal((await req('/api/sync',{commands:[changed]},t)).body.failure.code,'CONFLICT');
    const sale={id:'operation_sale1',type:'sale.create',data:{id:'sale_0001',delivery:'envio',lines:[{productId:'product_0001',variantId:'variant_0001',priceCents:1000000,quantityMilli:4000}],discountCents:0}};
    const [a,b]=await Promise.all([req('/api/sync',{commands:[sale]},t),req('/api/sync',{commands:[sale]},t)]);assert.equal(a.body.state.sales.length,1);assert.equal(b.body.state.products[0].variants[0].stockMilli,1000);
    const oversell=structuredClone(sale);oversell.id='operation_sale2';oversell.data.id='sale_0002';assert.equal((await req('/api/sync',{commands:[oversell]},t)).body.failure.code,'STOCK');
    assert.equal((await req('/admin/api/stores',undefined,t)).status,401);
    const blocked=await req('/admin/api/block',{storeId:store.id,blocked:true,reason:'Prueba de suspensión'},null,true);assert.equal(blocked.status,200);
    const snapshot=await req('/api/snapshot',undefined,t);assert.equal(snapshot.body.license.canRead,true);assert.equal(snapshot.body.state.sales.length,1);assert.equal(snapshot.body.license.canWrite,false);
    assert.equal((await req('/api/sync',{commands:[oversell]},t)).body.failure.code,'READ_ONLY');
    await req('/admin/api/block',{storeId:store.id,blocked:false,reason:'Fin de prueba'},null,true);
    app.db.prepare('UPDATE stores SET trial_end=? WHERE id=?').run(Date.now()-20*DAY,store.id);
    const payment={id:'payment_0001',storeId:store.id,amountCents:150000,periods:1,reference:'000123456'};
    const paid=await req('/admin/api/payment',payment,null,true);assert.equal(paid.status,200);assert.equal(paid.body.graceUsed,GRACE);assert.ok(Math.abs(paid.body.end-(addCalendarMonths(Date.now(),1)-GRACE))<1000);
    await req('/admin/api/payment',payment,null,true);assert.equal(app.db.prepare('SELECT count(*) n FROM payments').get().n,1);
    const conflict=await req('/admin/api/payment',{...payment,amountCents:1},null,true);assert.equal(conflict.status,409);
    const malicious=await req('/api/me',undefined,t,false,{origin:'https://evil.example'});assert.equal(malicious.status,403);
    assert.equal((await req('/api/account/delete',{confirm:'ELIMINAR'},t)).status,200);assert.equal(app.db.prepare('SELECT count(*) n FROM stores').get().n,0);assert.equal(app.db.prepare('SELECT count(*) n FROM payments').get().n,0);assert.equal((await req('/api/me',undefined,t)).status,401);
  }finally{app.close();const resolved=path.resolve(dir);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'henrytech-test-'));fs.rmSync(resolved,{recursive:true,force:true});}
});
