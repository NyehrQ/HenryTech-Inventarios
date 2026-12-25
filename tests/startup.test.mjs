import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startCentral} from '../scripts/run-central.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
test('El arranque directo inicia API y administración en loopback y conserva el acceso privado',async()=>{
  const temporary=mkdtempSync(path.join(root,'.startup-test-'));
  const service=startCentral({root:temporary,loadEnvironment:false,apiPort:0,adminPort:0,quiet:true,serviceOptions:{dbPath:':memory:',production:false,publicUrl:'https://fixture.example',adminKey:'startup-test-only-key-12345678901234567890'}});
  try{
    await Promise.all([once(service.api,'listening'),once(service.central,'listening')]);
    assert.equal(service.api.address().address,'127.0.0.1');assert.equal(service.central.address().address,'127.0.0.1');
    const origin='http://127.0.0.1:'+service.api.address().port,adminOrigin='http://127.0.0.1:'+service.central.address().port;
    const response=await fetch(origin+'/health');assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
    assert.equal((await fetch(origin+'/admin/index.html')).status,404);assert.equal((await fetch(adminOrigin+'/admin/index.html')).status,200);
    assert.equal(readFileSync(path.join(temporary,'.runtime','central-url.txt'),'utf8'),adminOrigin+'/#'+service.adminKey);
  }finally{service.close();assert.ok(path.resolve(temporary).startsWith(root+path.sep+'.startup-test-'));rmSync(temporary,{recursive:true,force:true});}
});
