import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,applyCommand,replay} from '../shared/domain.mjs';
import {refreshVariantStock,syncInitialStock,stockAdjustments,openStockEditor} from '../web/stock-ui.mjs';
import {productGroups} from '../web/product-groups.mjs';
import {suspensionControls,suspensionRequest} from '../admin/access-controls.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
const product={id:'product-stock',expectedVersion:0,name:'Remera',category:'Indumentaria',sku:'REM',unit:'un.',variants:['S · Negro','M · Negro','L · Blanco'].map((name,i)=>({id:'variant-stock-'+i,name,priceCents:100000,stockMilli:(i+1)*1000,costCents:null,recipe:[],attributes:[]}))};
const command=(type,data,id='stock-operation')=>({id,type,data});
function initial(){return applyCommand(emptyState(),command('product.save',structuredClone(product),'product-operation'));}
test('Cada variante recibe su cantidad; un ingreso inválido se rechaza íntegro y no altera precios ni costos',()=>{
  const original=initial(),data={lines:product.variants.map((v,i)=>({productId:product.id,variantId:v.id,deltaMilli:(i+1)*2000})),reason:'Reposición por variante'};
  const result=applyCommand(original,command('stock.batch',data));
  assert.deepEqual(result.products[0].variants.map(v=>v.stockMilli),[3000,6000,9000]);assert.deepEqual(original.products[0].variants.map(v=>v.stockMilli),[1000,2000,3000]);assert.equal(result.products[0].variants[0].priceCents,100000);assert.match(result.activity.at(-1).summary,/Stock en 3 variantes/);
  const bad=structuredClone(data);bad.lines[2].deltaMilli=-10000;assert.throws(()=>applyCommand(original,command('stock.batch',bad)));assert.deepEqual(original.products[0].variants.map(v=>v.stockMilli),[1000,2000,3000]);
  assert.throws(()=>applyCommand(original,command('stock.batch',{...data,lines:[data.lines[0],data.lines[0]]})),/No repitas/);
  const queued=replay(original,[command('stock.batch',data)]);assert.equal(queued.conflicts.length,0);assert.equal(queued.state.products[0].variants[1].stockMilli,6000);
});
test('Editar un producto admite sumar stock por variante y rechaza una edición con ajustes parciales',()=>{
  const original=initial(),edit={...structuredClone(product),expectedVersion:1,stockAdjustments:[{variantId:product.variants[0].id,deltaMilli:5000},{variantId:product.variants[1].id,deltaMilli:-1000}],stockReason:'Reposición y recuento'};
  const result=applyCommand(original,command('product.save',edit));assert.deepEqual(result.products[0].variants.map(v=>v.stockMilli),[6000,1000,3000]);
  edit.stockAdjustments[1].deltaMilli=-5000;assert.throws(()=>applyCommand(original,command('product.save',edit)));assert.deepEqual(original.products[0].variants.map(v=>v.stockMilli),[1000,2000,3000]);
  edit.stockAdjustments[1].deltaMilli=-1000;edit.stockReason='';assert.throws(()=>applyCommand(original,command('product.save',edit)));
});
test('La grilla de carga inicial acepta cantidades diferentes y conserva lo escrito al agregar variantes',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document}=parseHTML('<html><body><form><div id="variant-stock-grid"></div><div id="variants"></div></form></body></html>');
  const form=document.querySelector('form'),section=(i,existing=false)=>'<details class="variant" data-id="variant-stock-'+i+'" data-existing="'+existing+'"><input name="vname" value="Talle '+i+'"><input name="vstock" value="0"></details>';
  form.querySelector('#variants').innerHTML=section(0)+section(1);refreshVariantStock(form);
  const inputs=form.querySelectorAll('[data-stock-variant]');inputs[0].value='3';inputs[1].value='12,5';syncInitialStock(form);
  assert.deepEqual([...form.querySelectorAll('[name=vstock]')].map(el=>el.value),['3','12,5']);
  form.querySelector('#variants').insertAdjacentHTML('beforeend',section(2,true));refreshVariantStock(form);
  assert.deepEqual([...form.querySelectorAll('[data-stock-variant]')].map(el=>el.value),['3','12,5','0']);form.querySelector('[data-existing=true][data-stock-variant]').value='7';assert.deepEqual(stockAdjustments(form),[{variantId:'variant-stock-2',deltaMilli:7000}]);
});
test('La reposición muestra todas las variantes, conserva ceros y envía un único registro con cantidades individuales',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><dialog></dialog></body></html>'),before=globalThis.document;globalThis.document=document;let saved;
  try{
    const group=productGroups(initial().products)[0];
    openStockEditor({group,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave:async data=>saved=data});
    const form=document.querySelector('form'),reason=form.querySelector('[name=reason]'),inputs=form.querySelectorAll('[data-stock-product]');assert.equal(inputs.length,3);assert.equal(reason.value,'Actualización de stock');assert.equal(reason.hasAttribute('required'),false);reason.value='  ';inputs[0].value='5';inputs[1].value='8';inputs[2].value='0';form.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.match(inputs[0].closest('label').textContent,/Queda: 6/);
    form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(saved.lines.map(l=>l.deltaMilli),[5000,8000]);assert.equal(saved.reason,'Actualización de stock');
    assert.throws(()=>openStockEditor({group,writable:()=>false,dialog(){},onSave(){}}),/consulta/);
  }finally{globalThis.document=before;}
});
test('La central prepara motivos de suspensión sin modificar pagos; rehabilitar requiere una acción explícita',{skip:!library},async()=>{
  const {parseHTML}=await import(library),store={id:'store-matt',blocked:false};
  const {document}=parseHTML('<html><body>'+suspensionControls(store)+'</body></html>'),form=document.querySelector('#block');
  assert.throws(()=>suspensionRequest(form,store),/Elegí el motivo/);
  form.querySelector('option[value=test]').selected=true;form.querySelector('[name=reason]').value='Prueba con mi teléfono';
  const request=suspensionRequest(form,store);assert.equal(request.storeId,store.id);assert.equal(request.blocked,true);assert.match(request.reason,/Prueba temporal/);assert.equal(store.blocked,false);
  const restored=parseHTML('<html><body>'+suspensionControls({...store,blocked:true})+'</body></html>').document.querySelector('#block');assert.equal(suspensionRequest(restored,{...store,blocked:true}).blocked,false);
});
