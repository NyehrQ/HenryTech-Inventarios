import {createHmac,timingSafeEqual} from 'node:crypto';
import {OFFLINE} from '../shared/domain.mjs';
export function issueOfflinePermit(key,storeId,license){
  if(!license.canWrite)return null;
  const payload=Buffer.from(JSON.stringify({v:1,storeId,issuedAt:license.serverTime,until:license.serverTime+OFFLINE})).toString('base64url');
  return payload+'.'+createHmac('sha256',key).update(payload).digest('base64url');
}
export function allowsOfflineCommand(key,storeId,command,now=Date.now()){
  try{
    const permit=command.offlinePermit;if(typeof permit!=='string'||permit.length>1500)return false;
    const parts=permit.split('.');if(parts.length!==2)return false;
    const expected=createHmac('sha256',key).update(parts[0]).digest(),received=Buffer.from(parts[1],'base64url');
    if(received.length!==expected.length||!timingSafeEqual(received,expected))return false;
    const data=JSON.parse(Buffer.from(parts[0],'base64url'));
    return data.v===1&&data.storeId===storeId&&Number.isFinite(command.createdAt)&&Number.isFinite(data.issuedAt)&&data.until===data.issuedAt+OFFLINE&&command.createdAt>=data.issuedAt&&command.createdAt<data.until&&command.createdAt<=now+60000;
  }catch{return false;}
}
