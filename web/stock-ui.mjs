import {shopProfile} from '../shared/shop-profiles.mjs';
import {check,decimal,quantity} from '../shared/domain.mjs';
export const DEFAULT_STOCK_REASON='Actualización de stock';
export const stockReason=value=>value?.trim()||DEFAULT_STOCK_REASON;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function refreshVariantStock(form){
  const grid=form.querySelector('#variant-stock-grid');if(!grid)return;
  const prior=new Map([...grid.querySelectorAll('[data-stock-variant]')].map(el=>[el.dataset.stockVariant,el.value]));
  grid.innerHTML=[...form.querySelectorAll('.variant')].map(el=>{
    const id=el.dataset.id,existing=el.dataset.existing==='true',name=el.querySelector('[name=vname]').value,stock=el.querySelector('[name=vstock]').value;
    return '<label class="variant-stock-cell"><span><b>'+esc(name||'Sin nombre')+'</b><small>'+(existing?'Actual: '+quantity(decimal(stock,3)):'Stock inicial')+'</small></span><input name="variantStock" data-stock-variant="'+id+'" data-existing="'+existing+'" value="'+esc(prior.get(id)??(existing?'0':stock))+'" inputmode="decimal" aria-label="'+esc((existing?'Sumar o restar stock de ':'Stock inicial de ')+name)+'"></label>';
  }).join('');
}
export function syncInitialStock(form){
  for(const input of form.querySelectorAll('[data-stock-variant]')){
    if(input.dataset.existing==='true')continue;
    const variant=[...form.querySelectorAll('.variant')].find(el=>el.dataset.id===input.dataset.stockVariant);
    if(variant)variant.querySelector('[name=vstock]').value=input.value;
  }
}
export function stockAdjustments(form){
  return [...form.querySelectorAll('[data-stock-variant][data-existing=true]')].map(input=>({variantId:input.dataset.stockVariant,deltaMilli:input.dataset.stockMode==='total'?decimal(input.value,3)-Number(input.dataset.stockCurrent):decimal(input.value||'0',3,true)})).filter(line=>line.deltaMilli!==0);
}
export function readStockEntries(form){
  const lines=[...form.querySelectorAll('[data-stock-product]')].map(input=>({productId:input.dataset.stockProduct,variantId:input.dataset.stockVariant,deltaMilli:decimal(input.value||'0',3)*(input.closest('label').querySelector('[name=stockDirection]')?.value==='restar'?-1:1)})).filter(line=>line.deltaMilli!==0);
  check(lines.length,'Ingresá una cantidad en al menos una variante.');check(lines.length<=500,'Ingresá hasta 500 variantes por vez.');
  const reason=stockReason(form.querySelector('[name=reason]').value);
  check(reason.length<=300,'El motivo admite hasta 300 caracteres.');
  return {lines,reason};
}
export function openStockEditor({group,writable,dialog,onSave,category='otros',draft=null,document:doc=globalThis.document}){
  const profile=shopProfile(category);
  check(writable(),'La tienda está en modo consulta.');
  dialog('Cargar stock por variante','<form id="variant-stock-form"><h3>'+esc(group.name)+'</h3><p class="hint">Ingresá una cantidad distinta para cada '+esc(profile.variantDescription)+'. Cero deja esa variante igual. Elegí Sumar o Restar y escribí cantidades positivas.</p><div class="stock-entry-list">'+group.variants.map(({product:p,variant:v})=>'<label class="stock-entry"><span><b>'+esc(v.name)+'</b><small>'+esc(p.sku?'SKU: '+p.sku+' · ':'')+'Actual: '+quantity(v.stockMilli)+' '+esc(group.unit)+'</small></span><input name="variantDelta" data-stock-product="'+p.id+'" data-stock-variant="'+v.id+'" data-stock-current="'+v.stockMilli+'" inputmode="decimal" value="0" aria-label="Sumar o restar '+esc(v.name)+(p.sku?' · '+esc(p.sku):'')+'"><small class="stock-result"></small></label>').join('')+'</div><label>Motivo (opcional)<input name="reason" value="'+DEFAULT_STOCK_REASON+'" maxlength="300"></label><p class="form-error" role="alert"></p><button class="wide">Registrar stock por variante</button></form>');
  const form=doc.querySelector('#variant-stock-form'),error=form.querySelector('.form-error');
  for(const input of form.querySelectorAll('[data-stock-product]')){const select=doc.createElement('select');select.name='stockDirection';select.setAttribute('aria-label','Operación para '+input.getAttribute('aria-label'));select.innerHTML='<option value="sumar">Sumar</option><option value="restar">Restar</option>';input.before(select);const line=draft?.lines?.find(l=>l.productId===input.dataset.stockProduct&&l.variantId===input.dataset.stockVariant);if(line){input.value=Math.abs(line.deltaMilli)/1000;select.value=line.deltaMilli<0?'restar':'sumar';}}
  if(draft)form.querySelector('[name=reason]').value=stockReason(draft.reason);
  function preview(){for(const input of form.querySelectorAll('[data-stock-product]')){const output=input.closest('label').querySelector('.stock-result');try{const total=Number(input.dataset.stockCurrent)+decimal(input.value||'0',3)*(input.closest('label').querySelector('[name=stockDirection]').value==='restar'?-1:1);output.textContent=total<0?'No puede quedar negativo':'Queda: '+quantity(total)+' '+group.unit;}catch(e){output.textContent=e.message;}}}
  form.addEventListener('input',preview);
  form.addEventListener('change',preview);
  form.addEventListener('submit',async e=>{e.preventDefault();e.stopPropagation();const submit=form.querySelector('button');submit.disabled=true;error.textContent='';try{check(writable(),'La tienda está en modo consulta.');await onSave(readStockEntries(form));}catch(e){error.textContent=e.message;submit.disabled=!writable();}});
  preview();
}
