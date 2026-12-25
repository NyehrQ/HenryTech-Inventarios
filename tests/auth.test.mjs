import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {passwordHash,passwordCheck,verifyGoogle} from '../server/auth.mjs';
test('Password hashes are salted and reject wrong credentials',async()=>{const a=await passwordHash('Correct-password-2026!'),b=await passwordHash('Correct-password-2026!');assert.notEqual(a,b);assert.equal(await passwordCheck('Correct-password-2026!',a),true);assert.equal(await passwordCheck('Wrong-password',a),false);assert.equal(await passwordCheck('Any-password',null),false);await assert.rejects(()=>passwordHash('short'));});
test('Google identity validation checks cryptographic signature, audience, issuer, expiry and nonce',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const jwk=publicKey.export({format:'jwk'});jwk.kid='test-google-key';jwk.alg='RS256';const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{assert.equal(url,'https://www.googleapis.com/oauth2/v3/certs');return {ok:true,json:async()=>({keys:[jwk]})};};
  const base={iss:'https://accounts.google.com',aud:'client-id',sub:'subject-123',email:'test@example.test',email_verified:true,nonce:'unique-nonce',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600};
  function jwt(payload){const h=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid})).toString('base64url'),p=Buffer.from(JSON.stringify(payload)).toString('base64url');return h+'.'+p+'.'+sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url');}
  try{const valid=jwt(base);assert.equal((await verifyGoogle(valid,'client-id','unique-nonce')).sub,base.sub);for(const patch of [{aud:'attacker'},{iss:'https://evil.example'},{exp:1},{nonce:'reused'},{email_verified:false}])await assert.rejects(()=>verifyGoogle(jwt({...base,...patch}),'client-id','unique-nonce'));const parts=valid.split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);await assert.rejects(()=>verifyGoogle(parts.join('.'),'client-id','unique-nonce'));}finally{globalThis.fetch=originalFetch;}
});
