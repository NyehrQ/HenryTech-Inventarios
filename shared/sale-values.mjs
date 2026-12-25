export function netSaleLines(sale){
  if(!sale.subtotalCents)return sale.lines.map(line=>({...line,netCents:0,discountCents:0}));
  const total=BigInt(sale.subtotalCents),discount=BigInt(sale.discountCents??0);
  const parts=sale.lines.map((line,index)=>{const n=discount*BigInt(line.totalCents);return {index,cents:Number(n/total),remainder:n%total};});
  let left=(sale.discountCents??0)-parts.reduce((n,p)=>n+p.cents,0);
  for(const p of [...parts].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1)){if(!left)break;p.cents++;left--;}
  return sale.lines.map((line,index)=>({...line,discountCents:parts[index].cents,netCents:line.totalCents-parts[index].cents}));
}
export function creditNotesFor(state){
  const notes=state.creditNotes??[],withNotes=new Set(notes.map(n=>n.saleId));
  return [...notes,...state.sales.filter(s=>s.status==='anulada'&&!withNotes.has(s.id)).map(s=>({id:'legacy_'+s.id,saleId:s.id,type:'total',reason:s.voidReason??'Anulación anterior',at:s.voidedAt??s.at,recordedAt:s.voidedAt??s.recordedAt??s.at,amountCents:s.totalCents,legacy:true,lines:netSaleLines(s).map((line,lineIndex)=>({lineIndex,productId:line.productId,variantId:line.variantId,quantityMilli:line.quantityMilli,restockMilli:line.quantityMilli,amountCents:line.netCents}))}))];
}
export function saleBalance(state,sale){
  const notes=creditNotesFor(state).filter(n=>n.saleId===sale.id),voidedCents=notes.reduce((n,x)=>n+x.amountCents,0),movements=(state.cashMovements??[]).filter(m=>m.saleId===sale.id);
  const collectedCents=movements.filter(m=>m.kind==='cobro').reduce((n,m)=>n+m.amountCents,0),refundedCents=movements.filter(m=>m.kind==='devolucion').reduce((n,m)=>n+m.amountCents,0);
  const netCommercialCents=sale.totalCents-voidedCents,netCollectedCents=collectedCents-refundedCents;
  return {notes,movements,voidedCents,collectedCents,refundedCents,netCommercialCents,netCollectedCents,balanceCents:netCommercialCents-netCollectedCents,remaining:sale.lines.map((line,lineIndex)=>({lineIndex,quantityMilli:line.quantityMilli-notes.reduce((n,note)=>n+note.lines.filter(l=>l.lineIndex===lineIndex).reduce((n,l)=>n+l.quantityMilli,0),0)}))};
}
export const saleStatusLabel=status=>({confirmada:'Confirmada',parcialmente_anulada:'Parcialmente anulada',anulada:'Anulada'}[status]??status);
