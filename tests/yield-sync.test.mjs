import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createService} from '../server/server.mjs';
import {hash} from '../server/auth.mjs';
import {emptyState,DAY} from '../shared/domain.mjs';
test('Central sincroniza cálculos y gastos sin duplicar, conserva aislamiento y rechaza nuevas cargas al suspender',async()=>{
  const app=createService({dbPath:':memory:',dataDir:'.',adminKey:'fixture-admin-12345678901234567890',production:false,publicUrl:'https://fixture.example'}),now=Date.now();
  for(const suffix of ['one','two']){const user='fixture-user-'+suffix,store='fixture-store-'+suffix;app.db.prepare('INSERT INTO users(id,email,verified,created_at) VALUES(?,?,1,?)').run(user,suffix+'@example.test',now);app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash('fixture-session-token-for-isolated-tests-'+suffix),user,now+DAY);app.db.prepare('INSERT INTO stores(id,owner_id,name,trial_end,created_at,state) VALUES(?,?,?,?,?,?)').run(store,user,'Tienda '+suffix,now+15*DAY,now,JSON.stringify(emptyState()));}
  async function req(route,data,token='fixture-session-token-for-isolated-tests-one',admin=false){const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,...(admin?{'x-admin-key':app.adminKey}:{})},socket:{remoteAddress:'127.0.0.1'}});let body,status;await app.handle(request,{setHeader(){},writeHead(s){status=s;},end(b){body=JSON.parse(b.toString());}},admin);return {status,body};}
  try{
    const sheet={id:'sync-sheet-operation',type:'costSheet.save',data:{id:'sync-sheet-one',expectedVersion:0,name:'Jugo sin inventario',unit:'jugos',entries:[{id:'sync-entry-one',name:'Caja de jugos',package:'Caja de 12',totalCents:2400000,yieldMilli:12000}],linkedProductId:null,linkedVariantIds:[]}};
    const expense={id:'sync-expense-operation',type:'expense.save',data:{id:'sync-expense-one',expectedVersion:0,name:'Alquiler',category:'alquiler',amountCents:10000000,frequency:'monthly',startsOn:'2026-11-01'}};
    const result=await req('/api/sync',{commands:[sheet,expense]});assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(result.body.accepted,[sheet.id,expense.id]);assert.equal(result.body.state.costSheets[0].unitCostCents,200000);assert.equal(result.body.state.products.length,0);
    assert.equal((await req('/api/sync',{commands:[sheet,expense]})).body.state.expenses.length,1);
    const other=await req('/api/snapshot',undefined,'fixture-session-token-for-isolated-tests-two');assert.equal(other.body.state.costSheets.length,0);assert.equal(other.body.state.expenses.length,0);
    await req('/admin/api/block',{storeId:'fixture-store-one',blocked:true,reason:'Prueba aislada'},'',true);
    const refused=await req('/api/sync',{commands:[{...expense,id:'sync-expense-new',data:{...expense.data,id:'sync-expense-new'}}]});assert.equal(refused.body.failure.code,'READ_ONLY');assert.equal(refused.body.state.expenses.length,1);assert.equal((await req('/api/snapshot')).status,200);
  }finally{app.close();}
});
