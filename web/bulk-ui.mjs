import {shopProfile} from '../shared/shop-profiles.mjs';
import {check,decimal,salePrice,quantity} from '../shared/domain.mjs';
import {productGroups} from './product-groups.mjs';
import {readProductFile,generateVariants,templateWorkbook} from './product-import.mjs';
import {exportBinary} from './storage.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function bulkVariantControls(category='otros',copyInitialStock=false) {
  const profile=shopProfile(category);
  const sizeExample=category==='indumentaria'?'ej: S, M, L, o 1, 2, 3':profile.axisValues[0].join(', ');
  return `<details class="bulk-variants"><summary>Añadir variantes</summary>
    <div class="grid2"><label>${esc(profile.axes[0])} · valores separados por coma<input name="bulkSizes" placeholder="${esc(sizeExample)}"></label>
    <label>${esc(profile.axes[1])} · valores separados por coma<input name="bulkColors" placeholder="${esc(profile.axisValues[1].join(', '))}"></label></div>
    ${copyInitialStock?'<p class="hint" data-initial-variant-stock>El stock inicial se copia a cada variante. Podés ajustar cada cantidad antes de guardar.</p>':''}
    <div class="shared-variant-price"><label>Precio para las variantes ($, opcional)<input name="bulkPrice" inputmode="decimal" placeholder="Ej. 1500"></label>
    <button type="button" class="secondary small" data-action="same-variant-price" disabled>Mismo precio a cada variante</button></div>
    <button type="button" class="secondary" data-action="generate-variants">Crear variantes</button></details>`;
}
export function applySharedVariantPrice(form) {
  const price=form.querySelector('[name=bulkPrice]').value.trim();
  check(price,'Ingresá el precio que querés copiar a las variantes.');
  decimal(price);
  for (const field of form.querySelectorAll('#variants [name=vprice]')) field.value=price;
}
export function addGeneratedVariants(form,readVariants,variantHtml,category='otros'){
  const all=readVariants(form),sections=[...form.querySelectorAll('.variant')];
  const simple=all.length===1&&sections[0].dataset.simple==='true';
  const placeholder=simple&&sections[0].dataset.existing!=='true';
  const existing=simple?[]:all;
  const value=name=>form.querySelector('[name='+name+']').value;
  const variants=generateVariants({sizes:value('bulkSizes'),colors:value('bulkColors'),price:value('bulkPrice'),stock:0,cost:'',existing,attributeNames:shopProfile(category).axes});
  if(placeholder){
    for(const variant of variants)variant.stockMilli=all[0].stockMilli;
    variants[0].priceCents??=all[0].priceCents;
    sections[0].remove();
    form.querySelector('[data-initial-variant-stock]')?.remove();
  }
  let adjustment,baseline;
  if(simple&&!placeholder){const stock=sections[0].querySelector('[data-stock-variant]');adjustment=stock?.value;baseline=stock?.dataset.stockCurrent;variants[0]={...all[0],...variants[0],id:all[0].id,stockMilli:all[0].stockMilli,priceCents:variants[0].priceCents??all[0].priceCents};sections[0].remove();}
  form.querySelector('#variants').insertAdjacentHTML('beforeend',variants.map((v,i)=>variantHtml(v,simple&&!placeholder&&i===0)).join(''));
  if(adjustment!==undefined){const input=form.querySelector('[data-stock-variant]');if(input){input.value=adjustment;if(baseline!==undefined)input.dataset.stockCurrent=baseline;}}
  return variants.length;
}
export function openProductImport({dialog,writable,existing,onImport,notify,category='otros'}){
  const profile=shopProfile(category);
  check(writable(),'La tienda está en modo consulta.');
  dialog('Importar productos desde Excel','<form id="bulk-import-form"><p>Elegí un Excel .xlsx o CSV con una fila por variante. Las filas con el mismo SKU se guardan juntas. En la vista previa y el inventario, los registros con el mismo nombre, categoría y unidad se muestran agrupados, conservando sus SKU.</p><p class="hint">Encabezados en la primera fila: Producto, SKU, Categoría, Unidad, '+profile.axes.map(esc).join(', ')+', Precio, Stock y Costo. Producto es obligatorio. Precio y costo son opcionales. Se lee la primera hoja, con valores sin fórmulas. Hasta 5 MB, 500 productos y 5.000 filas.</p><button type="button" id="download-product-template" class="secondary">Descargar plantilla Excel</button><label>Archivo de productos<input id="import-products-file" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" required></label><div id="import-products-preview" aria-live="polite"></div><p class="form-error" role="alert"></p><button id="confirm-product-import" disabled>Importar productos</button></form>');
  const form=document.querySelector('#bulk-import-form'),input=form.querySelector('input[type=file]'),preview=form.querySelector('#import-products-preview'),submit=form.querySelector('#confirm-product-import'),error=form.querySelector('.form-error');
  let plan=null,selection=0;
  form.querySelector('#download-product-template').addEventListener('click',async e=>{
    e.preventDefault();const button=e.currentTarget;button.disabled=true;
    try{exportBinary('Henrytech_Plantilla_Productos.xlsx',await templateWorkbook(category),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');notify('La plantilla incluye ejemplos: reemplazalos por tus productos.');}catch(err){error.textContent=err.message;}finally{button.disabled=false;}
  });
  input.addEventListener('change',async()=>{
    const version=++selection;plan=null;submit.disabled=true;error.textContent='';preview.textContent='Leyendo archivo…';
    try{
      check(input.files?.[0],'Elegí un archivo.');const loaded=await readProductFile(input.files[0],existing()),products=Array.isArray(loaded)?loaded:loaded.products;
      if(version!==selection||!form.isConnected)return;
      plan=loaded;const groups=productGroups(products),variants=products.flatMap(p=>p.variants),sample=groups.slice(0,100);
      preview.innerHTML='<div class="notice">'+groups.length+' producto'+(groups.length===1?'':'s')+' · '+variants.length+' variantes'+(!Array.isArray(plan)?' · '+plan.supplies.length+' insumos':'')+'. Desplegá cada producto para revisar sus talles, colores y SKU. Se agregan registros nuevos; no se reemplazan los existentes.</div>'+sample.map(g=>'<details class="product-group import-group"><summary><b>'+esc(g.name)+'</b><small>'+g.variants.length+' variantes · '+esc(g.category)+'</small></summary><div class="table-wrap"><table><thead><tr><th>SKU</th><th>Variante</th><th>Precio</th><th>Stock</th></tr></thead><tbody>'+g.variants.slice(0,100).map(({product:p,variant:v})=>'<tr><td>'+esc(p.sku)+'</td><td>'+esc(v.name)+'</td><td>'+salePrice(v.priceCents)+'</td><td>'+quantity(v.stockMilli)+'</td></tr>').join('')+'</tbody></table></div>'+(g.variants.length>100?'<p class="hint">Se muestran las primeras 100 variantes de este producto.</p>':'')+'</details>').join('')+(groups.length>100?'<p class="hint">Se muestran los primeros 100 productos. Se importará todo el archivo validado.</p>':'');submit.textContent='Importar '+groups.length+' producto'+(groups.length===1?'':'s');submit.disabled=false;
    }catch(err){if(version!==selection||!form.isConnected)return;preview.innerHTML=err.issues?'<div class="notice error"><ul>'+err.issues.slice(0,20).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+(err.issues.length>20?'<p>Hay '+err.issues.length+' errores en total.</p>':'')+'</div>':'';error.textContent=err.message;}
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();e.stopPropagation();submit.disabled=true;
    try{check(plan,'Elegí un archivo válido y revisá la vista previa.');check(writable(),'La tienda está en modo consulta.');await onImport(plan);}catch(err){error.textContent=err.message;submit.disabled=!plan;}
  });
}
