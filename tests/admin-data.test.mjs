import test from 'node:test';
import assert from 'node:assert/strict';
import {mountStoreData} from '../admin/store-data.mjs';
import {emptyState} from '../shared/domain.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
test('El visor central permite buscar todas las tablas y guardar el respaldo en la PC sin cambiar los registros',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><div id="host"></div></body></html>'),state=emptyState();state.products=[{id:'fixture-product',name:'Remera de niña',sku:'NIÑA',variants:[{stockMilli:5000,priceCents:10000}]}];state.sales=[{id:'fixture-sale',customer:'Cliente',totalCents:10000}];const before=structuredClone(state);let storeId;
  const host=document.querySelector('#host');mountStoreData(host,{snapshot:{store:{id:'fixture-store'},state,backups:[]},onBackup:async id=>{storeId=id;return {createdAt:Date.now(),path:'C:\\Henrytech\\respaldos\\tienda-fixture.sqlite',bytes:8192};}});
  assert.match(host.querySelector('#store-data-records').textContent,/Remera de niña/);const search=host.querySelector('#store-data-search');search.value='no existe';search.dispatchEvent(new window.Event('input'));assert.match(host.querySelector('#store-data-records').textContent,/No hay registros/);search.value='';search.dispatchEvent(new window.Event('input'));
  const select=host.querySelector('#store-data-collection');select.querySelector('[value=sales]').selected=true;select.dispatchEvent(new window.Event('change'));assert.match(host.querySelector('#store-data-records').textContent,/Cliente/);
  host.querySelector('#backup-store-data').click();await new Promise(resolve=>setImmediate(resolve));assert.equal(storeId,'fixture-store');assert.match(host.querySelector('#store-backup-result').textContent,/Respaldo guardado/);assert.deepEqual(state,before);
});
