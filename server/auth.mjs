import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash, verify, createPublicKey } from 'node:crypto';
import { promisify } from 'node:util';
import { check, string } from '../shared/domain.mjs';
const scrypt=promisify(scryptCb);
export const token=()=>randomBytes(32).toString('base64url');
export const hash=x=>createHash('sha256').update(x).digest('hex');
export function email(value) {const e=string(value,254).toLowerCase();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e),'Correo electrónico inválido.');return e;}
export async function passwordHash(value) {check(typeof value==='string'&&value.length>=8&&value.length<=40,'La contraseña debe tener entre 8 y 40 caracteres.');const salt=token();const key=await scrypt(value,salt,64);return salt+':'+key.toString('hex');}
export async function passwordCheck(value,stored) {if(typeof value!=='string'||value.length>128)return false;const [salt,key]=(stored??('invalid:'+('00'.repeat(64)))).split(':');const derived=await scrypt(value,salt,64);return timingSafeEqual(derived,Buffer.from(key,'hex'));}
let cachedKeys;let keysUntil=0;
export async function verifyGoogle(jwt,audience,nonce) {
  check(typeof jwt==='string'&&jwt.length<16000,'Respuesta de Google inválida.');const parts=jwt.split('.');check(parts.length===3,'Token inválido.');
  const header=JSON.parse(Buffer.from(parts[0],'base64url'));const payload=JSON.parse(Buffer.from(parts[1],'base64url'));
  check(header.alg==='RS256'&&typeof header.kid==='string','Firma de Google inválida.');
  if(!cachedKeys||Date.now()>keysUntil||!cachedKeys.some(k=>k.kid===header.kid)) {
    const res=await fetch('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(10000)});check(res.ok,'No se pudo verificar Google.');cachedKeys=(await res.json()).keys;keysUntil=Date.now()+3600000;
  }
  const jwk=cachedKeys.find(k=>k.kid===header.kid);check(jwk,'Certificado desconocido.');
  check(verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),createPublicKey({key:jwk,format:'jwk'}),Buffer.from(parts[2],'base64url')),'Firma de Google inválida.');
  check(['https://accounts.google.com','accounts.google.com'].includes(payload.iss)&&payload.aud===audience&&payload.exp*1000>Date.now()&&payload.iat*1000<Date.now()+60000&&payload.nonce===nonce&&payload.email_verified===true&&typeof payload.sub==='string','Credenciales de Google inválidas.');
  return payload;
}
