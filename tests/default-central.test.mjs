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

async function boot({saved=null,native=true,debug=false}={}) {
  const app={innerHTML:''}, calls=[];
  const context=vm.createContext({
    window:{HenryNative:native?{isLocalTesting:()=>debug}:undefined,addEventListener(){}},
    location:{origin:'https://web.example',hostname:'web.example'},
    document:{querySelector:selector=>selector==='#app'?app:{},addEventListener(){}},
    Date,Math,JSON,URL,performance,crypto,structuredClone,
    setInterval(){},setTimeout(){},clearTimeout(){},console
  });
  function module(values){const keys=Object.keys(values);return new vm.SyntheticModule(keys,function(){for(const key of keys)this.setExport(key,values[key]);},{context});}
  const modules={'./codes.mjs':module(await import('../web/codes.mjs')),'./account-delete-ui.mjs':module(await import('../web/account-delete-ui.mjs')),'./commercial-ui.mjs':module(commercialUI),'./pending-ui.mjs':module(pendingUI),'./reminders.mjs':module(reminders),'/shared/units.mjs':module(units),
    './product-groups.mjs':module(groups),'./cost-ui.mjs':module(costs),'./cost-products.mjs':module(costProducts),'./stock-ui.mjs':module(stockUI),'./sales-reports.mjs':module(salesReports),'./yield-costs.mjs':module(yieldCosts),'/shared/shop-profiles.mjs':module(shopProfiles),'./shop-profile-ui.mjs':module(shopUI),'./suggestions.mjs':module(suggestions),
    '/shared/domain.mjs':module(domain),
    './storage.mjs':module({load:async()=>structuredClone(saved),save:async()=>{}}),
    './connection.mjs':module({...connection,request:async(base)=>{calls.push(base);return {googleEnabled:false,production:false};}}),
    './bulk-ui.mjs':module({bulkVariantControls(){},addGeneratedVariants(){},applySharedVariantPrice(){},openProductImport(){}}),
    './product-import.mjs':module(productImport),
    './access.mjs':module(access)
  };
  const source=new vm.SourceTextModule(readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),{context});
  await source.link(specifier=>{assert.ok(modules[specifier],specifier);return modules[specifier];});
  await source.evaluate();
  return {html:app.innerHTML,calls};
}

test('Una instalación Android nueva abre el ingreso y consulta la central pública sin configuración',async()=>{
  const result=await boot();
  assert.match(result.html,/id="auth"/);
  assert.doesNotMatch(result.html,/id="setup"|Dirección de la central|Cambiar central/);
  assert.deepEqual(result.calls,['https://app.henrytech.com.ar']);
});
test('Una instalación anterior sin central también abre el ingreso',async()=>{
  const result=await boot({saved:{api:'',auth:null,base:domain.emptyState(),pending:[]}});
  assert.match(result.html,/id="auth"/);
  assert.deepEqual(result.calls,['https://app.henrytech.com.ar']);
});
test('Actualizar conserva la central ya elegida y las pruebas internas permiten cambiarla',async()=>{
  const result=await boot({saved:{api:'https://central-existente.example',auth:null,base:domain.emptyState(),pending:[]},debug:true});
  assert.deepEqual(result.calls,['https://central-existente.example']);
  assert.match(result.html,/Cambiar central/);
});
test('La versión web conserva su propio origen',async()=>{
  const result=await boot({native:false});
  assert.deepEqual(result.calls,['https://web.example']);
  assert.match(result.html,/id="auth"/);
});
