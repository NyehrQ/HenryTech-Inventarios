import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,applyCommand,replay} from '../shared/domain.mjs';
import {SHOP_CATEGORIES,shopProfile,shopSuggestions} from '../shared/shop-profiles.mjs';
import {generateVariants,templateWorkbook,readProductFile} from '../web/product-import.mjs';
test('Cada rubro ofrece términos propios y Otros conserva presentaciones genéricas',()=>{
  assert.equal(SHOP_CATEGORIES.length,5);assert.ok(shopProfile('indumentaria').supplies.includes('Hilo'));assert.ok(shopProfile('zapateria').supplies.includes('Suelas'));assert.ok(shopProfile('kiosco').supplies.includes('Caja de jugos'));assert.ok(shopProfile('panaderia').supplies.includes('Harina'));
  for(const category of ['indumentaria','zapateria','panaderia','otros'])assert.ok(!JSON.stringify(shopProfile(category)).includes('jugos'));
  assert.deepEqual(shopProfile('otros').packages.slice(0,3),['caja','paquete','bolsa']);assert.equal(shopProfile('__proto__'),shopProfile('otros'));assert.equal(shopProfile(['indumentaria']),shopProfile('otros'));
  assert.deepEqual(shopSuggestions(['Remera'],['remera','Nombre propio']),['remera','Nombre propio']);
});
test('Cambiar rubro se guarda offline y no cambia productos, ventas ni costos; versiones desactualizadas se rechazan',()=>{
  const state=emptyState();state.products=[{id:'custom-product',name:'Nombre propio',category:'Categoría propia',unit:'un.',variants:[]}];state.costSheets=[{id:'custom-sheet',name:'Cálculo previo'}];
  const command={id:'profile-operation',type:'store.profile.save',data:{category:'indumentaria',expectedVersion:0}};
  const queued=replay(state,[command]);assert.equal(queued.conflicts.length,0);assert.deepEqual(queued.state.storeProfile,{category:'indumentaria',version:1});assert.deepEqual(queued.state.products,state.products);assert.deepEqual(queued.state.costSheets,state.costSheets);assert.equal(state.storeProfile,undefined);
  assert.throws(()=>applyCommand(queued.state,{...command,id:'profile-operation-again'}),e=>e.code==='CONFLICT');assert.throws(()=>applyCommand(state,{...command,data:{category:'invalida',expectedVersion:0}}));
});
test('El generador y las plantillas Excel usan los atributos del rubro y conservan precio/stock independientes',async()=>{
  for(const [id] of SHOP_CATEGORIES){const profile=shopProfile(id),variants=generateVariants({sizes:profile.axisValues[0].join(','),colors:profile.axisValues[1].join(','),price:'100',stock:'2',attributeNames:profile.axes});assert.equal(variants.length,profile.axisValues[0].length*profile.axisValues[1].length);assert.deepEqual(variants[0].attributes.map(a=>a.name),profile.axes);
    const bytes=await templateWorkbook(id),products=await readProductFile({name:'productos.xlsx',size:bytes.byteLength,arrayBuffer:async()=>bytes});assert.equal(products.length,1);assert.equal(products[0].name,profile.example.product);assert.equal(products[0].variants.length,3);assert.deepEqual(products[0].variants[0].attributes.map(a=>a.name),profile.axes);assert.equal(products[0].category,profile.categories[0]);
  }
});
