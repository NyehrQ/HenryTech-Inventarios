import {remapProductReferences,addProductDependencies} from '../shared/command-ids.mjs';
export {addProductDependencies};
export const SYNC_INTERVAL=12*60*60*1000;
export const DEFAULT_CENTRAL = 'https://app.henrytech.com.ar';
export const CONNECTION_ERROR = 'Error del sistema al intentar ingresar';

export function centralOrigin(value, { allowLocalHttp = false } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Ingresá una dirección válida de la central.'); }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(allowLocalHttp && local && url.protocol === 'http:')) {
    throw new Error('Esta versión requiere una central HTTPS. Para probar en este ordenador, usá la APK de prueba.');
  }
  if (url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('Ingresá solo el dominio de la central.');
  }
  if (local && url.port === '8788') throw new Error('El puerto 8788 es el panel de administración. La app se conecta al puerto 8787.');
  return url.origin;
}

export async function request(base, route, { data, token, fetcher = globalThis.fetch } = {}) {
  let response, result;
  try {
    response = await fetcher(base + route, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(18000)
    });
    result = await response.json();
  } catch { const error=new Error(CONNECTION_ERROR);error.code='UNAVAILABLE';throw error; }
  if (!response.ok) {
    const error = new Error(result?.error ?? CONNECTION_ERROR);
    error.code = result?.code;
    throw error;
  }
  return result;
}

// Persist only after the candidate server has actually answered as this API.
export async function connectCentral(value, { allowLocalHttp = false, persist, fetcher } = {}) {
  const origin = centralOrigin(value, { allowLocalHttp });
  const config = await request(origin, '/api/config', { fetcher });
  if (!config || typeof config.googleEnabled !== 'boolean' || typeof config.production !== 'boolean') {
    throw new Error('La dirección no corresponde a una central de Henrytech Gestión.');
  }
  await persist(origin);
  return config;
}
export function deliveryStatus(cache,command){return cache.delivery?.[command.id]??(cache.syncError?.id===command.id?'rejected':'unknown');}
export function canDiscard(cache,command){return !!command&&['never','rejected'].includes(deliveryStatus(cache,command));}
export function acceptSync(cache,result,previous={}){
  const accepted=new Set(result.accepted),mappings=(result.idMappings??[]).filter(m=>accepted.has(m.commandId));
  cache.pending=cache.pending.filter(c=>!accepted.has(c.id)).map(c=>{const result=remapProductReferences(c,mappings);if(mappings.length&&result.productDependencies){for(const mapping of mappings)if(result.productDependencies[mapping.from]===mapping.commandId)delete result.productDependencies[mapping.from];if(!Object.keys(result.productDependencies).length)delete result.productDependencies;}return result;});
  cache.delivery??={};for(const id of accepted)delete cache.delivery[id];
  if(result.failure)cache.delivery[result.failure.id]='rejected';
  for(const command of cache.pending)if(cache.delivery[command.id]==='sending')cache.delivery[command.id]=['unknown','sending'].includes(previous[command.id])?'unknown':'never';
  cache.base=result.state;cache.store=result.store;cache.license=result.license;cache.lastTime=result.license.serverTime;cache.syncError=result.failure;cache.lastConnected=result.license.serverTime;return cache;
}
