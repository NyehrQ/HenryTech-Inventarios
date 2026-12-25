import {calendarDate,check} from './domain.mjs';
import {creditNotesFor} from './sale-values.mjs';
const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
export function businessDate(ms=Date.now()){const p=Object.fromEntries(dateFormatter.formatToParts(ms).map(p=>[p.type,p.value]));return p.year+'-'+p.month+'-'+p.day;}
const cents=n=>(n/100).toFixed(2),qty=n=>(n/1000).toFixed(3);
const safe=value=>{const s=String(value??'');return /^[\s]*[=+@\-]/.test(s)?"'"+s:s;};
export function csv(headers,rows){return '\uFEFF'+[headers,...rows].map(row=>row.map(value=>'"'+safe(value).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';}
export function commercialReport(state,{from,to},cutoff=Date.now()){
  calendarDate(from);calendarDate(to);check(from<=to,'La fecha desde no puede superar la fecha hasta.');const inside=day=>day>=from&&day<=to;
  const sales=state.sales.filter(s=>inside(businessDate(s.recordedAt??s.at))),notes=creditNotesFor(state).filter(n=>inside(businessDate(n.recordedAt??n.at))),movements=(state.cashMovements??[]).filter(m=>inside(m.effectiveDate));
  const files=[
    {name:'ventas.csv',count:sales.length,text:csv(['venta_id','fecha','estado','subtotal','descuento','total','modalidad'],sales.map(s=>[s.id,businessDate(s.recordedAt??s.at),s.status,cents(s.subtotalCents),cents(s.discountCents),cents(s.totalCents),s.delivery]))},
    {name:'anulaciones.csv',count:notes.length,text:csv(['anulacion_id','venta_id','fecha','tipo','motivo','importe','cantidad_reintegrada'],notes.map(n=>[n.id,n.saleId,businessDate(n.recordedAt??n.at),n.type,n.reason,cents(n.amountCents),qty(n.lines.reduce((a,l)=>a+l.restockMilli,0))]))},
    {name:'movimientos.csv',count:movements.length,text:csv(['movimiento_id','venta_id','fecha','tipo','importe','medio','referencia','motivo'],movements.map(m=>[m.id,m.saleId,m.effectiveDate,m.kind,cents(m.amountCents),m.method,m.reference,m.reason]))}
  ];return {from,to,timeZone:'America/Argentina/Buenos_Aires',cutoff,files};
}
