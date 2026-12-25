import {addCalendarMonths} from './calendar.mjs';
import {unitCodeFor,availableProductId} from './units.mjs';
import {createSale,voidSale,recordCash,shippingDetails,stockMovement} from './commerce.mjs';
import {isShopCategory} from './shop-profiles.mjs';
export const DAY = 86400000;
export const MONTH = 30.4 * DAY;
export const GRACE = 7 * DAY;
export const OFFLINE = 3 * DAY;
export const CATEGORIES = ['Electrodomésticos','Indumentaria','Indumentaria deportiva','Tela','Hilos','Gomas','Calzado','Accesorios','Alimentos','Panadería','Hogar','Otros'];
export class DomainError extends Error { constructor(message, code='VALIDATION') { super(message); this.code=code; } }
export function check(ok,msg,code) { if(!ok) throw new DomainError(msg,code); }
export function integer(x,min=0,max=1e12) { check(Number.isSafeInteger(x)&&x>=min&&x<=max,'Número fuera de rango.'); return x; }
export function string(x,max=200,optional=false) { check(typeof x==='string','Texto inválido.'); const v=x.trim().normalize('NFC'); check((optional||v.length>0)&&v.length<=max,'Completá el texto requerido (máximo '+max+' caracteres).'); return v; }
export function id(x) { check(typeof x==='string'&&/^[a-zA-Z0-9_-]{6,90}$/.test(x),'Identificador inválido.'); return x; }
export function decimal(text, digits=2, negative=false) {
  const v=String(text).trim().replace(',','.');
  check(new RegExp('^'+(negative?'-?':'')+'\\d+(?:\\.\\d{1,'+digits+'})?$').test(v),'Usá un número con hasta '+digits+' decimales, sin separadores de miles.');
  const sign=v.startsWith('-')?-1:1; const [a,b='']=v.replace('-','').split('.');
  return integer(sign*(Number(a)*10**digits+Number(b.padEnd(digits,'0'))),negative?-Number.MAX_SAFE_INTEGER:0,Number.MAX_SAFE_INTEGER);
}
export function money(x) { return new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(x/100); }
export function salePrice(cents) { return cents==null?'Sin precio':money(cents); }
export function quantity(x) { return new Intl.NumberFormat('es-AR',{maximumFractionDigits:3}).format(x/1000); }
export function date(x) { return new Date(x).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}); }
export function license(store, now=Date.now()) {
  const end=store.paidUntil??store.trialEnd;
  const graceEnd=end+(store.trialSkipped&&!store.paidUntil?0:GRACE);
  const phase=store.blocked?'blocked':now<end?(store.paidUntil?'active':'trial'):now<graceEnd?'grace':'expired';
  return {phase,canWrite:['active','trial','grace'].includes(phase),canRead:true,end,graceEnd,serverTime:now,offlineUntil:now+OFFLINE,...(store.trialSkipped&&!store.paidUntil?{trialSkipped:true}:{})};
}
export function paymentPeriod(store,now=Date.now(),periods=1) {
  integer(periods,1,12);
  const end=store.paidUntil??store.trialEnd;
  const graceUsed=store.trialSkipped&&!store.paidUntil?0:Math.min(Math.max(now-end,0),GRACE);
  const start=now<end?end:now-graceUsed;
  return {start,end:addCalendarMonths(start,periods),graceUsed,periods,periodUnit:"calendar_months"};
}
export function emptyState() { return {products:[],supplies:[],costSheets:[],expenses:[],sales:[],shipments:[],priceHistory:[],activity:[],creditNotes:[],cashMovements:[],stockMovements:[],revision:0}; }
export function calendarDate(value){
  check(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),'Ingresá una fecha válida.');
  const ms=Date.parse(value+'T12:00:00Z');check(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value,'Ingresá una fecha válida.');return value;
}
export function packageUnitCost(totalCents,yieldMilli){
  integer(totalCents);integer(yieldMilli,1,1e9);
  return integer(Number((BigInt(totalCents)*1000n+BigInt(yieldMilli)/2n)/BigInt(yieldMilli)));
}
export function sheetTotals(entries){
  return entries.reduce((sum,line)=>({totalInputCents:integer(sum.totalInputCents+integer(line.totalCents)),unitCostCents:integer(sum.unitCostCents+packageUnitCost(line.totalCents,line.yieldMilli))}),{totalInputCents:0,unitCostCents:0});
}
export function variantCost(v,supplies) {
  if(!v.recipe?.length&&!v.costing) return v.costCents??null;
  return productionCost(v,supplies).unitCostCents;
}
export function productionCost(v,supplies) {
  const materialsUnitCents=(v.recipe??[]).reduce((n,line)=>{
    const supply=supplies.find(s=>s.id===line.supplyId);
    check(supply,'No existe un insumo de la receta.');
    return integer(n+Math.round(supply.costCents*line.quantityMilli/1000));
  },0);
  const extraUnitCents=integer(v.extraCostCents??0);
  const batchQuantity=integer(v.costing?.batchQuantity??1,1,1000000);
  const fixedTotalCents=(v.costing?.fixedCosts??[]).reduce((sum,cost)=>integer(sum+integer(cost.costCents)),0);
  const fixedUnitCents=Math.round(fixedTotalCents/batchQuantity);
  return {materialsUnitCents,extraUnitCents,batchQuantity,fixedTotalCents,fixedUnitCents,
    unitCostCents:integer(materialsUnitCents+extraUnitCents+fixedUnitCents),
    totalCostCents:integer((materialsUnitCents+extraUnitCents)*batchQuantity+fixedTotalCents)};
}
function priceChange(s,p,v,oldPrice,newPrice,oldCost,newCost,ctx,reason) {
  if(oldPrice===newPrice&&oldCost===newCost)return;
  s.priceHistory.push({id:ctx.id+'_'+v.id,at:ctx.now,recordedAt:ctx.createdAt??ctx.now,productId:p.id,productName:p.name,variantId:v.id,variantName:v.name,oldPrice,newPrice,oldCost,newCost,reason,actor:ctx.actor});
}
function version(existing,expected) { check((existing?.version??0)===expected,'Este registro cambió en otro dispositivo. Revisá el conflicto antes de guardar.','CONFLICT'); }
function findVariant(s,productId,variantId) {
  const p=s.products.find(p=>p.id===productId);const v=p?.variants.find(v=>v.id===variantId);
  check(p&&v,'El producto o la variante ya no existe.','CONFLICT');return {p,v};
}
export function applyCommand(original,command,context={}) {
  const s=structuredClone(original); const c=command;id(c.id);
  if(c.createdAt!==undefined)integer(c.createdAt,0,8640000000000000);
  s.costSheets??=[];s.expenses??=[];s.creditNotes??=[];s.cashMovements??=[];s.stockMovements??=[];
  const ctx={id:c.id,now:context.now??Date.now(),actor:context.actor??'local',createdAt:c.createdAt??context.now??Date.now()};
  const d=c.data;check(d&&typeof d==='object','Registro inválido.');
  switch(c.type) {
    case 'store.profile.save': {
      check(isShopCategory(d.category),'Elegí una categoría de tienda válida.');
      version(s.storeProfile,d.expectedVersion);
      s.storeProfile={category:d.category,version:(s.storeProfile?.version??0)+1};break;
    }
    case 'costSheet.save': {
      const sheetId=id(d.id),old=s.costSheets.find(x=>x.id===sheetId);version(old,d.expectedVersion);
      check(Array.isArray(d.entries)&&d.entries.length>0&&d.entries.length<=100,'Agregá entre 1 y 100 insumos.');
      const seen=new Set(),entries=d.entries.map(line=>{id(line.id);check(!seen.has(line.id),'Hay insumos repetidos.');seen.add(line.id);return {id:line.id,name:string(line.name),package:string(line.package??'paquete',80),totalCents:integer(line.totalCents),yieldMilli:integer(line.yieldMilli,1,1e9)};});
      const sheet={id:sheetId,name:string(d.name),unit:string(d.unit??'un.',20),entries,...sheetTotals(entries),linkedProductId:d.linkedProductId==null?null:id(d.linkedProductId),linkedVariantIds:[],notes:string(d.notes??'',1000,true),archived:!!d.archived,version:(old?.version??0)+1};
      if(sheet.linkedProductId&&!sheet.archived){
        const product=s.products.find(p=>p.id===sheet.linkedProductId);check(product&&!product.archived,'Elegí un producto de venta disponible.');
        check(Array.isArray(d.linkedVariantIds)&&d.linkedVariantIds.length>0&&d.linkedVariantIds.length<=100,'Elegí al menos una variante para vincular.');
        sheet.linkedVariantIds=d.linkedVariantIds.map(variantId=>{id(variantId);check(product.variants.some(v=>v.id===variantId),'La variante vinculada no existe.');return variantId;});
        check(new Set(sheet.linkedVariantIds).size===sheet.linkedVariantIds.length,'No repitas variantes.');
        check(!s.costSheets.some(other=>other.id!==sheetId&&!other.archived&&other.linkedProductId===product.id&&other.linkedVariantIds.some(id=>sheet.linkedVariantIds.includes(id))),'Una variante ya está vinculada a otro cálculo. Editá o desvinculá ese cálculo primero.');
      }else{sheet.linkedProductId=null;}
      if(old)s.costSheets[s.costSheets.indexOf(old)]=sheet;else s.costSheets.push(sheet);
      for(const product of s.products){let touched=false;for(const variant of product.variants){
        const linked=product.id===sheet.linkedProductId&&sheet.linkedVariantIds.includes(variant.id);
        if(variant.costSheetId===sheetId&&!linked){delete variant.costSheetId;touched=true;}
        if(linked){const before=variant.costCents;variant.costSheetId=sheetId;variant.costCents=sheet.unitCostCents;variant.recipe=[];variant.extraCostCents=0;delete variant.costing;touched=true;priceChange(s,product,variant,variant.priceCents,variant.priceCents,before,variant.costCents,ctx,'Rendimiento de insumos: '+sheet.name);}
      }if(touched)product.version++;}
      break;
    }
    case 'expense.save': {
      const expenseId=id(d.id),old=s.expenses.find(x=>x.id===expenseId);version(old,d.expectedVersion);
      check(['insumos','sueldos','alquiler','servicios','otros'].includes(d.category),'Elegí una categoría de gasto.');
      check(['once','monthly'].includes(d.frequency),'Elegí la frecuencia del gasto.');
      const startsOn=calendarDate(d.startsOn),endsMonth=string(d.endsMonth??'',7,true);
      check(!endsMonth||/^\d{4}-(0[1-9]|1[0-2])$/.test(endsMonth)&&endsMonth>=startsOn.slice(0,7),'El último mes no puede ser anterior al inicio.');
      const expense={id:expenseId,name:string(d.name),category:d.category,amountCents:integer(d.amountCents),frequency:d.frequency,startsOn,endsMonth:d.frequency==='monthly'?endsMonth:'',notes:string(d.notes??'',1000,true),version:(old?.version??0)+1};
      if(old)s.expenses[s.expenses.indexOf(old)]=expense;else s.expenses.push(expense);break;
    }
    case 'product.save': {
      const requestedId=id(d.id),productId=d.create===true?availableProductId(s.products,requestedId):requestedId;const old=s.products.find(p=>p.id===productId);version(old,d.expectedVersion);if(d.create===true)context.onIdMapping?.({from:requestedId,to:productId,commandId:c.id});
      check(!old?.deleted,'El producto fue eliminado.','CONFLICT');
      const p={id:productId,name:string(d.name,120),sku:string(d.sku??'',80,true),category:string(d.category,80),unit:string(d.unit??'un.',20),unitCode:string(d.unitCode??unitCodeFor(d.unit??'un.'),20),archived:!!d.archived,version:(old?.version??0)+1,variants:[]};
      check(/^[0-9]{1,20}$/.test(p.unitCode),'El código de unidad debe contener de 1 a 20 dígitos.');
      check(Array.isArray(d.variants)&&d.variants.length>0&&d.variants.length<=100,'Agregá entre 1 y 100 variantes.');
      const seen=new Set();
      for(const raw of d.variants) {
        id(raw.id);check(!seen.has(raw.id),'Hay variantes duplicadas.');seen.add(raw.id);
        const prev=old?.variants.find(v=>v.id===raw.id);
        const v={id:raw.id,name:string(raw.name,150),attributes:[],priceCents:raw.priceCents===null?null:integer(raw.priceCents),costCents:raw.costCents==null?null:integer(raw.costCents),stockMilli:prev?.stockMilli??integer(raw.stockMilli),extraCostCents:integer(raw.extraCostCents??0),recipe:[]};
        check(Array.isArray(raw.attributes??[])&&(raw.attributes??[]).length<=10,'Variantes inválidas.');
        v.attributes=(raw.attributes??[]).map(a=>({name:string(a.name,50),value:string(a.value,100)}));
        check(Array.isArray(raw.recipe??[])&&(raw.recipe??[]).length<=100,'Receta inválida.');
        v.recipe=(raw.recipe??[]).map(l=>({supplyId:id(l.supplyId),quantityMilli:integer(l.quantityMilli,1,1e8)}));
        check(new Set(v.recipe.map(l=>l.supplyId)).size===v.recipe.length,'No repitas un insumo en la receta.');
        // Older clients do not send costing: preserve the saved production plan.
        const costing=raw.costing===undefined?prev?.costing:raw.costing;
        if(costing!=null){
          check(typeof costing==='object'&&Array.isArray(costing.fixedCosts)&&costing.fixedCosts.length<=100,'Costos fijos inválidos.');
          v.costing={batchQuantity:integer(costing.batchQuantity,1,1000000),fixedCosts:costing.fixedCosts.map(c=>({name:string(c.name,200),costCents:integer(c.costCents)}))};
        }
        // Linked yield calculations remain the source of cost when older clients edit a product.
        const sheetId=prev?.costSheetId;
        if(sheetId){const sheet=s.costSheets.find(x=>x.id===sheetId&&!x.archived);check(sheet,'Revisá el cálculo vinculado.');v.costSheetId=sheetId;v.recipe=[];v.extraCostCents=0;delete v.costing;v.costCents=sheet.unitCostCents;}
        else v.costCents=variantCost(v,s.supplies);
        priceChange(s,p,v,prev?.priceCents??null,v.priceCents,prev?.costCents??null,v.costCents,ctx,old?'Edición de producto':'Alta de producto');
        p.variants.push(v);if(!prev&&v.stockMilli)stockMovement(s,ctx,{productId:p.id,variantId:v.id,deltaMilli:v.stockMilli,kind:'inicial',reason:'Stock inicial'});
      }
      // A historical variant cannot silently disappear: archive the product instead.
      if(old) check(old.variants.every(v=>seen.has(v.id)),'Conservá las variantes existentes; podés archivar el producto.');
      const adjustments=d.stockAdjustments??[];
      check(Array.isArray(adjustments)&&adjustments.length<=100,'Ajustes de stock inválidos.');
      if(adjustments.length){
        string(d.stockReason,300);
        const adjusted=new Set();
        for(const line of adjustments){
          const variantId=id(line.variantId),v=p.variants.find(v=>v.id===variantId);
          check(old?.variants.some(v=>v.id===variantId)&&v,'El ajuste debe corresponder a una variante existente.');
          check(!adjusted.has(variantId),'No repitas la variante en el ajuste de stock.');adjusted.add(variantId);
          const delta=integer(line.deltaMilli,-1e12);check(delta!==0,'Ingresá una cantidad distinta de cero.');
          v.stockMilli=integer(v.stockMilli+delta);stockMovement(s,ctx,{productId:p.id,variantId:v.id,deltaMilli:delta,kind:'ajuste',reason:d.stockReason});
        }
      }
      if(old)s.products[s.products.indexOf(old)]=p;else s.products.push(p);
      break;
    }
    case 'product.archive': {
      const product=s.products.find(p=>p.id===id(d.id));check(product&&!product.deleted,'El producto ya no existe.','CONFLICT');version(product,d.expectedVersion);
      check(typeof d.archived==='boolean','Estado de archivo inválido.');product.archived=d.archived;product.version++;break;
    }
    case 'product.delete': {
      const product=s.products.find(p=>p.id===id(d.id));check(product&&!product.deleted,'El producto ya fue eliminado.','CONFLICT');version(product,d.expectedVersion);
      // Keep a tombstone so historical sales can still be read and voided.
      product.deleted=true;product.archived=true;product.version++;
      for(const sheet of s.costSheets){if(sheet.linkedProductId===product.id){sheet.linkedProductId=null;sheet.linkedVariantIds=[];sheet.version++;}}
      for(const variant of product.variants)delete variant.costSheetId;
      break;
    }
    case 'stock.batch': {
      check(Array.isArray(d.lines)&&d.lines.length>0&&d.lines.length<=500,'Cargá entre 1 y 500 variantes por ingreso.');
      string(d.reason,300);const seen=new Set();
      for(const line of d.lines){
        id(line.productId);id(line.variantId);const key=line.productId+'|'+line.variantId;
        check(!seen.has(key),'No repitas la variante en el ingreso.');seen.add(key);
        const {p,v}=findVariant(s,line.productId,line.variantId);check(!p.archived,'El producto está archivado.');
        const delta=integer(line.deltaMilli,-1e12);check(delta!==0,'Ingresá una cantidad distinta de cero.');
        v.stockMilli=integer(v.stockMilli+delta);p.version++;stockMovement(s,ctx,{productId:p.id,variantId:v.id,deltaMilli:delta,kind:'ajuste',reason:d.reason});
      }
      break;
    }
    case 'stock.adjust': {
      const {p,v}=findVariant(s,d.productId,d.variantId); check(!p.archived,'El producto está archivado.');
      const delta=integer(d.deltaMilli,-1e12); check(delta!==0,'Ingresá una cantidad distinta de cero.');
      v.stockMilli=integer(v.stockMilli+delta); p.version++;
      string(d.reason,300);stockMovement(s,ctx,{productId:p.id,variantId:v.id,deltaMilli:delta,kind:'ajuste',reason:d.reason});break;
    }
    case 'supply.save': {
      const supplyId=id(d.id);const old=s.supplies.find(x=>x.id===supplyId);version(old,d.expectedVersion);
      const next={id:supplyId,name:string(d.name),unit:string(d.unit,30),costCents:integer(d.costCents),version:(old?.version??0)+1};
      const before=structuredClone(s.supplies);
      if(old)s.supplies[s.supplies.indexOf(old)]=next;else s.supplies.push(next);
      for(const p of s.products)for(const v of p.variants)if(!v.costSheetId&&v.recipe.some(l=>l.supplyId===supplyId)) {
        const oldCost=variantCost(v,before);const newCost=variantCost(v,s.supplies);const oldPrice=v.priceCents;
        if(d.keepMargin&&oldPrice!=null) {check(oldCost>0&&oldPrice>0,'No se puede mantener el margen con costo o precio anterior cero.');v.priceCents=integer(Math.round(oldPrice*newCost/oldCost));}
        v.costCents=newCost;p.version++;
        priceChange(s,p,v,oldPrice,v.priceCents,oldCost,newCost,ctx,'Actualización de insumo: '+next.name);
      }
      break;
    }
    case 'sale.create':createSale(s,d,ctx);break;
    case 'sale.void':voidSale(s,d,ctx);break;
    case 'cash.record':recordCash(s,d,ctx);break;
    case 'shipment.save': {
      const old=s.shipments.find(x=>x.id===d.id);check(old,'No existe el envío.');version(old,d.expectedVersion);
      check(['','pendiente','preparando','despachado','entregado','cancelado'].includes(d.status??''),'Estado inválido.');
      check(['','a_coordinar','correo_argentino','andreani','otro'].includes(d.carrier??''),'Correo inválido.');
      check(s.sales.some(x=>x.id===old.saleId&&x.status!=='anulada'),'La venta no está disponible.');
      Object.assign(old,{carrier:d.carrier??'',status:d.status??'',tracking:string(d.tracking??'',200,true),address:string(d.address??'',500,true),postalCode:string(d.postalCode??'',20,true),phone:string(d.phone??'',50,true),note:string(d.note??'',1000,true),version:old.version+1,updatedAt:ctx.now,...shippingDetails(d,old)});if(['cancelado','entregado'].includes(old.status))old.reminderAt=null;break;
    }
    default: throw new DomainError('Operación desconocida.');
  }
  s.revision++;
  s.activity.push({id:c.id,type:c.type,at:ctx.now,recordedAt:c.createdAt??ctx.now,actor:ctx.actor,summary:activitySummary(c,s)});
  return s;
}
function activitySummary(c,s) {
  switch(c.type){
    case 'store.profile.save':return 'Categoría de la tienda actualizada';
    case 'costSheet.save':return 'Costo por rendimiento: '+c.data.name;
    case 'expense.save':return 'Gasto: '+c.data.name;
    case 'product.save':return 'Producto: '+c.data.name+(c.data.stockAdjustments?.length?' · Stock en '+c.data.stockAdjustments.length+' variantes · '+c.data.stockReason:'');
    case 'product.archive':return (c.data.archived?'Producto archivado: ':'Producto desarchivado: ')+(s.products.find(p=>p.id===c.data.id)?.name??'');
    case 'product.delete':return 'Producto eliminado: '+(s.products.find(p=>p.id===c.data.id)?.name??'');
    case 'stock.batch':return 'Stock en '+c.data.lines.length+' variantes · '+c.data.reason;
    case 'stock.adjust':return 'Stock: '+(s.products.find(p=>p.id===c.data.productId)?.name??'')+' · '+quantity(c.data.deltaMilli)+' · '+c.data.reason;
    case 'supply.save':return 'Insumo: '+c.data.name;
    case 'sale.create':return 'Venta registrada: '+(c.data.customer||'Sin nombre');
    case 'sale.void':return 'Nota de crédito interna: '+c.data.reason;
    case 'cash.record':return (c.data.kind==='cobro'?'Cobro registrado':'Devolución registrada');
    case 'shipment.save':return 'Envío: '+c.data.status;
  }
}
export function replay(base,pending) {
  let state=base;const conflicts=[];
  for(const c of pending){try{state=applyCommand(state,c,{now:c.createdAt});}catch(e){conflicts.push({command:c,message:e.message,code:e.code});}}
  return {state,conflicts};
}
