import {SHOP_CATEGORIES} from '../shared/shop-profiles.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function shopCategoryField(category='',name='shopCategory'){
  return '<label>Categoría de la tienda<select name="'+name+'" required><option value="" '+(!category?'selected':'')+' disabled>Elegí el rubro de tu tienda</option>'+SHOP_CATEGORIES.map(([id,label])=>'<option value="'+id+'" '+(id===category?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
}
export function profilePreference(state,writable){
  const category=state.storeProfile?.category??'otros';
  return '<section class="card"><h3>Rubro y sugerencias de mi tienda</h3><form id="shop-profile-form" data-version="'+(state.storeProfile?.version??0)+'">'+shopCategoryField(category)+'<p class="form-error" role="alert"></p><button data-write-action '+(!writable()?'disabled':'')+'>Guardar categoría de tienda</button></form></section>';
}
