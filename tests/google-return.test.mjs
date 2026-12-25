import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createService} from '../server/server.mjs';

test('El retorno real de Google oculta el comprobante visible y mantiene estado, secreto de dispositivo y uso único',async()=>{
  const originalFetch=globalThis.fetch;const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const jwk=publicKey.export({format:'jwk'});jwk.kid='return-test-key';jwk.alg='RS256';let nonce;
  globalThis.fetch=async url=>{
    if(url==='https://www.googleapis.com/oauth2/v3/certs')return {ok:true,json:async()=>({keys:[jwk]})};
    assert.equal(url,'https://oauth2.googleapis.com/token');const header=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid})).toString('base64url'),body=Buffer.from(JSON.stringify({iss:'https://accounts.google.com',aud:'test-client',sub:'test-new-user',email:'new@example.test',email_verified:true,nonce,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600})).toString('base64url');const jwt=header+'.'+body+'.'+sign('RSA-SHA256',Buffer.from(header+'.'+body),privateKey).toString('base64url');return {ok:true,json:async()=>({id_token:jwt})};
  };
  const app=createService({dbPath:':memory:',dataDir:'.',adminKey:'test-key-12345678901234567890123456',production:false,googleClient:'test-client',googleSecret:'test-secret',publicUrl:'https://central.example'});
  async function request(url,data){const req=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);Object.assign(req,{url,method:data===undefined?'GET':'POST',headers:{},socket:{remoteAddress:'127.0.0.1'}});let status,body;await app.handle(req,{setHeader(){},writeHead(n){status=n;},end(value){body=value.toString();}},false);try{body=JSON.parse(body);}catch{}return {status,body};}
  try{
    const started=await request('/api/auth/google/start',{});assert.equal(started.status,200);const flow=started.body,authUrl=new URL(flow.url);nonce=authUrl.searchParams.get('nonce');
    assert.equal((await request('/oauth/google/callback?state=invalid&code=code')).status,400);
    const callback='/oauth/google/callback?state='+authUrl.searchParams.get('state')+'&code=code';const returned=await request(callback);assert.equal(returned.status,200);
    const link=returned.body.match(/id="google-app-return" href="([^"]+)"/);assert.ok(link);const appLink=new URL(link[1]);const ticket=appLink.searchParams.get('ticket');
    assert.ok(ticket.length>30);assert.ok(!returned.body.replace(/<[^>]*>/g,'').includes(ticket));assert.match(returned.body,/\/web\/google-return\.mjs/);
    assert.equal((await request(callback)).status,400);
    assert.equal((await request('/api/auth/google/exchange',{id:flow.id,secret:'wrong-device-secret',ticket})).status,400);
    const exchanged=await request('/api/auth/google/exchange',{id:flow.id,secret:flow.secret,ticket});assert.equal(exchanged.status,200);assert.equal(exchanged.body.user.verified,true);
    assert.equal((await request('/api/auth/google/exchange',{id:flow.id,secret:flow.secret,ticket})).status,400);
  }finally{app.close();globalThis.fetch=originalFetch;}
});
