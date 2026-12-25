import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as domain from '../shared/domain.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
async function fixture(base=domain.emptyState(),store=true,accessLicense,request=async()=>{throw new Error('Sin red de prueba');}){
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><div id="app"></div><dialog id="dialog"></dialog><div id="toast"></div></body></html>');
  const dialog=document.querySelector('dialog');dialog.showModal=function(){this.open=true;};dialog.close=function(){this.open=false;};
  const now=Date.now();let saved;
  const cache={api:'https://app.henrytech.com.ar',auth:{token:'fixture-token',user:{id:'fixture-user',email:'fixture@example.test',verified:true}},base,pending:[],store:store?{id:'fixture-store',name:'Prueba'}:null,license:accessLicense??domain.license({trialEnd:now+domain.DAY},now),lastTime:now};
  window.HenryNative={trustedNow:()=>now,acceptServerTime(){}};
  class FormValues{constructor(form){this.values=[...form.querySelectorAll('input,select')].filter(el=>el.name&&!el.disabled&&(!['checkbox','radio'].includes(el.type)||el.checked)).map(el=>[el.name,el.value]);}[Symbol.iterator](){return this.values[Symbol.iterator]();}}
  const context=vm.createContext({window,document,FormData:FormValues,location:{origin:'https://app.henrytech.local',hostname:'app.henrytech.local'},Date,Math,JSON,URL,performance,crypto,structuredClone,TextEncoder,setInterval(){},setTimeout(){},clearTimeout(){},console});
  const module=values=>new vm.SyntheticModule(Object.keys(values),function(){for(const [name,value]of Object.entries(values))this.setExport(name,value);},{context});
  const modules={};for(const virtual of ['./codes.mjs','./account-delete-ui.mjs','/shared/domain.mjs','./access.mjs','./product-import.mjs','./bulk-ui.mjs','./product-groups.mjs','./cost-ui.mjs','./cost-products.mjs','./stock-ui.mjs','./sales-reports.mjs','./yield-costs.mjs','/shared/shop-profiles.mjs','./shop-profile-ui.mjs','./suggestions.mjs','./commercial-ui.mjs','./pending-ui.mjs','./reminders.mjs','/shared/units.mjs']){const file=virtual.startsWith('/shared/')?'..'+virtual:'../web/'+virtual.slice(2);modules[virtual]=module(await import(file));}
  modules['./connection.mjs']=module({...await import('../web/connection.mjs'),request});
  modules['./storage.mjs']=module({load:async()=>structuredClone(cache),save:async value=>saved=structuredClone(value)});
  const app=new vm.SourceTextModule(readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),{context});await app.link(name=>modules[name]);await app.evaluate();
  return {document,window,get saved(){return saved;},async flush(){for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));}};
}
const submit=(f,form)=>form.dispatchEvent(new f.window.Event('submit',{bubbles:true,cancelable:true}));
const input=(f,form,name,value)=>{const el=form.querySelector('[name='+name+']');el.value=value;el.dispatchEvent(new f.window.Event('input',{bubbles:true}));return el;};
test('Una carga posterior al vencimiento de la gracia se guarda localmente durante las 72 horas y conserva su permiso para sincronizar',{skip:!library},async()=>{
  const issued=Date.now()-2*domain.DAY,authorization={...domain.license({trialEnd:issued-domain.GRACE+1000},issued),offlinePermit:'fixture-signed-offline-permit'};
  const f=await fixture(domain.emptyState(),true,authorization),d=f.document;assert.equal(d.querySelector('[data-action=new-product]').disabled,false);d.querySelector('[data-action=new-product]').click();const form=d.querySelector('#product-form');input(f,form,'name','Muñeca sin conexión');input(f,form,'category','Diseños');input(f,form,'unit','unidades');input(f,form,'vprice','1200');input(f,form,'vstock','3');submit(f,form);await f.flush();assert.equal(f.saved.pending.length,1);assert.equal(f.saved.pending[0].offlinePermit,authorization.offlinePermit);assert.ok(f.saved.pending[0].createdAt<authorization.offlineUntil);assert.match(d.querySelector('#inventory-list').textContent,/Muñeca sin conexión/);assert.doesNotMatch(d.querySelector('#toast').textContent,/central|conexión/i);
});
test('Producto sin variantes permite precio y stock, oculta controles redundantes y guarda ñ',{skip:!library},async()=>{
  const f=await fixture(),d=f.document;d.querySelector('[data-action=new-product]').click();const form=d.querySelector('#product-form');
  assert.ok(form.querySelector('.simple-product'));assert.equal(form.querySelector('#variant-stock-grid'),null);assert.equal(form.querySelector('#add-variant-button').hidden,true);assert.equal(form.querySelector('#variant-data-title').hidden,true);
  assert.equal(form.querySelector('.bulk-variants summary').textContent,'Añadir variantes');assert.doesNotMatch(form.textContent,/Stock inicial por variante|usá «Única»|Crear variantes en lote/);
  input(f,form,'name','Muñeca de paño');input(f,form,'category','Diseños');input(f,form,'unit','unidades');input(f,form,'vprice','1250,50');input(f,form,'vstock','3,5');submit(f,form);await f.flush();
  assert.ok(f.saved);const result=domain.replay(f.saved.base,f.saved.pending);assert.equal(result.conflicts.length,0);const p=result.state.products[0];assert.equal(p.name,'Muñeca de paño');assert.equal(p.variants.length,1);assert.equal(p.variants[0].priceCents,125050);assert.equal(p.variants[0].stockMilli,3500);
});
test('Las variantes nuevas reciben stock y permiten cambiarlo individualmente sin una fila Única',{skip:!library},async()=>{
  const f=await fixture(),d=f.document;d.querySelector('[data-action=new-product]').click();const form=d.querySelector('#product-form');
  input(f,form,'name','Piñata');input(f,form,'category','Diseños');input(f,form,'unit','unidades');input(f,form,'vprice','1200');input(f,form,'vstock','7');input(f,form,'bulkSizes','Pequeña, Grande');input(f,form,'bulkColors','Rojo');input(f,form,'bulkPrice','1200');
  d.querySelector('[data-action=generate-variants]').click();assert.equal(form.querySelectorAll('.variant').length,2);assert.equal(form.querySelector('.simple-product'),null);assert.equal(form.querySelector('#add-variant-button').hidden,false);assert.equal(form.querySelector('#variant-data-title').hidden,false);
  const variants=form.querySelectorAll('.variant');assert.deepEqual([...variants].map(variant=>variant.querySelector('[name=vstock]').value),['7','7']);assert.equal(form.querySelector('[name=attrname]'),null);variants[1].querySelector('[name=vstock]').value='2';submit(f,form);await f.flush();
  const result=domain.replay(f.saved.base,f.saved.pending);assert.equal(result.conflicts.length,0);assert.deepEqual(result.state.products[0].variants.map(v=>v.stockMilli),[7000,2000]);assert.deepEqual(result.state.products[0].variants.map(v=>v.priceCents),[120000,120000]);
});
test('Convertir producto simple existente a variantes conserva su identidad, stock y ajuste pendiente',{skip:!library},async()=>{
  const base=domain.applyCommand(domain.emptyState(),{id:'operation-fixture',type:'product.save',data:{id:'product-fixture',expectedVersion:0,name:'Paño',category:'Tela',unit:'m',variants:[{id:'variant-fixture',name:'Única',attributes:[],recipe:[],costCents:3000,priceCents:10000,stockMilli:5000}]}});
  const f=await fixture(base),d=f.document;d.querySelector('[data-action=product]').click();d.querySelector('[data-action=edit-product]').click();const form=d.querySelector('#product-form');
  assert.equal(form.querySelectorAll('[name=vstock]').length,1);assert.equal(form.querySelector('[name=variantStock]'),null);assert.doesNotMatch(form.textContent,/Stock actual|Sumar o restar stock/);
  input(f,form,'vstock','7');input(f,form,'bulkSizes','Pequeño, Grande');input(f,form,'bulkColors','');d.querySelector('[data-action=generate-variants]').click();assert.equal(form.querySelectorAll('.variant').length,2);submit(f,form);await f.flush();
  const result=domain.replay(f.saved.base,f.saved.pending);assert.equal(result.conflicts.length,0);const variants=result.state.products[0].variants;assert.equal(variants[0].id,'variant-fixture');assert.equal(variants[0].stockMilli,7000);assert.equal(variants[0].costCents,3000);assert.equal(variants[1].stockMilli,0);
});
test('Archivados ofrece desarchivar y el inventario permite eliminar con confirmación',{skip:!library},async()=>{
  const base=domain.applyCommand(domain.emptyState(),{id:'operation-fixture',type:'product.save',data:{id:'product-fixture',expectedVersion:0,name:'Muñeca',category:'Diseños',archived:true,variants:[{id:'variant-fixture',name:'Única',attributes:[],recipe:[],priceCents:10000,stockMilli:5000}]}});
  const f=await fixture(base),d=f.document;d.querySelector('[data-tab=account]').click();d.querySelector('[data-action=archived]').click();assert.ok(d.querySelector('[data-action=delete-product]'));d.querySelector('[data-action=restore-product]').click();await f.flush();
  d.querySelector('[data-tab=inventory]').click();assert.ok(d.querySelector('[data-action=product]'));d.querySelector('[data-action=product]').click();d.querySelector('[data-action=delete-product]').click();assert.match(d.querySelector('dialog').textContent,/ventas y el historial se conservan/);assert.equal(f.saved.pending.length,1);
  const deleteForm=d.querySelector('#product-delete-form');input(f,deleteForm,'confirm','ELIMINAR');submit(f,deleteForm);await f.flush();assert.equal(f.saved.pending.length,2);assert.equal(d.querySelector('[data-action=product]'),null);d.querySelector('[data-tab=account]').click();d.querySelector('[data-action=archived]').click();assert.match(d.querySelector('dialog').textContent,/No hay productos archivados/);
});
test('El alta muestra únicamente el dato de quince días y el rubro no añade ejemplos',{skip:!library},async()=>{
  const f=await fixture(domain.emptyState(),false),text=f.document.querySelector('.auth-card .muted').textContent;assert.equal(text,'Tenés 15 días de prueba.');assert.equal(f.document.querySelector('#shop-category-preview'),null);
});

test('Alta confirma el rubro y entra al inventario con las acciones adicionales plegadas',{skip:!library},async()=>{
  const state=domain.emptyState(),store={id:'fixture-store',name:'Tienda'},license=domain.license({trialEnd:Date.now()+domain.DAY});
  let creation;
  const f=await fixture(state,false,undefined,async (origin,route,{data}={})=>{
    if(route==='/api/stores')creation=data;
    return {store,state,license};
  });
  const form=f.document.querySelector('#store');
  input(f,form,'name','Tienda');
  form.querySelector('[name=shopCategory] option[value=kiosco]').selected=true;
  submit(f,form);
  await f.flush();
  assert.equal(creation.category,'kiosco');
  assert.equal(f.document.querySelector('h1').textContent,'Mi inventario');
  const menu=f.document.querySelector('.inventory-actions');
  assert.equal(menu.hasAttribute('open'),false);
  assert.ok(menu.querySelector('[data-action=stock-picker]'));
  assert.ok(menu.querySelector('[data-action=import-products]'));
});

test('Las variantes nuevas aparecen debajo y admiten precio vacío o un precio común explícito',{skip:!library},async()=>{
  const f=await fixture(),d=f.document;
  d.querySelector('[data-action=new-product]').click();
  const form=d.querySelector('#product-form'),unit=form.querySelector('[name=unit]');
  assert.equal(unit.value,'');
  assert.match(unit.getAttribute('placeholder'),/Litros, gramos, unidades, sobres/);
  input(f,form,'name','Té');input(f,form,'category','Alimentos');input(f,form,'unit','sobres');
  input(f,form,'bulkSizes','Chico, Grande');
  d.querySelector('[data-action=generate-variants]').click();
  assert.equal(form.querySelector('.bulk-variants').nextElementSibling.id,'variant-data-title');
  const prices=[...form.querySelectorAll('#variants [name=vprice]')];
  assert.deepEqual(prices.map(field=>field.value),['','']);
  input(f,form,'bulkPrice','25,50');
  d.querySelector('[data-action=same-variant-price]').click();
  assert.deepEqual(prices.map(field=>field.value),['25,50','25,50']);
  prices[1].value='';
  submit(f,form);await f.flush();
  const product=domain.replay(f.saved.base,f.saved.pending).state.products[0];
  assert.deepEqual(product.variants.map(v=>v.priceCents),[2550,null]);
});

test('Eliminar cuenta queda separado y la confirmación exige elegir el alcance',{skip:!library},async()=>{
  const f=await fixture(),d=f.document;
  d.querySelector('[data-tab=account]').click();
  assert.match(d.querySelector('#page').lastElementChild.textContent,/Cuenta y privacidad/);
  const button=d.querySelector('[data-action=delete-account]');
  assert.equal(button.textContent,'Eliminar cuenta');
  assert.equal(button.closest('section').nextElementSibling,d.querySelector('#page').lastElementChild);
  button.click();
  const options=[...d.querySelectorAll('#delete-form [name=mode]')];
  assert.deepEqual(options.map(option=>option.value),['keep','full']);
  assert.equal(options.some(option=>option.hasAttribute('checked')),false);
  assert.ok(d.querySelector('#delete-form [name=confirm][required]'));
});

test('Editar stock usa un único total junto al precio y no lo vuelve a sumar al guardar',{skip:!library},async()=>{
  let base=domain.applyCommand(domain.emptyState(),{id:'operation-stock',type:'product.save',data:{id:'product-stock',expectedVersion:0,name:'Paño',category:'Tela',unit:'m',variants:[{id:'variant-stock',name:'Única',attributes:[],recipe:[],priceCents:10000,stockMilli:5000}]}});
  for(const total of ['5','8,5','0']){
    const f=await fixture(base),d=f.document;d.querySelector('[data-action=product]').click();d.querySelector('[data-action=edit-product]').click();const form=d.querySelector('#product-form'),stock=form.querySelector('[name=vstock]');
    assert.equal(form.querySelectorAll('[name=vstock]').length,1);assert.equal(form.querySelector('[name=variantStock]'),null);assert.equal(stock.readOnly,undefined);assert.equal(stock.hasAttribute('readonly'),false);assert.ok(stock.closest('.grid2').querySelector('[name=vprice]'));
    const reason=form.querySelector('[name=stockReason]');assert.equal(reason.value,'Actualización de stock');reason.value='';input(f,form,'vstock',total);submit(f,form);await f.flush();const result=domain.replay(f.saved.base,f.saved.pending);assert.equal(result.conflicts.length,0);assert.equal(result.state.products[0].variants[0].stockMilli,domain.decimal(total,3));assert.equal(f.saved.pending.at(-1).data.stockReason,'Actualización de stock');base=result.state;
  }
});
