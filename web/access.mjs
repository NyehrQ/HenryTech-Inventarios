import {OFFLINE} from '../shared/domain.mjs';
export const ACCESS_LABELS={trial:'Prueba gratuita',active:'Activo',grace:'Período de gracia',expired:'Solo consulta',blocked:'Carga suspendida',readonly:'Solo consulta'};

// La última validación autoriza 72 horas completas. Solo una respuesta nueva
// puede actualizar el estado comercial; el teléfono no adelanta un corte.
export function clientAccess(license,now,clockTrusted=true){
  if(!license)return {phase:'unknown',canRead:true,canWrite:false,graceDays:0,reconnect:true};
  const valid=[license.end,license.graceEnd,license.offlineUntil,now].every(Number.isFinite);
  const until=Number.isFinite(license.serverTime)?license.serverTime+OFFLINE:license.offlineUntil;
  const reconnect=!clockTrusted||!valid||now>=until;
  const canWrite=!!license.canWrite&&!reconnect&&!['blocked','expired'].includes(license.phase);
  const phase=canWrite?license.phase:['blocked','expired'].includes(license.phase)?license.phase:'readonly';
  return {...license,offlineUntil:until,phase,canRead:true,canWrite,reconnect,graceDays:valid?Math.max(0,Math.ceil((license.graceEnd-now)/86400000)):0};
}
export function accessMessage(access){
  if(access.phase==='blocked')return 'La carga de información está suspendida por la administración. Podés consultar y exportar todos tus datos.';
  if(access.phase==='expired')return 'Tu período de acceso terminó. Podés seguir consultando y exportando todos tus registros.';
  let message=access.phase==='grace'?'No hay un pago vigente registrado.'+(access.graceDays?' Tenés '+access.graceDays+' día'+(access.graceDays===1?'':'s')+' de gracia.':''):'';
  if(!access.canWrite)message+=(message?' ':'')+'Tu cuenta está en modo consulta. Podés consultar y exportar todos tus registros.';
  return message;
}
