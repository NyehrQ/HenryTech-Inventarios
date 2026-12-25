import {shopProfile} from '../shared/shop-profiles.mjs';
import {check,decimal,integer,money,productionCost} from '../shared/domain.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const input=(label,name,value='',extra='')=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+extra+'></label>';
const amount=cents=>(cents/100).toFixed(2);
export function readProductionForm(form){
  const mode=form.querySelector('[name=costMode]').value;
  if(mode==='none')return {costCents:null,recipe:[],extraCostCents:0,costing:null};
  if(mode==='direct')return {costCents:decimal(form.querySelector('[name=directCost]').value),recipe:[],extraCostCents:0,costing:null};
  const recipe=[...form.querySelectorAll('.production-recipe-row')].map(row=>({supplyId:row.querySelector('[name=supplyId]').value,quantityMilli:decimal(row.querySelector('[name=supplyQty]').value,3)}));
  check(recipe.every(line=>line.quantityMilli>0),'La cantidad por unidad debe ser mayor a cero.');
  check(new Set(recipe.map(line=>line.supplyId)).size===recipe.length,'No repitas un insumo en el cálculo.');
  const qty=form.querySelector('[name=batchQuantity]').value.trim();
  check(/^\d+$/.test(qty),'La cantidad a producir debe ser un número entero mayor a cero.');
  const batchQuantity=integer(Number(qty),1,1000000);
  const fixedCosts=[...form.querySelectorAll('.fixed-cost-row')].map(row=>{
    const name=row.querySelector('[name=fixedName]').value.trim();
    check(name.length>0&&name.length<=200,'Poné un nombre a cada costo fijo (hasta 200 caracteres).');
    return {name,costCents:decimal(row.querySelector('[name=fixedTotal]').value)};
  });
  return {recipe,extraCostCents:decimal(form.querySelector('[name=extraUnitCost]').value),costing:{batchQuantity,fixedCosts},costCents:0};
}
export function openCostEditor({product,variantId,supplies,writable,dialog,onSave,onNewSupply,draft,profile=shopProfile()}){
  const variant=product.variants.find(v=>v.id===variantId)??product.variants[0];
  const saved=draft??variant,mode=draft?.mode??(saved.recipe?.length||saved.costing?'production':saved.costCents==null?'none':'direct');
  const recipeRow=(line={supplyId:supplies[0]?.id,quantityMilli:1000})=>'<div class="production-recipe-row cost-line"><label>Insumo<select name="supplyId">'+supplies.map(s=>'<option value="'+s.id+'" '+(s.id===line.supplyId?'selected':'')+'>'+esc(s.name)+' · '+money(s.costCents)+' / '+esc(s.unit)+'</option>').join('')+'</select></label>'+input('Cantidad por '+esc(profile.outputUnit)+'','supplyQty',line.quantityValue??line.quantityMilli/1000,'inputmode="decimal" required')+'<button type="button" class="ghost remove-cost-line" aria-label="Quitar insumo">×</button></div>';
  const fixedRow=(cost={name:'',costCents:0})=>'<div class="fixed-cost-row cost-line">'+input('Nombre del costo fijo','fixedName',cost.name,'maxlength="200" required placeholder="Mano de obra, alquiler…"')+input('Total para el lote ($)','fixedTotal',cost.totalValue??amount(cost.costCents),'inputmode="decimal" required')+'<button type="button" class="ghost remove-cost-line" aria-label="Quitar costo fijo">×</button></div>';
  dialog('Costo de producción','<form id="production-cost-form"><h3>'+esc(product.name)+'</h3><label>Aplicar a la variante<select name="costTarget">'+product.variants.map(v=>'<option value="'+v.id+'" '+(v.id===variant.id?'selected':'')+'>'+esc(v.name)+'</option>').join('')+(product.variants.length>1?'<option value="*" '+(draft?.target==='*'?'selected':'')+'>Todas las variantes de este producto</option>':'')+'</select></label><p class="hint">Cada variante puede tener insumos y costos distintos. Cambiar la variante carga su cálculo guardado.</p><label>Cómo registrar el costo<select name="costMode"><option value="none" '+(mode==='none'?'selected':'')+'>Sin costo</option><option value="direct" '+(mode==='direct'?'selected':'')+'>Costo unitario directo</option><option value="production" '+(mode==='production'?'selected':'')+'>Calcular producción</option></select></label><fieldset data-cost-mode="direct">'+input('Costo por unidad ($)','directCost',saved.directValue??amount(saved.costCents??0),'inputmode="decimal" required')+'</fieldset><fieldset data-cost-mode="production">'+input('Cantidad total de '+esc(profile.itemPlural)+' a obtener','batchQuantity',saved.costing?.batchQuantity??1,'inputmode="numeric" required')+'<h3>Insumos por '+esc(profile.outputUnit)+'</h3><p class="hint">Indicá cuánto lleva una unidad terminada, usando la unidad de compra del insumo.</p><div id="production-recipe">'+(saved.recipe??[]).map(recipeRow).join('')+'</div><div class="switches"><button type="button" class="secondary" id="add-production-supply" '+(!supplies.length?'disabled':'')+'>＋ Usar insumo</button><button type="button" class="ghost" id="create-production-supply" '+(!writable()?'disabled':'')+'>Crear insumo con nombre y precio</button></div><h3>Costos fijos del lote</h3><p class="hint">Cargá el total de mano de obra u otro gasto fijo. Se divide por la cantidad total a producir.</p><div id="production-fixed">'+(saved.costing?.fixedCosts??[]).map(fixedRow).join('')+'</div><button type="button" class="secondary" id="add-fixed-cost">＋ Costo fijo</button>'+input('Otros costos por '+esc(profile.outputUnit)+' ($, opcional)','extraUnitCost',saved.extraValue??amount(saved.extraCostCents??0),'inputmode="decimal" required')+'</fieldset><div id="production-result" aria-live="polite"></div><p class="hint">Guardar el costo no cambia el precio de venta ni agrega stock.</p><p class="form-error" role="alert"></p><button class="wide" '+(!writable()?'disabled':'')+'>Guardar costo</button></form>');
  const form=document.querySelector('#production-cost-form'),result=form.querySelector('#production-result'),error=form.querySelector('.form-error');
  function preview(){
    const mode=form.querySelector('[name=costMode]').value;
    for(const fieldset of form.querySelectorAll('[data-cost-mode]')){fieldset.disabled=fieldset.dataset.costMode!==mode;fieldset.hidden=fieldset.disabled;}
    try{
      const cost=readProductionForm(form);
      if(mode==='none'){result.innerHTML='<p class="hint">El costo queda sin informar.</p>';return;}
      if(mode==='direct'){result.innerHTML='<div class="summary"><span>Costo unitario</span><strong>'+money(cost.costCents)+'</strong></div>';return;}
      const c=productionCost(cost,supplies);
      result.innerHTML='<div class="card cost-breakdown"><div class="details-line"><span>Insumos por '+esc(profile.outputUnit)+'</span><b>'+money(c.materialsUnitCents)+'</b></div><div class="details-line"><span>Otros costos por '+esc(profile.outputUnit)+'</span><b>'+money(c.extraUnitCents)+'</b></div><div class="details-line"><span>Costos fijos del lote</span><b>'+money(c.fixedTotalCents)+'</b></div><div class="details-line"><span>Fijos ÷ '+c.batchQuantity+' '+esc(profile.itemPlural)+'</span><b>'+money(c.fixedUnitCents)+' / '+esc(profile.outputUnit)+'</b></div><div class="summary"><span>Costo por '+esc(profile.outputUnit)+'</span><strong>'+money(c.unitCostCents)+'</strong></div><div class="details-line"><span>Total del lote</span><b>'+money(c.totalCostCents)+'</b></div><small>Importes unitarios redondeados al centavo.</small></div>';
    }catch(e){result.innerHTML='<p class="hint">'+esc(e.message)+'</p>';}
  }
  form.addEventListener('input',preview);
  form.addEventListener('change',e=>{
    if(e.target.name==='costTarget'&&e.target.value!=='*'){openCostEditor({product,variantId:e.target.value,supplies,writable,dialog,onSave,onNewSupply,profile});return;}
    preview();
  });
  form.addEventListener('click',e=>{
    if(e.target.closest('.remove-cost-line')){e.target.closest('.cost-line').remove();preview();}
    if(e.target.id==='add-production-supply'){
      if(form.querySelectorAll('.production-recipe-row').length>=100){error.textContent='Hasta 100 insumos por variante.';return;}
      form.querySelector('#production-recipe').insertAdjacentHTML('beforeend',recipeRow());preview();
    }
    if(e.target.id==='add-fixed-cost'){
      if(form.querySelectorAll('.fixed-cost-row').length>=100){error.textContent='Hasta 100 costos fijos.';return;}
      form.querySelector('#production-fixed').insertAdjacentHTML('beforeend',fixedRow());preview();
    }
    if(e.target.id==='create-production-supply'){
      // Preserve even unfinished lines while the user names a new supply.
      const value=name=>form.querySelector('[name='+name+']').value;
      const snapshot={mode:value('costMode'),target:value('costTarget'),costCents:saved.costCents,
        recipe:[...form.querySelectorAll('.production-recipe-row')].map(row=>({supplyId:row.querySelector('select').value,quantityValue:row.querySelector('input').value})),
        costing:{batchQuantity:value('batchQuantity'),fixedCosts:[...form.querySelectorAll('.fixed-cost-row')].map(row=>({name:row.querySelector('[name=fixedName]').value,totalValue:row.querySelector('[name=fixedTotal]').value}))},
        directValue:value('directCost'),extraValue:value('extraUnitCost')};
      onNewSupply((freshSupplies,newId)=>{
        if(newId&&snapshot.recipe.length<100)snapshot.recipe.push({supplyId:newId,quantityMilli:1000});
        openCostEditor({product,variantId:variant.id,supplies:freshSupplies,writable,dialog,onSave,onNewSupply,profile,draft:snapshot});
      });
    }
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();e.stopPropagation();const submit=form.querySelector('button:not([type=button])');submit.disabled=true;error.textContent='';
    try{
      check(writable(),'La tienda está en modo consulta.');
      const cost=readProductionForm(form);if(cost.costing)cost.costCents=productionCost(cost,supplies).unitCostCents;
      const target=form.querySelector('[name=costTarget]').value;
      await onSave({...product,expectedVersion:product.version,variants:product.variants.map(v=>target==='*'||v.id===target?{...v,...cost}:structuredClone(v))});
    }catch(e){error.textContent=e.message;submit.disabled=!writable();}
  });
  preview();
}
