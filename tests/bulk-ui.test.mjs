import test from 'node:test';
import assert from 'node:assert/strict';
import {openProductImport,bulkVariantControls,addGeneratedVariants} from '../web/bulk-ui.mjs';
import {templateWorkbook} from '../web/product-import.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
async function waitFor(predicate){for(let i=0;i<100;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,20));}assert.fail('La interfaz no terminó la operación.');}

test('El selector muestra vista previa y solo importa tras confirmar; un archivo inválido bloquea el guardado',{skip:!library},async()=>{
  const {parseHTML}=await import(library);const {document,window}=parseHTML('<html><body><dialog id="dialog"></dialog></body></html>');
  const priorDocument=globalThis.document;globalThis.document=document;
  let saved=null;try{
    openProductImport({dialog:(_,html)=>{document.querySelector('dialog').innerHTML=html;},writable:()=>true,existing:()=>[],onImport:async products=>{saved=products;},notify(){}});
    const input=document.querySelector('input[type=file]'),submit=document.querySelector('#confirm-product-import');assert.equal(submit.disabled,true);assert.equal(saved,null);
    const data=await templateWorkbook();Object.defineProperty(input,'files',{value:[{name:'productos.xlsx',size:data.byteLength,arrayBuffer:async()=>data}],configurable:true});input.dispatchEvent(new window.Event('change'));
    await waitFor(()=>submit.disabled===false);assert.equal(document.querySelectorAll('tbody tr').length,3);assert.equal(saved,null);
    assert.equal(document.querySelectorAll('#import-products-preview .product-group').length,1);assert.equal(document.querySelector('#import-products-preview .product-group').hasAttribute('open'),false);
    document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>saved!==null);assert.equal(saved.length,1);assert.equal(saved[0].variants.length,3);
    Object.defineProperty(input,'files',{value:[{name:'archivo.pdf',size:10}],configurable:true});input.dispatchEvent(new window.Event('change'));await waitFor(()=>document.querySelector('.form-error').textContent.includes('xlsx'));assert.equal(submit.disabled,true);
  }finally{globalThis.document=priorDocument;}
});
test('El generador copia el stock inicial del producto nuevo a las seis combinaciones',{skip:!library},async()=>{
  const {parseHTML}=await import(library);const {document}=parseHTML('<html><body><form>'+bulkVariantControls()+'<div id="variants"><section class="variant" data-simple="true" data-existing="false"></section></div></form></body></html>');
  const form=document.querySelector('form');form.querySelector('[name=bulkSizes]').value='S,M,L';form.querySelector('[name=bulkColors]').value='Negro,Blanco';form.querySelector('[name=bulkPrice]').value='15000';
  const placeholder={id:'variant_initial',name:'Única',attributes:[],recipe:[],priceCents:1500000,stockMilli:3000,costCents:null};let generated=[];
  const count=addGeneratedVariants(form,()=>[placeholder],v=>{generated.push(v);return '<section class="variant" data-id="'+v.id+'">'+v.name+'</section>';});assert.equal(count,6);assert.equal(form.querySelectorAll('.variant').length,6);assert.match(form.textContent,/L · Blanco/);assert.deepEqual(generated.map(v=>v.stockMilli),[3000,3000,3000,3000,3000,3000]);assert.equal(generated[0].priceCents,1500000);
});
