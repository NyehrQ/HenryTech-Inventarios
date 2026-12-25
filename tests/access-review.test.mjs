import {addCalendarMonths} from '../shared/calendar.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {clientAccess,accessMessage} from '../web/access.mjs';
import {license,paymentPeriod,DAY,GRACE,MONTH} from '../shared/domain.mjs';
const start=Date.UTC(2026,10,17,12),end=start+15*DAY;

test('La última autorización dura 72 horas completas aunque venza prueba o gracia; una respuesta nueva aplica el corte',()=>{
  const cached=license({trialEnd:end},end-1);
  assert.equal(clientAccess(cached,end+DAY).phase,'trial');assert.equal(clientAccess(cached,end+DAY).canWrite,true);
  const issued=end+GRACE-1,grace=license({trialEnd:end},issued);
  assert.equal(clientAccess(grace,issued+3*DAY-1).canWrite,true);assert.equal(clientAccess(grace,issued+3*DAY).canWrite,false);
  assert.equal(clientAccess(license({trialEnd:end},end+GRACE),end+GRACE).canWrite,false);
  assert.doesNotMatch(accessMessage(clientAccess(grace,issued+3*DAY)),/central|conexión|conectate|internet/i);
});
test('Un período pago usa meses calendario y descuenta únicamente la gracia consumida',()=>{
  assert.equal(MONTH,30*DAY+9*3600000+36*60000);
  for(const days of [0,1,2.5,6.99,7,20]){
    const now=end+days*DAY,term=paymentPeriod({trialEnd:end},now);
    assert.equal(term.graceUsed,Math.min(days,7)*DAY);assert.equal(term.end-now,addCalendarMonths(now,1)-now-Math.min(days,7)*DAY);
  }
  const ahead=paymentPeriod({trialEnd:end},end-2*DAY);assert.equal(ahead.graceUsed,0);assert.equal(ahead.end,addCalendarMonths(end,1));
});
test('La suspensión central conserva la lectura y no se levanta al registrar un pago',()=>{
  const store={trialEnd:end,blocked:true};const term=paymentPeriod(store,end+2*DAY);
  const blocked=clientAccess(license({...store,paidUntil:term.end},end+2*DAY),end+2*DAY);
  assert.equal(blocked.phase,'blocked');assert.equal(blocked.canWrite,false);assert.equal(blocked.canRead,true);assert.match(accessMessage(blocked),/administración/);
});
test('Sin autorización offline vigente o después de reiniciar el teléfono, se conserva la consulta',()=>{
  const cached=license({trialEnd:end},start);
  const stale=clientAccess(cached,start+3*DAY);assert.equal(stale.canWrite,false);assert.equal(stale.canRead,true);assert.match(accessMessage(stale),/modo consulta/);assert.doesNotMatch(accessMessage(stale),/central|conexión|conectate/i);
  assert.equal(clientAccess(cached,start,false).canWrite,false);assert.equal(clientAccess(cached,start,false).canRead,true);
  const missing=clientAccess(null,start);assert.equal(missing.canWrite,false);assert.equal(missing.canRead,true);
});
