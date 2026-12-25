import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createService} from '../server/server.mjs';
import {hash} from '../server/auth.mjs';
import {DAY} from '../shared/domain.mjs';
test('Alta y perfil persisten por tienda, sincronizan entre sesiones y no alteran prueba ni pagos',async()=>{
  const app=createService({dbPath:':memory:',dataDir:'.',adminKey:'test-admin-shop-profiles-1234567890',production:false,publicUrl:'https://fixture.example'}),now=Date.now(),token=suffix=>'fixture-session-for-shop-categories-'+suffix;
  for(const suffix of ['one','two','old']){const id='profile-user-'+suffix;app.db.prepare('INSERT INTO users(id,email,verified,created_at) VALUES(?,?,1,?)').run(id,suffix+'@example.test',now);app.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token(suffix)),id,now+DAY);}
  async function req(route,data,suffix='one'){const request=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(request,{url:route,method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+token(suffix)},socket:{remoteAddress:'127.0.0.1'}});let status,body;await app.handle(request,{setHeader(){},writeHead(s){status=s;},end(b){body=JSON.parse(b.toString());}},false);return {status,body};}
  try{assert.equal((await req('/api/stores',{name:'Primera',category:'invalida'})).status,400);const first=await req('/api/stores',{name:'Primera',category:'indumentaria'});assert.equal(first.status,201);assert.equal(first.body.store.category,'indumentaria');assert.equal(first.body.state.storeProfile.version,1);
    const second=await req('/api/stores',{name:'Segunda',category:'kiosco'},'two');assert.equal(second.status,201);const legacy=await req('/api/stores',{name:'Cliente anterior'},'old');assert.equal(legacy.body.store.category,'otros');
    const operation={id:'profile-sync-operation',type:'store.profile.save',data:{category:'zapateria',expectedVersion:1}};const changed=await req('/api/sync',{commands:[operation]});assert.deepEqual(changed.body.accepted,[operation.id]);assert.equal(changed.body.store.category,'zapateria');assert.equal(changed.body.store.trialEnd,first.body.store.trialEnd);assert.equal(changed.body.store.paidUntil,first.body.store.paidUntil);assert.equal(changed.body.license.canWrite,true);
    assert.equal((await req('/api/me')).body.state.storeProfile.category,'zapateria');assert.equal((await req('/api/snapshot',undefined,'two')).body.store.category,'kiosco');assert.equal(app.db.prepare('SELECT COUNT(*) n FROM payments').get().n,0);
    const stale=await req('/api/sync',{commands:[{...operation,id:'profile-stale-operation'}]});assert.equal(stale.body.failure.code,'CONFLICT');assert.equal(stale.body.state.storeProfile.category,'zapateria');
  }finally{app.close();}
});
