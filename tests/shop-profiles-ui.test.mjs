import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../shared/domain.mjs';
import {SHOP_CATEGORIES,shopProfile} from '../shared/shop-profiles.mjs';
import {openYieldForm,mountYieldCosts,openExpenseForm} from '../web/yield-costs.mjs';
import {profilePreference,shopCategoryField} from '../web/shop-profile-ui.mjs';
import {bulkVariantControls} from '../web/bulk-ui.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
test('Costos, insumos, presentaciones y gastos cambian con el rubro, sin ejemplos de otras actividades',{skip:!library},async()=>{
  const {parseHTML}=await import(library),prior=globalThis.document;
  try{for(const [category] of SHOP_CATEGORIES){const {document}=parseHTML('<html><body><div id="page"></div><dialog></dialog></body></html>');globalThis.document=document;const profile=shopProfile(category),state=emptyState();state.storeProfile={category,version:1};const common={state,writable:()=>true,dialog:(_,html)=>document.querySelector('dialog').innerHTML=html,onSave(){},onLegacy(){}};
      mountYieldCosts(document.querySelector('#page'),common);assert.match(document.querySelector('#page').textContent,new RegExp(profile.example.name));
      openYieldForm(common);const form=document.querySelector('#yield-cost-form');assert.equal(form.querySelector('[name=unit]').value,profile.outputUnit);assert.equal(form.querySelector('[name=entryPackage]').value,profile.packages[0]);assert.deepEqual([...form.querySelectorAll('#yield-supplies option')].map(o=>o.value),profile.supplies);
      if(category!=='kiosco')assert.doesNotMatch(form.innerHTML,/jugo/i);if(category==='otros')assert.doesNotMatch(form.innerHTML,/harina|tela|zapatilla/i);
      openExpenseForm(common);assert.equal(document.querySelector('[name=name]').getAttribute('placeholder'),profile.expenseExamples);
    }}finally{globalThis.document=prior;}
});
test('Alta exige elegir rubro y Mi cuenta permite guardarlo; atributos y variantes son contextuales',{skip:!library},async()=>{
  const {parseHTML}=await import(library);const {document}=parseHTML('<html><body>'+shopCategoryField()+profilePreference({storeProfile:{category:'panaderia',version:3}},()=>true)+bulkVariantControls('kiosco')+'</body></html>');
  const create=document.querySelector('select');assert.equal(create.hasAttribute("required"),true);assert.ok(create.querySelector('option[value=""]').hasAttribute('disabled'));
  const profile=document.querySelector('#shop-profile-form');assert.equal(profile.dataset.version,'3');assert.equal(profile.querySelector('select').value,'panaderia');assert.equal(profile.querySelector('.hint'),null);assert.doesNotMatch(profile.textContent,/Ejemplos y sugerencias|Adapta ejemplos|Presentaciones:/);
  assert.match(bulkVariantControls('indumentaria'),/placeholder="ej: S, M, L, o 1, 2, 3"/);
  assert.match(document.querySelector('.bulk-variants').textContent,/Presentación[\s\S]*Sabor/);assert.doesNotMatch(document.querySelector('.bulk-variants').textContent,/talle|color/i);
});
