import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,applyCommand,productionCost,variantCost} from '../shared/domain.mjs';
import {productGroups} from '../web/product-groups.mjs';
import {openCostEditor,readProductionForm} from '../web/cost-ui.mjs';
import {groupedCostProduct} from '../web/cost-products.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
const product={id:'product-001',name:'Remera',sku:'REM-S-NEGRO',category:'Indumentaria',unit:'un.',expectedVersion:0,variants:[{id:'variant-001',name:'S · Negro',attributes:[],priceCents:400000,stockMilli:10000,costCents:null,recipe:[]},{id:'variant-002',name:'M · Negro',attributes:[],priceCents:400000,stockMilli:7000,costCents:null,recipe:[]}]};
const costing={recipe:[{supplyId:'supply-tela',quantityMilli:1500}],extraCostCents:0,costing:{batchQuantity:100,fixedCosts:[{name:'Mano de obra fija',costCents:2000000}]}};
test('Agrupa el mismo producto aunque sus SKU sean por talle/color, sin modificar identidades ni registros',()=>{
  const a=structuredClone(product),b={...structuredClone(product),id:'product-002',sku:'REM-M-NEGRO',name:' remera ',variants:[{...product.variants[1],id:'variant-003'}]},other={...structuredClone(product),id:'product-003',category:'Otra categoría'};
  const original=structuredClone([a,b,other]),groups=productGroups([a,b,other]);
  assert.equal(groups.length,2);assert.equal(groups[0].products.length,2);assert.equal(groups[0].variants.length,3);assert.deepEqual([a,b,other],original);
  assert.deepEqual(groups[0].variants.map(x=>x.variant.id),['variant-001','variant-002','variant-003']);
});
test('Los costos fijos se reparten una sola vez por la cantidad del lote y los insumos son por prenda',()=>{
  const supplies=[{id:'supply-tela',costCents:100000}];
  assert.deepEqual(productionCost(costing,supplies),{materialsUnitCents:150000,extraUnitCents:0,batchQuantity:100,fixedTotalCents:2000000,fixedUnitCents:20000,unitCostCents:170000,totalCostCents:17000000});
  assert.equal(variantCost({...costing,costing:{...costing.costing,batchQuantity:200}},supplies),160000);
  assert.equal(variantCost({recipe:[],costCents:5678},supplies),5678);
  assert.throws(()=>productionCost({...costing,costing:{...costing.costing,batchQuantity:0}},supplies));
  const fixedOnly={recipe:[],costing:{batchQuantity:3,fixedCosts:[{name:'Trabajo',costCents:100}]}};
  const result=productionCost(fixedOnly,[]);assert.equal(result.unitCostCents,33);assert.equal(result.totalCostCents,100);
});
test('Guarda el lote, recalcula al actualizar insumos y conserva el cálculo desde clientes anteriores',()=>{
  let state=emptyState(),seq=0;const apply=(type,data)=>state=applyCommand(state,{id:'operation-'+(++seq),type,data});
  apply('supply.save',{id:'supply-tela',expectedVersion:0,name:'Tela',unit:'m',costCents:100000});
  const p=structuredClone(product);p.variants[0]={...p.variants[0],...costing};apply('product.save',p);
  assert.equal(state.products[0].variants[0].costCents,170000);
  apply('supply.save',{id:'supply-tela',expectedVersion:1,name:'Tela',unit:'m',costCents:200000,keepMargin:false});
  let saved=state.products[0];assert.equal(saved.variants[0].costCents,320000);assert.equal(saved.variants[0].priceCents,400000);assert.equal(saved.variants[0].stockMilli,10000);
  const oldClient=structuredClone(saved);delete oldClient.variants[0].costing;oldClient.expectedVersion=saved.version;oldClient.name='Remera editada';apply('product.save',oldClient);
  saved=state.products[0];assert.equal(saved.variants[0].costing.batchQuantity,100);assert.equal(saved.variants[0].costCents,320000);
  assert.ok(state.priceHistory.some(h=>h.oldCost===170000&&h.newCost===320000));
  const clear=structuredClone(saved);clear.expectedVersion=saved.version;Object.assign(clear.variants[0],{recipe:[],costing:null,extraCostCents:0,costCents:null});apply('product.save',clear);assert.equal(state.products[0].variants[0].costCents,null);
});
function choose(select,value){for(const option of select.options)option.selected=option.value===value;}
test('Aplicar un costo a todas las variantes del grupo conserva cada SKU, precio, stock e identidad',()=>{
  const a={...structuredClone(product),version:2},b={...structuredClone(product),id:'product-002',sku:'OTRO-SKU',version:5,variants:[{...structuredClone(product.variants[0]),stockMilli:9000}]};
  const editor=groupedCostProduct([a,b],b.id,b.variants[0].id);assert.equal(editor.product.variants.length,3);
  const saved={...editor.product,variants:editor.product.variants.map(v=>({...v,...costing,costCents:170000}))};
  const changes=editor.changes(saved);assert.equal(changes.length,2);assert.equal(changes[0].sku,a.sku);assert.equal(changes[1].sku,b.sku);assert.equal(changes[1].expectedVersion,5);assert.equal(changes[1].variants[0].id,b.variants[0].id);assert.equal(changes[1].variants[0].stockMilli,9000);assert.equal(changes[1].variants[0].priceCents,400000);
});
test('El cálculo separado permite cargar mano de obra fija y aplicarla a todas las variantes sin cambiar stock ni venta',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><dialog></dialog></body></html>');const before=globalThis.document;globalThis.document=document;
  let payload;try{
    const p={...structuredClone(product),version:1};
    openCostEditor({product:p,supplies:[{id:'supply-tela',name:'Tela',unit:'m',costCents:100000}],writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave:async data=>payload=data,onNewSupply(){}});
    let form=document.querySelector('form');choose(form.querySelector('[name=costMode]'),'production');form.querySelector('[name=costMode]').dispatchEvent(new window.Event('change',{bubbles:true}));
    form.querySelector('[name=batchQuantity]').value='100';form.querySelector('#add-production-supply').click();form.querySelector('[name=supplyQty]').value='1,5';form.querySelector('#add-fixed-cost').click();form.querySelector('[name=fixedName]').value='Mano de obra';form.querySelector('[name=fixedTotal]').value='20000';
    form.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(readProductionForm(form).costing.batchQuantity,100);assert.match(document.querySelector('#production-result').textContent,/1\.700,00/);
    choose(form.querySelector('[name=costTarget]'),'*');form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
    assert.ok(payload);assert.equal(payload.variants[0].costCents,170000);assert.equal(payload.variants[1].costCents,170000);assert.equal(payload.variants[0].stockMilli,10000);assert.equal(payload.variants[0].priceCents,400000);assert.equal(payload.expectedVersion,1);
    form.querySelector('[name=batchQuantity]').value='0';assert.throws(()=>readProductionForm(form));
    form.querySelector('[name=batchQuantity]').value='100';form.querySelector('#add-production-supply').click();assert.throws(()=>readProductionForm(form),/No repitas/);
  }finally{globalThis.document=before;}
});
test('Crear un insumo desde el cálculo conserva el lote, los gastos y las cantidades sin guardar todavía',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><dialog></dialog></body></html>');const before=globalThis.document;globalThis.document=document;
  try{
    let restore,saved=false;const supplies=[{id:'supply-tela',name:'Tela',unit:'m',costCents:100000}];
    openCostEditor({product:{...product,version:1},supplies,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave:()=>saved=true,onNewSupply:callback=>restore=callback});
    let form=document.querySelector('form');choose(form.querySelector('[name=costMode]'),'production');form.querySelector('[name=batchQuantity]').value='250';form.querySelector('#add-production-supply').click();form.querySelector('[name=supplyQty]').value='1,25';form.querySelector('#add-fixed-cost').click();form.querySelector('[name=fixedName]').value='Bordado';form.querySelector('[name=fixedTotal]').value='12345,67';form.querySelector('#create-production-supply').click();
    assert.ok(restore);assert.equal(saved,false);restore([...supplies,{id:'supply-hilo',name:'Hilo',unit:'cono',costCents:5000}],'supply-hilo');
    form=document.querySelector('form');assert.equal(form.querySelector('[name=batchQuantity]').value,'250');assert.equal(form.querySelector('[name=supplyQty]').value,'1,25');assert.equal(form.querySelector('[name=fixedName]').value,'Bordado');assert.equal(form.querySelector('[name=fixedTotal]').value,'12345,67');assert.equal(form.querySelectorAll('.production-recipe-row').length,2);assert.equal(saved,false);
  }finally{globalThis.document=before;}
});
