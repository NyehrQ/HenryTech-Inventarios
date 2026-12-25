import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,applyCommand,paymentPeriod,DAY} from '../shared/domain.mjs';
import {saleBalance,netSaleLines} from '../shared/sale-values.mjs';
import {addCalendarMonths} from '../shared/calendar.mjs';
import {commercialReport} from '../shared/commercial-report.mjs';
import {salesStatistics} from '../shared/reports.mjs';
let serial=0;const at=Date.UTC(2026,3,15,15),command=(type,data,time=at)=>({id:'srs-operation-'+(++serial),type,data,createdAt:time});
const product={id:'srs-product',expectedVersion:0,name:'Remera',unit:'un.',category:'Indumentaria',variants:[{id:'srs-variant',name:'Única',attributes:[],recipe:[],priceCents:10000,stockMilli:10000}]};
const initial=()=>applyCommand(emptyState(),command('product.save',product));
const sale=(quantityMilli=3000,extra={})=>({id:'srs-sale',lines:[{productId:'srs-product',variantId:'srs-variant',quantityMilli,priceCents:10000}],delivery:'retiro',discountCents:1000,discountReason:'Descuento',...extra});
test('CA-25: faltante exacto, transferencia y salida indivisibles; un faltante desactualizado no cambia nada',()=>{
  assert.throws(()=>applyCommand(initial(),{...command('sale.create',sale()),createdAt:'fecha inválida'}));
  assert.throws(()=>applyCommand(initial(),command('sale.create',sale(1000,{delivery:'envio',reminderEnabled:'false'}))));
  const before=initial(),data=sale(100000,{discountCents:0,confirmedShortages:[{productId:'srs-product',variantId:'srs-variant',quantityMilli:90000}]});
  const result=applyCommand(before,command('sale.create',data));assert.equal(result.products[0].variants[0].stockMilli,0);assert.deepEqual(result.stockMovements.filter(m=>m.saleId==='srs-sale').map(m=>m.deltaMilli),[90000,-100000]);assert.equal(result.sales.length,1);
  assert.throws(()=>applyCommand(before,command('sale.create',{...data,confirmedShortages:[{...data.confirmedShortages[0],quantityMilli:89000}]})),e=>e.code==='STOCK');assert.equal(before.products[0].variants[0].stockMilli,10000);
});
test('CA-26: las altas con coincidencia usan sufijos incrementales y no cambian el producto existente',()=>{
  let s=initial();s=applyCommand(s,command('product.save',{...product,create:true}));const maps=[];s=applyCommand(s,command('product.save',{...product,create:true}),{onIdMapping:m=>maps.push(m)});assert.deepEqual(s.products.map(p=>p.id),['srs-product','srs-product-1','srs-product-2']);assert.equal(maps[0].to,'srs-product-2');assert.equal(s.products[0].version,1);
});
test('CA-27/28: anulaciones sucesivas asignan 96,67; 96,66; 96,67, conservan la venta y no permiten exceder el remanente',()=>{
  let state=applyCommand(initial(),command('sale.create',sale()));const original=structuredClone(state.sales[0]);const amounts=[];
  for(let i=0;i<3;i++){state=applyCommand(state,command('sale.void',{id:'srs-sale',mode:'parcial',reason:'Devolución',lines:[{lineIndex:0,quantityMilli:1000,restockMilli:1000}]}));amounts.push(state.creditNotes.at(-1).amountCents);if(i===1)assert.throws(()=>applyCommand(state,command('sale.void',{id:'srs-sale',mode:'parcial',reason:'Excedida',lines:[{lineIndex:0,quantityMilli:2000,restockMilli:2000}]})),e=>e.code==='CONFLICT');}
  assert.deepEqual(amounts,[9667,9666,9667]);assert.equal(state.sales[0].totalCents,29000);assert.deepEqual(state.sales[0].lines,original.lines);assert.equal(state.sales[0].status,'anulada');assert.equal(state.products[0].variants[0].stockMilli,10000);
});
test('CA-29/30: se anula una entrega completada sin reintegro, conservando la logística; pendiente total se cancela junto con el aviso',()=>{
  let state=applyCommand(initial(),command('sale.create',sale(3000,{delivery:'envio',scheduledDate:'2026-04-20',reminderLeadMinutes:60})));assert.ok(state.shipments[0].reminderAt);
  state=applyCommand(state,command('shipment.save',{...state.shipments[0],id:state.shipments[0].id,expectedVersion:1,status:'entregado'}));const priorStock=state.products[0].variants[0].stockMilli;state=applyCommand(state,command('sale.void',{id:'srs-sale',mode:'parcial',reason:'Reclamo',stockReason:'Mercadería no apta',lines:[{lineIndex:0,quantityMilli:1000,restockMilli:0}]}));assert.equal(state.products[0].variants[0].stockMilli,priorStock);assert.equal(state.shipments[0].status,'entregado');assert.equal(state.shipments[0].reminderAt,null);
  let pending=applyCommand(initial(),command('sale.create',sale(3000,{delivery:'a_coordinar',scheduledDate:'2026-04-20'})));pending=applyCommand(pending,command('sale.void',{id:'srs-sale',mode:'total',reason:'Cancelación'}));assert.equal(pending.shipments[0].status,'cancelado');assert.equal(pending.shipments[0].reminderAt,null);
});
test('CA-31: cobro de 150, anulación de 80 y devolución de 30 sobre venta de 200 concilian a cero',()=>{
  let state=applyCommand(initial(),command('sale.create',sale(2000,{discountCents:0})));state=applyCommand(state,command('cash.record',{id:'srs-cash-one',saleId:'srs-sale',kind:'cobro',amountCents:15000,effectiveDate:'2026-04-15',method:'Efectivo'}));assert.equal(saleBalance(state,state.sales[0]).balanceCents,5000);
  state=applyCommand(state,command('sale.void',{id:'srs-sale',mode:'parcial',reason:'Devolución',lines:[{lineIndex:0,quantityMilli:800,restockMilli:800}]}));assert.equal(saleBalance(state,state.sales[0]).balanceCents,-3000);
  assert.throws(()=>applyCommand(state,command('cash.record',{id:'srs-cash-over',saleId:'srs-sale',kind:'devolucion',amountCents:3001,effectiveDate:'2026-04-15',method:'Efectivo'})));
  state=applyCommand(state,command('cash.record',{id:'srs-cash-two',saleId:'srs-sale',kind:'devolucion',amountCents:3000,effectiveDate:'2026-04-15',method:'Efectivo'}));assert.equal(saleBalance(state,state.sales[0]).balanceCents,0);
});
test('CA-33: mayo contiene la anulación y devolución de su propia fecha sin sumar la venta de abril',()=>{
  let state=applyCommand(initial(),command('sale.create',sale(3000,{initialPaymentCents:29000,paymentDate:'2026-04-15'})));const may=Date.UTC(2026,4,2,15);state=applyCommand(state,command('sale.void',{id:'srs-sale',mode:'total',reason:'Cancelación'},may));state=applyCommand(state,command('cash.record',{id:'srs-may-refund',saleId:'srs-sale',kind:'devolucion',amountCents:29000,effectiveDate:'2026-05-02',method:'Transferencia'},may));
  const report=commercialReport(state,{from:'2026-05-01',to:'2026-05-31'});assert.deepEqual(report.files.map(f=>f.count),[0,1,1]);assert.match(report.files[1].text,/srs-sale/);assert.match(report.files[2].text,/devolucion/);assert.equal(salesStatistics(state,{anchor:'2026-05-02'}).netCents,-29000);assert.equal(salesStatistics(state,{anchor:'2026-04-15'}).netCents,29000);
});
test('CA-37: meses calendario, un año desde 29 de febrero, fin de mes y gracia tardía',()=>{
  assert.equal(new Date(addCalendarMonths(Date.UTC(2028,1,29,15),12)).toISOString(),'2029-02-28T15:00:00.000Z');assert.equal(new Date(addCalendarMonths(Date.UTC(2026,0,31,15),1)).toISOString(),'2026-02-28T15:00:00.000Z');
  const end=Date.UTC(2026,4,1,15),term=paymentPeriod({trialEnd:end},end+3*DAY,1);assert.equal(term.start,end);assert.equal(new Date(term.end).toISOString(),'2026-06-01T15:00:00.000Z');assert.throws(()=>paymentPeriod({trialEnd:end},end,13));
});
