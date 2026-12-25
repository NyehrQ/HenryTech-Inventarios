// Run Node directly under Task Scheduler, without a PowerShell parent process.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {createService} from '../server/server.mjs';
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function startCentral({root=projectRoot,loadEnvironment=true,apiPort,adminPort,serviceOptions={},quiet=false}={}){
  if(loadEnvironment){
    // Preserve the same .env interpretation used by the installed Windows runner.
    for(const line of readFileSync(path.join(root,'.env'),'utf8').replace(/^\uFEFF/,'').split(/\r?\n/)){const match=/^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);if(match)process.env[match[1]]=match[2];}
  }
  const runtime=path.join(root,'.runtime');mkdirSync(runtime,{recursive:true});
  const service=createService({dataDir:path.join(root,'data'),...serviceOptions});
  service.api.listen(Number(apiPort??process.env.PORT??8787),'127.0.0.1',()=>{if(!quiet)console.log('API disponible en puerto '+service.api.address().port);});
  service.central.listen(Number(adminPort??process.env.ADMIN_PORT??8788),'127.0.0.1',()=>{
    writeFileSync(path.join(runtime,'central-url.txt'),'http://127.0.0.1:'+service.central.address().port+'/#'+service.adminKey,{mode:0o600});
    if(!quiet)console.log('Central disponible en este ordenador, puerto '+service.central.address().port);
  });
  const reminders=setInterval(()=>{service.runReminders?.().catch(error=>console.error('No se completó el aviso de entrega: '+error.message));},60000);reminders.unref();
  const cleanup=setInterval(()=>{const now=Date.now();service.db.prepare('DELETE FROM sessions WHERE expires<?').run(now);service.db.prepare('DELETE FROM links WHERE expires<?').run(now);service.db.prepare('DELETE FROM oauth WHERE expires<?').run(now);service.db.prepare('DELETE FROM catalog_recovery WHERE expires<?').run(now);},3600000);cleanup.unref();
  const close=service.close.bind(service);service.close=()=>{clearInterval(cleanup);clearInterval(reminders);close();};return service;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const log=message=>{try{mkdirSync(path.join(projectRoot,'.runtime'),{recursive:true});appendFileSync(path.join(projectRoot,'.runtime','server-startup.log'),new Date().toISOString()+' '+message+'\n');}catch{}};
  const fail=error=>{log('ERROR '+error.message);console.error('No se pudo iniciar Henrytech: '+error.message);process.exit(1);};
  try{
    const service=startCentral();service.api.on('error',fail);service.central.on('error',fail);
    service.api.once('listening',()=>log('API iniciada en loopback.'));
    process.once('SIGINT',()=>{service.close();process.exit(0);});process.once('SIGTERM',()=>{service.close();process.exit(0);});
  }catch(error){fail(error);}
}
