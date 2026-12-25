import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,emptyState} from '../shared/domain.mjs';
import {rowsToProducts,importCommands,readProductFile} from '../web/product-import.mjs';
const product={id:'product-fixture',expectedVersion:0,name:'Muñeca de paño',sku:'NIÑA',category:'Diseños',unit:'un.',variants:[{id:'variant-fixture',name:'Pequeña',attributes:[{name:'Diseño',value:'Niña'}],priceCents:120000,stockMilli:5000,costCents:null,recipe:[]}]};
const command=(type,data)=>({id:crypto.randomUUID(),type,data});
const initial=()=>applyCommand(emptyState(),command('product.save',product));
test('Archivar y desarchivar conserva stock, atributos, precios y detecta conflictos',()=>{
  const original=initial(),archived=applyCommand(original,command('product.archive',{id:product.id,expectedVersion:1,archived:true}));
  const restored=applyCommand(archived,command('product.archive',{id:product.id,expectedVersion:2,archived:false}));
  assert.equal(archived.products[0].archived,true);assert.equal(restored.products[0].archived,false);assert.deepEqual(restored.products[0].variants,original.products[0].variants);
  assert.throws(()=>applyCommand(archived,command('product.archive',{id:product.id,expectedVersion:1,archived:false})),e=>e.code==='CONFLICT');
});
test('Eliminar mantiene las ventas y permite anularlas sin reactivar el producto',()=>{
  const before=applyCommand(initial(),command('sale.create',{id:'sale-fixture',lines:[{productId:product.id,variantId:product.variants[0].id,priceCents:120000,quantityMilli:2000}],delivery:'retiro'}));
  const removed=applyCommand(before,command('product.delete',{id:product.id,expectedVersion:2}));
  assert.equal(removed.products[0].deleted,true);assert.equal(removed.products[0].archived,true);assert.deepEqual(removed.sales,before.sales);assert.deepEqual(removed.priceHistory,before.priceHistory);
  const voided=applyCommand(removed,command('sale.void',{id:'sale-fixture',reason:'Devolución'}));assert.equal(voided.products[0].variants[0].stockMilli,5000);assert.equal(voided.products[0].deleted,true);
  assert.throws(()=>applyCommand(removed,command('product.archive',{id:product.id,expectedVersion:3,archived:false})),/ya no existe/);
  assert.throws(()=>applyCommand(removed,command('product.save',{...product,expectedVersion:3})),/eliminado/);
  const replacement=rowsToProducts([['Producto','SKU','Precio'],['Muñeca de paño','NIÑA','1200']],removed.products);assert.equal(importCommands(removed,replacement).length,1);
});
test('Eliminar desvincula cálculos conservando sus insumos y resultados',()=>{
  const withSheet=applyCommand(initial(),command('costSheet.save',{id:'sheet-fixture',expectedVersion:0,name:'Muñeca',unit:'un.',entries:[{id:'entry-fixture',name:'Paño',package:'rollo',totalCents:100000,yieldMilli:10000}],linkedProductId:product.id,linkedVariantIds:['variant-fixture']}));
  const removed=applyCommand(withSheet,command('product.delete',{id:product.id,expectedVersion:withSheet.products[0].version}));
  assert.equal(removed.costSheets[0].linkedProductId,null);assert.deepEqual(removed.costSheets[0].entries,withSheet.costSheets[0].entries);assert.equal(removed.costSheets[0].unitCostCents,10000);
});
test('La ñ se conserva en nombres, SKU, categorías, atributos e importaciones UTF-8 sin confundir piña y pina',async()=>{
  const saved=initial().products[0];assert.equal(saved.name,'Muñeca de paño');assert.equal(saved.sku,'NIÑA');assert.equal(saved.variants[0].attributes[0].value,'Niña');
  const normalized=applyCommand(emptyState(),command('product.save',{...product,name:'Pin\u0303a'}));assert.equal(normalized.products[0].name,'Piña');
  const text='Producto;SKU;Categoría;Tamaño;Precio;Stock\nPiña;PIÑA;Almacén;Pequeña;100;2\nPina;PINA;Almacén;Grande;150;3\n',bytes=new TextEncoder().encode(text);
  const imported=await readProductFile({name:'piñas.csv',size:bytes.length,arrayBuffer:async()=>bytes.buffer});assert.equal(imported.length,2);assert.equal(imported[0].name,'Piña');assert.equal(imported[0].variants[0].attributes[0].value,'Pequeña');
});
