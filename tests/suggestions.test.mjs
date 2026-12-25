import test from 'node:test';
import assert from 'node:assert/strict';
import {bindSuggestions} from '../web/suggestions.mjs';
const library=process.env.HENRYTECH_UI_TEST_MODULE;
test('Las sugerencias filtran texto y se seleccionan sin enviar el formulario',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><form><label>Insumo<input name="supply" list="supplies"></label><datalist id="supplies"><option value="Harina"><option value="Levadura"><option value="Azúcar"></datalist></form></body></html>'),form=document.querySelector('form'),input=form.querySelector('input');let submits=0,changes=0;
  form.addEventListener('submit',e=>{e.preventDefault();submits++;});input.addEventListener('change',()=>changes++);bindSuggestions(form);input.value='HA';input.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(form.querySelectorAll('[role=option]').length,1);assert.equal(form.querySelector('[role=option]').textContent,'Harina');assert.equal(input.getAttribute('aria-expanded'),'true');form.querySelector('[role=option]').click();assert.equal(input.value,'Harina');assert.equal(changes,1);assert.equal(submits,0);assert.equal(input.getAttribute('aria-expanded'),'false');
});
test('Se puede escribir un término propio y añadir controles sin duplicar las sugerencias existentes',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><form><label>Producto<input list="products"></label><datalist id="products"><option value="Remera"><option value="Buzo"></datalist></form></body></html>'),form=document.querySelector('form');bindSuggestions(form);const input=form.querySelector('input');input.value='Producto personalizado';input.dispatchEvent(new window.Event('input'));assert.equal(input.value,'Producto personalizado');assert.equal(input.getAttribute('aria-expanded'),'false');
  form.insertAdjacentHTML('beforeend','<label>Otro producto<input list="products"></label>');bindSuggestions(form);assert.equal(form.querySelectorAll('.input-suggestions').length,2);assert.equal(form.querySelectorAll('.suggestion-field').length,2);
});
test('Escape cierra las sugerencias manteniendo lo escrito',{skip:!library},async()=>{
  const {parseHTML}=await import(library),{document,window}=parseHTML('<html><body><form><label>Presentación<input list="packages"></label><datalist id="packages"><option value="Caja"><option value="Paquete"></datalist></form></body></html>'),form=document.querySelector('form');bindSuggestions(form);const input=form.querySelector('input');input.value='ca';input.dispatchEvent(new window.Event('input'));assert.equal(input.getAttribute('aria-expanded'),'true');const event=new window.Event('keydown');event.key='Escape';input.dispatchEvent(event);assert.equal(input.getAttribute('aria-expanded'),'false');assert.equal(input.value,'ca');
});
