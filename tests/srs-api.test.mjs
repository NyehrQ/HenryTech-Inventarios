import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './srs-fixture.mjs';
import {applyCommand,emptyState} from '../shared/domain.mjs';
import {addProductDependencies} from '../shared/command-ids.mjs';
import {acceptSync,canDiscard} from '../web/connection.mjs';
const product={id:'collision-product',name:'Piña',category:'Alimentos',unit:'kg',expectedVersion:0,variants:[{id:'collision-variant',name:'Única',priceCents:100,stockMilli:1000,recipe:[],attributes:[]}]};
test('CA-26/34: coincidencia y referencias dependientes se resuelven en central; reintento idéntico no duplica',async()=>{
 const f=fixture();try{const one=f.seed('one',applyCommand(emptyState(),{id:'existing-operation',type:'product.save',data:product})),two=f.seed('two');const create={id:'new-product-operation',type:'product.save',data:{...product,create:true,name:'Nueva piña'}},adjust=addProductDependencies({id:'dependent-operation',type:'stock.adjust',data:{productId:product.id,variantId:product.variants[0].id,deltaMilli:2000,reason:'Ingreso'}},[create]);
 const first=await f.req('/api/sync',{commands:[create,adjust]},one.token);assert.equal(first.status,200);assert.equal(first.body.failure,null);assert.deepEqual(first.body.state.products.map(p=>[p.id,p.variants[0].stockMilli]),[['collision-product',1000],['collision-product-1',3000]]);assert.equal(first.body.idMappings[0].to,'collision-product-1');
 const retry=await f.req('/api/sync',{commands:[create,adjust]},one.token);assert.deepEqual(retry.body.state,first.body.state);assert.deepEqual(retry.body.idMappings,first.body.idMappings);const changed=await f.req('/api/sync',{commands:[{...create,data:{...create.data,name:'Otro contenido'}}]},one.token);assert.equal(changed.body.failure.code,'CONFLICT');
 assert.equal((await f.req('/api/sync',{commands:[adjust]},two.token)).body.failure.code,'CONFLICT');assert.equal((await f.req('/api/snapshot',undefined,two.token)).body.state.products.length,0);
 const cache={pending:[create,adjust],delivery:{[create.id]:'unknown',[adjust.id]:'unknown'}};assert.equal(canDiscard(cache,adjust),false);acceptSync(cache,{...first.body,accepted:[create.id],failure:{id:adjust.id,code:'CONFLICT',message:'Revisar'}});assert.equal(cache.pending[0].data.productId,'collision-product-1');assert.equal(cache.pending[0].productDependencies,undefined);assert.equal(canDiscard(cache,cache.pending[0]),true);
 }finally{f.close();}
});
test('Rangos SRS y recuperación de contraseña: enlaces de 2 h / 1 h y revocación de todas las sesiones y enlaces',async()=>{
 const f=fixture();try{for(const password of ['1234567','x'.repeat(41)])assert.equal((await f.req('/api/auth/signup',{email:'invalid@example.test',password})).status,400);
 const created=await f.req('/api/auth/signup',{email:'  Owner@Example.Test  ',password:'12345678'});assert.equal(created.status,201);assert.equal(created.body.user.email,'owner@example.test');const token=created.body.token,link=f.app.db.prepare('SELECT * FROM links').get();assert.ok(Math.abs(link.expires-Date.now()-7200000)<2000);const url=new URL(f.app.outbox[0].url);assert.equal((await f.req(url.pathname+url.search)).status,200);
 assert.equal((await f.req('/api/stores',{name:'x'.repeat(71)},token)).status,400);assert.equal((await f.req('/api/stores',{name:'x'.repeat(70)},token)).status,201);
 const actual=await f.req('/api/auth/reset',{email:'owner@example.test'}),missing=await f.req('/api/auth/reset',{email:'missing@example.test'});assert.deepEqual(actual.body,missing.body);const reset=new URL(f.app.outbox.at(-1).url);await f.req('/api/auth/reset',{email:'owner@example.test'});assert.ok(Math.abs(f.app.db.prepare("SELECT expires FROM links WHERE kind='reset'").get().expires-Date.now()-3600000)<2000);
 assert.equal((await f.req(reset.pathname+reset.search,{password:'new-pass-123'})).status,200);assert.equal((await f.req('/api/me',undefined,token)).status,401);assert.equal(f.app.db.prepare("SELECT count(*) n FROM links WHERE kind='reset'").get().n,0);assert.equal((await f.req(reset.pathname+reset.search,{password:'new-pass-123'})).status,400);
 }finally{f.close();}
});
test('Límites de lote y referencias de pago numéricas conservan ceros iniciales',async()=>{
 const f=fixture();try{const {token,storeId}=f.seed();assert.equal((await f.req('/api/sync',{commands:Array.from({length:51},()=>({}))},token)).status,400);assert.equal((await f.req('/api/sync',{commands:[],padding:'x'.repeat(1024*1024)},token)).status,400);
 const payment={id:'numeric-payment',storeId,periods:12,amountCents:1000000000001,reference:'0000012345'};const paid=await f.req('/admin/api/payment',payment,null,true);assert.equal(paid.status,200);assert.equal((await f.req('/admin/api/payment',payment,null,true)).body.period_end,paid.body.end);assert.equal(f.app.db.prepare('SELECT reference FROM payments').get().reference,'0000012345');assert.equal((await f.req('/admin/api/payment',{...payment,id:'invalid-reference',reference:'ABC'},null,true)).status,400);
 }finally{f.close();}
});
