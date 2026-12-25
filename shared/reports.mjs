import {calendarDate,check} from './domain.mjs';
const DAY=86400000;
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
export function businessDate(ms=Date.now()){const parts=Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day;}
const stamp=day=>Date.parse(calendarDate(day)+'T12:00:00Z');
const iso=ms=>new Date(ms).toISOString().slice(0,10);
export function periodBounds(kind,anchor=businessDate()){
  const date=new Date(stamp(anchor));check(['week','month'].includes(kind),'Período inválido.');
  if(kind==='week'){const start=stamp(anchor)-((date.getUTCDay()+6)%7)*DAY;return {start:iso(start),end:iso(start+6*DAY)};}
  return {start:anchor.slice(0,7)+'-01',end:iso(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0,12))};
}
function sum(a,b){const value=a+b;check(Number.isSafeInteger(value),'El total del informe supera el rango permitido.');return value;}
function part(unit,milli){return Number((BigInt(unit)*BigInt(milli)+500n)/1000n);}
export {netSaleLines} from './sale-values.mjs';
import {netSaleLines,creditNotesFor} from './sale-values.mjs';
const normalize=x=>String(x??'').trim().normalize('NFKC').toLocaleLowerCase('es-AR').replace(/\s+/g,' ');
export function reportProducts(state){
  const groups=new Map(),seen=new Set();
  const add=(id,name,category,unit)=>{const key=JSON.stringify([normalize(name),normalize(category),normalize(unit)]);let group=groups.get(key);if(!group){group={id,name,category,unit,productIds:[],hasSales:false};groups.set(key,group);}if(!group.productIds.includes(id))group.productIds.push(id);seen.add(id);};
  for(const p of state.products)add(p.id,p.name,p.category,p.unit);
  for(const sale of state.sales)for(const line of sale.lines)if(!seen.has(line.productId))add(line.productId,line.productName,line.category??'',line.unit??'un.');
  const groupById=new Map([...groups.values()].flatMap(g=>g.productIds.map(id=>[id,g])));
  for(const sale of state.sales)if(['confirmada','parcialmente_anulada','anulada'].includes(sale.status))for(const line of sale.lines)groupById.get(line.productId).hasSales=true;
  return [...groups.values()];
}
export function salesStatistics(state,{kind='month',anchor=businessDate(),productId='',sort='quantity'}={}){
  const bounds=periodBounds(kind,anchor),groups=reportProducts(state),lookup=new Map(groups.flatMap(g=>g.productIds.map(id=>[id,g]))),catalog=new Map(state.products.map(p=>[p.id,p]));
  const selected=groups.find(g=>g.id===productId),allowed=selected?new Set(selected.productIds):null;
  const products=new Map(),days=new Map(),sales=[],credits=[],voidedIds=new Set();let netCents=0,grossCents=0,discountCents=0,voidedCents=0,knownCostCents=0,missingCostLines=0;
  for(let day=stamp(bounds.start);day<=stamp(bounds.end);day+=DAY)days.set(iso(day),{day:iso(day),netCents:0,orders:new Set()});
  function add(line,sale,day,sign,amount){
    const group=lookup.get(line.productId);let row=products.get(group.id);if(!row){row={id:group.id,name:group.name,unit:group.unit,quantityMilli:0,netCents:0,discountCents:0,orders:new Set(),variants:new Map()};products.set(group.id,row);}
    row.quantityMilli=sum(row.quantityMilli,sign*line.quantityMilli);row.netCents=sum(row.netCents,sign*amount);row.discountCents=sum(row.discountCents,sign>0?line.discountCents:0);row.orders.add(sale.id);
    const key=line.productId+'|'+line.variantId;let variant=row.variants.get(key);if(!variant){variant={name:line.variantName,sku:line.sku??catalog.get(line.productId)?.sku??'',quantityMilli:0,netCents:0};row.variants.set(key,variant);}variant.quantityMilli=sum(variant.quantityMilli,sign*line.quantityMilli);variant.netCents=sum(variant.netCents,sign*amount);
    netCents=sum(netCents,sign*amount);days.get(day).netCents=sum(days.get(day).netCents,sign*amount);if(sign>0)days.get(day).orders.add(sale.id);
    if(line.costCents==null){if(sign>0)missingCostLines++;}else knownCostCents=sum(knownCostCents,sign*part(line.costCents,line.quantityMilli));
  }
  for(const sale of state.sales){const day=businessDate(sale.recordedAt??sale.at);if(day<bounds.start||day>bounds.end)continue;const lines=netSaleLines(sale).filter(l=>!allowed||allowed.has(l.productId));if(!lines.length)continue;sales.push({sale,netCents:lines.reduce((n,l)=>sum(n,l.netCents),0)});for(const line of lines){add(line,sale,day,1,line.netCents);grossCents=sum(grossCents,line.totalCents);discountCents=sum(discountCents,line.discountCents);}}
  for(const note of creditNotesFor(state)){const day=businessDate(note.recordedAt??note.at);if(day<bounds.start||day>bounds.end)continue;const sale=state.sales.find(s=>s.id===note.saleId);if(!sale)continue;const lines=note.lines.filter(l=>!allowed||allowed.has(l.productId));if(!lines.length)continue;let amountCents=0;for(const item of lines){const original=netSaleLines(sale)[item.lineIndex];add({...original,quantityMilli:item.quantityMilli},sale,day,-1,item.amountCents);amountCents=sum(amountCents,item.amountCents);voidedCents=sum(voidedCents,item.amountCents);}credits.push({note,sale,amountCents});voidedIds.add(sale.id);}
  const ranking=[...products.values()].map(row=>({...row,orders:row.orders.size,variants:[...row.variants.values()]})).sort((a,b)=>(sort==='revenue'?b.netCents-a.netCents:b.quantityMilli-a.quantityMilli)||a.name.localeCompare(b.name,'es'));
  return {...bounds,netCents,grossCents,discountCents,voidedCents,orders:sales.length,knownCostCents,missingCostLines,ranking,days:[...days.values()].map(d=>({...d,orders:d.orders.size})),credits,voidedSales:state.sales.filter(s=>voidedIds.has(s.id)),sales:sales.sort((a,b)=>(b.sale.recordedAt??b.sale.at)-(a.sale.recordedAt??a.sale.at))};
}
export function monthlyExpenses(state,month){
  check(/^\d{4}-(0[1-9]|1[0-2])$/.test(month),'Elegí un mes válido.');
  const entries=(state.expenses??[]).filter(e=>e.frequency==='monthly'?e.startsOn.slice(0,7)<=month&&(!e.endsMonth||e.endsMonth>=month):e.startsOn.slice(0,7)===month);
  const categories={insumos:0,sueldos:0,alquiler:0,servicios:0,otros:0};let totalCents=0,fixedCents=0,onceCents=0;
  for(const e of entries){totalCents=sum(totalCents,e.amountCents);categories[e.category]=sum(categories[e.category],e.amountCents);if(e.frequency==='monthly')fixedCents=sum(fixedCents,e.amountCents);else onceCents=sum(onceCents,e.amountCents);}
  return {entries,totalCents,fixedCents,onceCents,categories};
}
export function monthlyBalance(state,month){const sales=salesStatistics(state,{kind:'month',anchor:month+'-01'}),expenses=monthlyExpenses(state,month);return {sales,expenses,balanceCents:sales.netCents-expenses.totalCents};}
