import * as commercialUI from '../web/commercial-ui.mjs';
import * as pendingUI from '../web/pending-ui.mjs';
import * as reminders from '../web/reminders.mjs';
import * as units from '../shared/units.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as domain from '../shared/domain.mjs';
import * as connection from '../web/connection.mjs';
import * as productImport from '../web/product-import.mjs';
import * as bulk from '../web/bulk-ui.mjs';
import * as access from '../web/access.mjs';
import * as groups from '../web/product-groups.mjs';
import * as costs from '../web/cost-ui.mjs';
import * as costProducts from '../web/cost-products.mjs';
import * as stockUI from '../web/stock-ui.mjs';
import * as salesReports from '../web/sales-reports.mjs';
import * as yieldCosts from '../web/yield-costs.mjs';
import * as shopProfiles from '../shared/shop-profiles.mjs';
import * as shopUI from '../web/shop-profile-ui.mjs';
import * as suggestions from '../web/suggestions.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;

test('La interfaz permite 72 horas tras vencer la gracia, muestra banner cerrable después de 48 horas y conserva consulta y exportación',{skip:!library},async()=>{
  const {parseHTML}=await import(library);const {document,window}=parseHTML('<html><body><div id="app"></div><dialog id="dialog"></dialog><div id="toast"></div></body></html>');
  const end=Date.UTC(2026,10,20,12),issued=end+domain.GRACE-1000;let now=issued;const intervals=[];let exported;
  const pending={id:'review-operation',type:'product.save',createdAt:now,data:{id:'review-product',expectedVersion:0,name:'Producto local',sku:'LOCAL',category:'Gomas propias',unit:'un.',variants:[{id:'review-variant',name:'M · Azul',priceCents:150000,stockMilli:10000,costCents:50000,attributes:[],recipe:[]}]}};
  const cache={api:'https://app.henrytech.com.ar',auth:{token:'test-only-session',user:{id:'review-user',email:'local@example.test',verified:true}},base:domain.emptyState(),pending:[pending],store:{id:'review-store',name:'Tienda local'},license:domain.license({trialEnd:end},issued),showCosts:false,lastTime:now};
  window.HenryNative={isLocalTesting:()=>false,trustedNow:()=>now};
  const context=vm.createContext({window,document,location:{origin:'https://app.henrytech.local',hostname:'app.henrytech.local'},Date,Math,JSON,URL,performance,crypto,structuredClone,TextEncoder,setInterval:(fn,ms)=>intervals.push({fn,ms}),setTimeout(){},clearTimeout(){},console});
  function module(values){const names=Object.keys(values);return new vm.SyntheticModule(names,function(){for(const name of names)this.setExport(name,values[name]);},{context});}
  const modules={'./codes.mjs':module(await import('../web/codes.mjs')),'./account-delete-ui.mjs':module(await import('../web/account-delete-ui.mjs')),'./commercial-ui.mjs':module(commercialUI),'./pending-ui.mjs':module(pendingUI),'./reminders.mjs':module(reminders),'/shared/units.mjs':module(units),
    './product-groups.mjs':module(groups),'./cost-ui.mjs':module(costs),'./cost-products.mjs':module(costProducts),'./stock-ui.mjs':module(stockUI),'./sales-reports.mjs':module(salesReports),'./yield-costs.mjs':module(yieldCosts),'/shared/shop-profiles.mjs':module(shopProfiles),'./shop-profile-ui.mjs':module(shopUI),'./suggestions.mjs':module(suggestions),'/shared/domain.mjs':module(domain),'./access.mjs':module(access),'./product-import.mjs':module(productImport),'./bulk-ui.mjs':module(bulk),
    './connection.mjs':module({...connection,request:async()=>{const error=new Error('No debe verse este aviso de conexión');error.code='UNAVAILABLE';throw error;}}),
    './storage.mjs':module({load:async()=>structuredClone(cache),save:async()=>{},exportFile:(name,value)=>{exported=structuredClone(value);}})
  };
  const app=new vm.SourceTextModule(readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),{context});await app.link(name=>modules[name]);await app.evaluate();
  assert.match(document.querySelector('#inventory-list').textContent,/Producto local/);assert.doesNotMatch(document.querySelector('#access-notices').textContent,/central|conexión/i);
  const tick=intervals.find(i=>i.ms===60000).fn;
  now=issued+2*domain.DAY-1;tick();assert.doesNotMatch(document.querySelector('#access-notices').textContent,/Modo sin conexión/);now=issued+2*domain.DAY;tick();assert.match(document.querySelector('#access-notices').textContent,/Modo sin conexión/);document.querySelector('[data-action=dismiss-offline]').click();await new Promise(resolve=>setImmediate(resolve));now=issued+3*domain.DAY-1;tick();assert.equal(document.querySelector('[data-action=new-product]').disabled,false);assert.doesNotMatch(document.querySelector('#access-notices').textContent,/Modo sin conexión/);
  now=issued+3*domain.DAY;tick();assert.match(document.querySelector('#access-notices').textContent,/consultar y exportar/);assert.equal(document.querySelector('[data-action=new-product]').disabled,true);
  document.querySelector('[data-tab=account]').dispatchEvent(new window.Event('click',{bubbles:true}));
  assert.equal(document.querySelector('#access-phase').textContent,'Solo consulta');
  document.querySelector('[data-action=sync]').dispatchEvent(new window.Event('click',{bubbles:true}));await new Promise(resolve=>setImmediate(resolve));assert.equal(document.querySelector('#toast').textContent,'');
  document.querySelector('[data-action=export]').dispatchEvent(new window.Event('click',{bubbles:true}));
  assert.ok(exported);assert.equal(exported.data.products[0].name,'Producto local');assert.equal(exported.pending.length,1);assert.equal(exported.pending[0].id,pending.id);
});
