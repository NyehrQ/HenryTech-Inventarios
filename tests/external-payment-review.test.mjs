import {addCalendarMonths} from '../shared/calendar.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createService} from '../server/server.mjs';
import {DAY,GRACE,MONTH} from '../shared/domain.mjs';

test('Central: prueba 15 días, gracia 7, pago externo por mes calendario con descuento, consulta permanente y bloqueo independiente',async()=>{
  const originalNow=Date.now;let now=Date.UTC(2026,10,17,12);Date.now=()=>now;
  const app=createService({dbPath:':memory:',dataDir:'.',adminKey:'review-key-12345678901234567890123456',production:false,mailKey:'',publicUrl:'https://central.example'});
  async function req(route,data,token,admin=false){
    const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(admin?{'x-admin-key':app.adminKey}:{})},socket:{remoteAddress:'127.0.0.1'}});let status,body;await app.handle(request,{setHeader(){},writeHead(value){status=value;},end(value){body=value.toString();try{body=JSON.parse(body);}catch{}}},admin);return {status,body};
  }
  try{
    const signup=await req('/api/auth/signup',{email:'review@example.test',password:'ReviewPassword2026!'});assert.equal(signup.status,201);let token=signup.body.token;
    const verification=new URL(app.outbox[0].url);assert.equal((await req(verification.pathname+verification.search)).status,200);
    const created=await req('/api/stores',{name:'Tienda de revisión'},token);assert.equal(created.status,201);const store=created.body.store;assert.equal(store.trialEnd,now+15*DAY);
    const product={id:'review-product',type:'product.save',createdAt:now,data:{id:'review-product-id',expectedVersion:0,name:'Remera',category:'Categoría propia',sku:'REM-REV',unit:'un.',variants:[{id:'review-variant-id',name:'M · Azul',priceCents:200000,stockMilli:10000,costCents:null,attributes:[{name:'Talle',value:'M'},{name:'Color',value:'Azul'}],recipe:[]}]}};
    assert.deepEqual((await req('/api/sync',{commands:[product]},token)).body.accepted,[product.id]);
    now=store.trialEnd;const grace=await req('/api/snapshot',undefined,token);assert.equal(grace.body.license.phase,'grace');assert.equal(grace.body.license.canWrite,true);
    now=store.trialEnd+GRACE-1;const adjustment={id:'review-adjustment',type:'stock.adjust',createdAt:now,data:{productId:product.data.id,variantId:product.data.variants[0].id,deltaMilli:1000,reason:'Ingreso en gracia'}};assert.deepEqual((await req('/api/sync',{commands:[adjustment]},token)).body.accepted,[adjustment.id]);
    now=store.trialEnd+GRACE;const queued={...adjustment,id:'review-pending',createdAt:now};const refused=await req('/api/sync',{commands:[queued]},token);assert.equal(refused.body.failure.code,'READ_ONLY');assert.equal(refused.body.accepted.length,0);assert.equal(refused.body.state.products[0].variants[0].stockMilli,11000);
    const read=await req('/api/snapshot',undefined,token);assert.equal(read.status,200);assert.equal(read.body.license.canRead,true);assert.equal(read.body.license.phase,'expired');assert.equal(read.body.state.products.length,1);
    now=store.trialEnd+20*DAY;const login=await req('/api/auth/login',{email:'review@example.test',password:'ReviewPassword2026!'});assert.equal(login.status,200);token=login.body.token;
    const payment={id:'review-payment',storeId:store.id,amountCents:300000,periods:1,reference:'000234567'};
    assert.equal((await req('/admin/api/payment',payment,token)).status,401);
    const paid=await req('/admin/api/payment',payment,null,true);assert.equal(paid.status,200);assert.equal(paid.body.graceUsed,7*DAY);assert.equal(paid.body.end,addCalendarMonths(now,1)-7*DAY);
    assert.equal((await req('/admin/api/payment',payment,null,true)).status,200);assert.equal(app.db.prepare('SELECT COUNT(*) n FROM payments').get().n,1);
    assert.deepEqual((await req('/api/sync',{commands:[queued]},token)).body.accepted,[queued.id]);
    const current=await req('/api/snapshot',undefined,token);assert.equal(current.body.state.products[0].variants[0].stockMilli,12000);assert.equal(current.body.license.end,paid.body.end);
    await req('/admin/api/block',{storeId:store.id,blocked:true,reason:'Suspensión de prueba'},null,true);
    const blocked=await req('/api/snapshot',undefined,token);assert.equal(blocked.status,200);assert.equal(blocked.body.license.canWrite,false);assert.equal(blocked.body.license.canRead,true);
    const batch={id:'review-batch-stock',type:'stock.batch',data:{lines:[{productId:product.data.id,variantId:product.data.variants[0].id,deltaMilli:7000}],reason:'Reposición de prueba'}};
    const blockedBatch=await req('/api/sync',{commands:[batch]},token);assert.equal(blockedBatch.body.failure.code,'READ_ONLY');assert.equal(blockedBatch.body.state.products[0].variants[0].stockMilli,12000);
    const paidAgain=await req('/admin/api/payment',{...payment,id:'review-payment-two'},null,true);assert.equal(paidAgain.status,200);assert.equal((await req('/api/snapshot',undefined,token)).body.license.phase,'blocked');
    const central=await req('/admin/api/store?id='+store.id,undefined,null,true);assert.equal(central.status,200);assert.equal(central.body.payments.length,2);assert.ok(central.body.state.priceHistory.length>0);assert.ok(central.body.audit.some(x=>x.action==='blocked'));
    await req('/admin/api/block',{storeId:store.id,blocked:false,reason:'Fin de la prueba'},null,true);
    assert.equal((await req('/api/snapshot',undefined,token)).body.license.phase,'active');
    const resumed=await req('/api/sync',{commands:[batch]},token);assert.deepEqual(resumed.body.accepted,[batch.id]);assert.equal(resumed.body.state.products[0].variants[0].stockMilli,19000);
    assert.equal((await req('/api/sync',{commands:[batch]},token)).body.state.products[0].variants[0].stockMilli,19000);
  }finally{app.close();Date.now=originalNow;}
});
