import test from 'node:test';
import assert from 'node:assert/strict';
import {centralOrigin,connectCentral,request,CONNECTION_ERROR} from '../web/connection.mjs';

test('Release requires HTTPS; local testing allows only loopback HTTP and rejects the admin port',()=>{
  assert.equal(centralOrigin('https://gestion.example/'),'https://gestion.example');
  assert.throws(()=>centralOrigin('http://127.0.0.1:8787'),/HTTPS/);
  assert.equal(centralOrigin('http://127.0.0.1:8787',{allowLocalHttp:true}),'http://127.0.0.1:8787');
  for(const url of ['http://10.0.2.2:8787','http://192.168.1.5:8787','http://example.com']) assert.throws(()=>centralOrigin(url,{allowLocalHttp:true}),/HTTPS/);
  assert.throws(()=>centralOrigin('http://localhost:8788',{allowLocalHttp:true}),/administración/);
  for(const url of ['https://user:password@example.com','https://example.com/path','https://example.com/?key=secret','https://example.com/#secret']) assert.throws(()=>centralOrigin(url),/dominio/);
});

test('Failed connection or invalid server never overwrites the saved central',async()=>{
  let saved='https://old.example';
  const persist=async origin=>{saved=origin;};
  await assert.rejects(connectCentral('https://new.example',{persist,fetcher:async()=>{throw new TypeError('Failed to fetch');}}),{message:CONNECTION_ERROR});
  assert.equal(saved,'https://old.example');
  await assert.rejects(connectCentral('https://new.example',{persist,fetcher:async()=>new Response('{}')}),/no corresponde/);
  assert.equal(saved,'https://old.example');
  await connectCentral('https://new.example',{persist,fetcher:async()=>Response.json({production:true,googleEnabled:false})});
  assert.equal(saved,'https://new.example');
});

test('Transport and invalid responses use requested wording, while API validation errors are retained',async()=>{
  await assert.rejects(request('https://central.example','/api/auth/signup',{fetcher:async()=>new Response('<html>Error</html>')}),{message:'Error del sistema al intentar ingresar'});
  await assert.rejects(request('https://central.example','/api/auth/signup',{fetcher:async()=>Response.json({error:'Contraseña inválida',code:'VALIDATION'},{status:400})}),{message:'Contraseña inválida',code:'VALIDATION'});
});
