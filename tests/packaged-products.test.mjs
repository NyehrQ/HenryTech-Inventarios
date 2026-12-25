import test from 'node:test';
import assert from 'node:assert/strict';
import {packagedProduct} from '../server/packaged-products.mjs';
import {scan} from '../web/codes.mjs';

const code='7790895000997';
const miss=()=>Response.json({status:0},{status:404});
test('GTIN argentino, nombre en español y presentación sin repetir marca',async()=>{
  const result=await packagedProduct(code,url=>{
    assert.ok(url.startsWith('https://world.openfoodfacts.org/api/v2/product/'+code+'.json'));
    return Response.json({status:1,product:{code,product_name_es:'Coca Cola Original',brands:'Coca-Cola',quantity:'2,25 L'}});
  });
  assert.equal(result.product.name,'Coca Cola Original 2,25 L');
});
test('Sin consultas para QR arbitrarios y dígitos de control incorrectos',async()=>{
  let calls=0;
  for(const value of ['https://example.org','7790895000998','HT00001'])
    await packagedProduct(value,()=>{calls++;return miss()});
  assert.equal(calls,0);
});
test('Distingue ausencia, caída y coincidencia del segundo catálogo',async()=>{
  assert.equal((await packagedProduct(code,miss)).unavailable,false);
  assert.equal((await packagedProduct(code,()=>Response.error())).unavailable,true);
  const result=await packagedProduct(code,url=>url.includes('openbeautyfacts')?
    Response.json({status:1,product:{code,product_name:'Jabón'}}):miss());
  assert.equal(result.product.source,'Open Beauty Facts');
});
test('Alta solo por confirmación y sin duplicar el producto local',
  {skip:!process.env.HENRYTECH_UI_TEST_MODULE},async t=>{
    const {parseHTML}=await import(process.env.HENRYTECH_UI_TEST_MODULE);
    const {document}=parseHTML('<html><body></body></html>');
    globalThis.document=document;
    t.after(()=>{delete globalThis.document});
    const create=document.createElement.bind(document);
    document.createElement=name=>{
      const el=create(name);
      if(name==='dialog'){
        el.showModal=()=>{el.open=true};
        el.close=()=>{el.open=false;el.remove()};
      }
      return el;
    };
    let calls=0,added,selected;
    const products=[];
    async function run(result){
      await scan({products:()=>products,lookup:async()=>{calls++;return result},
        create:(value,item)=>{added={value,item}},select:item=>{selected=item}});
      document.querySelector('input').value=code;
      document.querySelector('form').onsubmit({preventDefault(){},stopPropagation(){}});
      await Promise.resolve();
      return document.querySelector('small').textContent;
    }
    assert.match(await run({product:null}),/Código no reconocido/);
    assert.equal(added,undefined);
    document.querySelector('.code-options button').click();
    assert.equal(added.value,code);
    assert.match(await run({unavailable:true}),/conexión/);
    document.querySelector('dialog').close();
    const product={name:'Galletitas',source:'Open Food Facts'};
    assert.match(await run({product}),/Galletitas/);
    document.querySelector('.code-options button').click();
    assert.equal(added.item,product);
    products.push({name:'Galletitas',sku:code,variants:[{id:'v'}]});
    assert.match(await run(),/Ya está/);
    document.querySelector('.code-options button').click();
    assert.equal(selected.p,products[0]);
    assert.equal(calls,3);
  });
