import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,applyCommand,packageUnitCost,sheetTotals} from '../shared/domain.mjs';
import {businessDate,periodBounds,netSaleLines,salesStatistics,monthlyExpenses,monthlyBalance} from '../shared/reports.mjs';
const product={id:'product-remera',expectedVersion:0,name:'Remera',category:'Indumentaria',sku:'REM',unit:'prendas',variants:[{id:'variant-remera',name:'M · Azul',attributes:[],recipe:[],stockMilli:100000,priceCents:1000000,costCents:null}]};
const sheet={id:'sheet-remera',expectedVersion:0,name:'Remera de algodón',unit:'prendas',entries:[{id:'entry-tela',name:'Tela',package:'Rollo de tela',totalCents:30000000,yieldMilli:60000},{id:'entry-hilo',name:'Hilo',package:'Cono',totalCents:1200000,yieldMilli:120000}],linkedProductId:null,linkedVariantIds:[],notes:''};
const cmd=(type,data,id=crypto.randomUUID())=>({id,type,data,createdAt:Date.parse('2026-11-18T15:00:00Z')});
test('Rollo, caja y kilo dividen gasto total por unidades obtenidas; varios insumos suman su costo unitario',()=>{
  assert.equal(packageUnitCost(30000000,60000),500000);assert.equal(packageUnitCost(2400000,12000),200000);assert.equal(packageUnitCost(100,3000),33);
  assert.deepEqual(sheetTotals(sheet.entries),{totalInputCents:31200000,unitCostCents:510000});assert.throws(()=>packageUnitCost(1,0));assert.throws(()=>packageUnitCost(-1,1000));
});
test('Costear no requiere inventario ni crea gastos; vincular actualiza solo costos y conserva el historial',()=>{
  let s=applyCommand(emptyState(),cmd('costSheet.save',sheet));assert.equal(s.products.length,0);assert.equal(s.expenses.length,0);assert.equal(s.costSheets[0].unitCostCents,510000);
  s=applyCommand(s,cmd('product.save',product));const beforeStock=s.products[0].variants[0].stockMilli;
  s=applyCommand(s,cmd('costSheet.save',{...sheet,expectedVersion:1,linkedProductId:product.id,linkedVariantIds:['variant-remera']}));
  assert.equal(s.products[0].variants[0].costCents,510000);assert.equal(s.products[0].variants[0].stockMilli,beforeStock);assert.equal(s.products[0].variants[0].priceCents,1000000);assert.equal(s.products[0].variants[0].costSheetId,sheet.id);assert.ok(s.priceHistory.some(h=>h.newCost===510000));
  const legacy={...structuredClone(product),expectedVersion:s.products[0].version};s=applyCommand(s,cmd('product.save',legacy));assert.equal(s.products[0].variants[0].costCents,510000);assert.equal(s.products[0].variants[0].costSheetId,sheet.id);
  assert.throws(()=>applyCommand(s,cmd('costSheet.save',{...sheet,id:'another-sheet',linkedProductId:product.id,linkedVariantIds:['variant-remera']})),/otro cálculo/);
  const updated={...structuredClone(s.costSheets[0]),expectedVersion:s.costSheets[0].version};updated.entries[0].totalCents=36000000;s=applyCommand(s,cmd('costSheet.save',updated));assert.equal(s.products[0].variants[0].costCents,610000);
  const archived={...s.costSheets[0],expectedVersion:s.costSheets[0].version,archived:true};s=applyCommand(s,cmd('costSheet.save',archived));assert.equal(s.products[0].variants[0].costSheetId,undefined);assert.equal(s.products[0].variants[0].costCents,610000);
});
test('Cálculos inválidos o desactualizados no guardan vínculos o cambios parciales',()=>{
  const s=applyCommand(emptyState(),cmd('product.save',product)),before=structuredClone(s);
  assert.throws(()=>applyCommand(s,cmd('costSheet.save',{...sheet,linkedProductId:product.id,linkedVariantIds:['missing-variant']})));
  assert.throws(()=>applyCommand(s,cmd('costSheet.save',{...sheet,entries:[{...sheet.entries[0],yieldMilli:0}]})));
  assert.throws(()=>applyCommand(s,cmd('costSheet.save',{...sheet,expectedVersion:9})),e=>e.code==='CONFLICT');assert.deepEqual(s,before);
});
const sale=(id,day,lines,discount=0,status='confirmada')=>{const subtotal=lines.reduce((n,l)=>n+l.totalCents,0);return {id,recordedAt:Date.parse(day+'T15:00:00Z'),status,subtotalCents:subtotal,discountCents:discount,totalCents:subtotal-discount,lines};};
const line=(pid,name,qty,total,variant='variant-remera')=>({productId:pid,variantId:variant,productName:name,variantName:'Azul',quantityMilli:qty,totalCents:total,priceCents:total*1000/qty,costCents:100,unit:'un.'});
test('Semanas de lunes a domingo y meses respetan fechas de Argentina, incluso al cambiar día en UTC',()=>{
  assert.equal(businessDate(Date.parse('2026-11-02T02:59:59Z')),'2026-11-01');assert.equal(businessDate(Date.parse('2026-11-02T03:00:00Z')),'2026-11-02');
  assert.deepEqual(periodBounds('week','2026-11-18'),{start:'2026-11-16',end:'2026-11-22'});assert.deepEqual(periodBounds('week','2026-11-01'),{start:'2026-10-26',end:'2026-11-01'});
  assert.deepEqual(periodBounds('month','2028-02-20'),{start:'2028-02-01',end:'2028-02-29'});assert.throws(()=>periodBounds('month','2026-02-30'));
});
test('Los descuentos se asignan exactamente una vez y el filtro de producto conserva centavos y compensa anulaciones por su fecha',()=>{
  const tiny=sale('tiny','2026-11-18',[line('product-a','A',1000,1),line('product-b','B',1000,1),line('product-c','C',1000,1)],1);assert.equal(netSaleLines(tiny).reduce((n,l)=>n+l.netCents,0),2);
  const state=emptyState();state.products=[{...product,id:'product-a',name:'Remera',unit:'un.'},{...product,id:'product-b',name:'Jugo',unit:'un.'},{...product,id:'product-c',name:'Remera',sku:'OTRO',unit:'un.'}];
  state.sales=[sale('sale-main','2026-11-18',[line('product-a','Remera',2000,10000),line('product-b','Jugo',1000,10000)],1000),sale('sale-sku','2026-11-20',[line('product-c','Remera',5000,25000)]),sale('sale-void','2026-11-18',[line('product-a','Remera',99000,99000)],0,'anulada'),sale('sale-other-week','2026-11-23',[line('product-b','Jugo',1000,5000)]),sale('sale-other-month','2026-10-31',[line('product-b','Jugo',1000,5000)])];
  const week=salesStatistics(state,{kind:'week',anchor:'2026-11-18'});assert.equal(week.netCents,44000);assert.equal(week.orders,3);assert.equal(week.ranking[0].name,'Remera');assert.equal(week.ranking[0].quantityMilli,7000);assert.equal(week.days.length,7);assert.equal(week.voidedSales.length,1);assert.equal(week.voidedSales[0].id,'sale-void');
  const filtered=salesStatistics(state,{kind:'week',anchor:'2026-11-18',productId:'product-a'});assert.equal(filtered.netCents,34500);assert.equal(filtered.orders,3);assert.equal(filtered.discountCents,500);
  assert.equal(salesStatistics(state,{kind:'month',anchor:'2026-11-18'}).netCents,49000);
});
test('Compras y fijos mensuales se incluyen una vez; calcular costos no duplica gastos y el balance usa ventas netas',()=>{
  let state=applyCommand(emptyState(),cmd('costSheet.save',sheet));
  for(const expense of [{id:'expense-compra',name:'Tela comprada',category:'insumos',amountCents:10000,frequency:'once',startsOn:'2026-11-18'},{id:'expense-sueldo',name:'Sueldos',category:'sueldos',amountCents:20000,frequency:'monthly',startsOn:'2026-10-20',endsMonth:'2026-11'},{id:'expense-alquiler',name:'Alquiler',category:'alquiler',amountCents:5000,frequency:'monthly',startsOn:'2026-11-30'},{id:'expense-futura',name:'Otra compra',category:'otros',amountCents:100000,frequency:'once',startsOn:'2026-12-01'}])state=applyCommand(state,cmd('expense.save',{...expense,expectedVersion:0}));
  assert.equal(monthlyExpenses(state,'2026-11').totalCents,35000);assert.equal(monthlyExpenses(state,'2026-11').fixedCents,25000);assert.equal(monthlyExpenses(state,'2026-12').totalCents,105000);
  state.sales=[sale('sale-balance','2026-11-18',[line('product-a','A',1000,50000)],1000)];const result=monthlyBalance(state,'2026-11');assert.equal(result.sales.netCents,49000);assert.equal(result.balanceCents,14000);
  assert.throws(()=>applyCommand(state,cmd('expense.save',{id:'bad-expense',expectedVersion:0,name:'Mal',category:'otros',amountCents:1,frequency:'monthly',startsOn:'2026-11-18',endsMonth:'2026-10'})));
});
