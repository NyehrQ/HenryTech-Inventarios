import test from 'node:test';
import assert from 'node:assert/strict';
import {openYieldForm,readYieldForm,mountYieldCosts,openExpenseForm,readExpenseForm} from '../web/yield-costs.mjs';
import {mountSalesReports} from '../web/sales-reports.mjs';
import {emptyState,applyCommand} from '../shared/domain.mjs';
import {businessDate} from '../shared/reports.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;

test('Elegir producto completa nombre y unidad sin pedirlos de nuevo; cada insumo se carga una vez',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><dialog></dialog></body></html>'),prior=globalThis.document;globalThis.document=document;
  try{
    const state=applyCommand(emptyState(),{id:'product-cost-operation',type:'product.save',data:{id:'product-fixture',name:'Remera',unit:'prenda',category:'Indumentaria',expectedVersion:0,variants:[{id:'variant-fixture',name:'Única',priceCents:10000,stockMilli:0,attributes:[],recipe:[]}]}});let saved;
    openYieldForm({state,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave:async(type,data)=>saved={type,data}});
    const form=document.querySelector('#yield-cost-form'),toggle=form.querySelector('[name=linkInventory]'),search=form.querySelector('[name=inventoryProductSearch]');assert.equal(form.querySelectorAll('[name=linkedProductId]').length,1);
    toggle.checked=true;toggle.dispatchEvent(new window.Event('change',{bubbles:true}));search.value='Rem';search.dispatchEvent(new window.Event('input',{bubbles:true}));const suggestion=[...form.querySelectorAll('.input-suggestions button')].find(button=>button.textContent==='Remera');assert.ok(suggestion);suggestion.click();
    assert.equal(form.querySelector('#yield-product-name').hidden,true);assert.equal(form.querySelector('[name=name]').value,'Remera');assert.equal(form.querySelector('[name=unit]').value,'prenda');assert.equal(form.querySelector('#yield-variant-label').hidden,true);
    for(const name of ['entryName','entryPackage','entryTotal','entryYield'])assert.equal(form.querySelectorAll('[name='+name+']').length,1);
    form.querySelector('[name=entryName]').value='Tela';form.querySelector('[name=entryTotal]').value='300000';form.querySelector('[name=entryYield]').value='60';form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
    assert.equal(saved.data.linkedProductId,'product-fixture');assert.deepEqual(saved.data.linkedVariantIds,['variant-fixture']);const result=applyCommand(state,{id:'save-cost-operation',type:saved.type,data:saved.data});assert.equal(result.products[0].variants[0].costCents,500000);
    toggle.checked=false;toggle.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(form.querySelector('#yield-product-name').hidden,false);assert.equal(readYieldForm(form,state.products).linkedProductId,null);assert.equal(form.querySelector('[name=entryTotal]').value,'300000');
    const sheet={...result.costSheets[0],name:'Mi cálculo anterior',unit:'unidad especial'};openYieldForm({sheet,state:result,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave(){}});const reopened=readYieldForm(document.querySelector('form'),state.products);assert.equal(reopened.name,'Mi cálculo anterior');assert.equal(reopened.unit,'unidad especial');assert.deepEqual(reopened.entries,sheet.entries);
  }finally{globalThis.document=prior;}
});
test('La interfaz costea varios insumos sin inventario y no registra compras al guardar el cálculo',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><dialog></dialog></body></html>'),prior=globalThis.document;globalThis.document=document;let saved;
  try{const state=emptyState();openYieldForm({state,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave:async(type,data)=>saved={type,data}});
    const form=document.querySelector('form'),entry=form.querySelector('.yield-entry');form.querySelector('[name=name]').value='Remera futura';form.querySelector('[name=unit]').value='prendas';entry.querySelector('[name=entryName]').value='Tela';entry.querySelector('[name=entryTotal]').value='300000';entry.querySelector('[name=entryYield]').value='60';form.querySelector('#add-yield-entry').click();const second=form.querySelectorAll('.yield-entry')[1];second.querySelector('[name=entryName]').value='Hilo';second.querySelector('[name=entryTotal]').value='12000';second.querySelector('[name=entryYield]').value='120';form.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.match(form.querySelector('#yield-total').textContent,/5\.100,00/);assert.equal(readYieldForm(form,[]).linkedProductId,null);form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
    assert.equal(saved.type,'costSheet.save');const result=applyCommand(state,{id:'ui-cost-operation',type:saved.type,data:saved.data});assert.equal(result.costSheets[0].unitCostCents,510000);assert.equal(result.products.length,0);assert.equal(result.expenses.length,0);
  }finally{globalThis.document=prior;}
});
test('Los gastos fijos permiten importe mensual y rango de meses; la vista de balance usa los registros',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><div id="page"></div><dialog></dialog></body></html>'),prior=globalThis.document;globalThis.document=document;
  try{let saved;openExpenseForm({writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,expense:{name:'Alquiler',amountCents:15000000,frequency:'monthly',category:'alquiler'},onSave:async(type,data)=>saved={type,data}});
    const form=document.querySelector('form');assert.equal(form.querySelector('[name=endsMonth]').disabled,false);assert.equal(readExpenseForm(form).frequency,'monthly');form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));assert.equal(saved.type,'expense.save');
    const state=applyCommand(emptyState(),{id:'ui-expense-operation',type:saved.type,data:saved.data});mountYieldCosts(document.querySelector('#page'),{state,writable:()=>true,dialog(){},onSave(){},onLegacy(){}});document.querySelector('[data-cost-view=balance]').click();assert.match(document.querySelector('#yield-cost-content').textContent,/150\.000,00/);assert.match(document.querySelector('#yield-cost-content').textContent,/Balance mensual estimado/);
  }finally{globalThis.document=prior;}
});
test('La pantalla de ventas cambia entre semana y mes y filtra productos vendidos',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><div id="page"></div></body></html>');const state=emptyState(),today=businessDate();state.products=[{id:'ui-product-one',name:'Remera',category:'Ropa',unit:'un.',variants:[]}];state.sales=[{id:'ui-sale-one',status:'confirmada',recordedAt:Date.parse(today+'T15:00:00Z'),customer:'Prueba',subtotalCents:200000,discountCents:0,totalCents:200000,lines:[{productId:'ui-product-one',productName:'Remera',variantId:'ui-variant-one',variantName:'M',quantityMilli:2000,priceCents:100000,totalCents:200000,costCents:null}]}];
  const host=document.querySelector('#page');mountSalesReports(host,state,'');assert.match(host.textContent,/2\.000,00/);const period=host.querySelector('#sales-period');period.querySelector('[value=week]').selected=true;period.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(host.querySelectorAll('.chart-column').length,7);
  const product=host.querySelector('#sales-product');product.querySelector('[value=ui-product-one]').selected=true;product.dispatchEvent(new window.Event('change',{bubbles:true}));assert.match(host.textContent,/del producto filtrado/);
  assert.equal(host.querySelector('[style]'),null);assert.ok([...host.querySelectorAll('.chart-column rect')].some(rect=>Number(rect.getAttribute('height'))>0));
});
