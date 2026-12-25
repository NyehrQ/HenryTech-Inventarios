import {packagedProduct} from './packaged-products.mjs';
import {catalogWorkbook} from '../shared/catalog.mjs';
import {findRecoveryBackup,weeklyFiles,readBackupState,ensureWeeklyBackups} from './weekly-backups.mjs';
import {deletionRegistry} from './deletions.mjs';
import {hasUsedTrial,rememberAccount,seedAccountHistory} from './account-history.mjs';
import {sendDeliveryReminders} from './reminder-mail.mjs';
import {remapProductReferences} from '../shared/command-ids.mjs';
import {commercialReport} from '../shared/commercial-report.mjs';
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, transact, storeView } from './db.mjs';
import { token, hash, email, passwordHash, passwordCheck, verifyGoogle } from './auth.mjs';
import {googleReturnHtml} from './google-return.mjs';
import {isShopCategory} from '../shared/shop-profiles.mjs';
import {issueOfflinePermit,allowsOfflineCommand} from './offline-permits.mjs';
import {writeStoreBackup,writeCentralBackup,listStoreBackups,purgeStoreBackups} from './backups.mjs';
import { DAY, license, paymentPeriod, emptyState, applyCommand, check, id, string, integer, DomainError } from '../shared/domain.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createService(options={}) {
  const dataDir=options.dataDir??process.env.DATA_DIR??path.join(root,'data');mkdirSync(dataDir,{recursive:true});
  const db=openDb(options.dbPath??path.join(dataDir,'central.sqlite'));
  const config={publicUrl:process.env.PUBLIC_URL??'http://127.0.0.1:8787',production:process.env.NODE_ENV==='production',googleClient:process.env.GOOGLE_CLIENT_ID,googleSecret:process.env.GOOGLE_CLIENT_SECRET,mailKey:process.env.RESEND_API_KEY,mailFrom:process.env.MAIL_FROM,contact:process.env.SUPPORT_EMAIL??'',backupDir:process.env.BACKUP_DIR??path.join(root,'..','respaldos'),...options};
  if(config.production){check(config.publicUrl.startsWith('https://'),'PUBLIC_URL debe usar HTTPS.');check(config.contact&&config.mailKey&&config.mailFrom,'Configurá SUPPORT_EMAIL, RESEND_API_KEY y MAIL_FROM para producción.');}
  let adminKey=options.adminKey;
  if(!adminKey){const keyPath=path.join(dataDir,'admin.key');if(!existsSync(keyPath))writeFileSync(keyPath,token(),{mode:0o600});adminKey=readFileSync(keyPath,'utf8').trim();}
  const outbox=[];const rates=new Map();const registry=deletionRegistry(options.deletionsFile??(options.dbPath===':memory:'?null:path.join(dataDir,'account-deletions.jsonl')));registry.apply(db);
  transact(db,()=>seedAccountHistory(db));
  function rate(req,limit=60){const key=req.socket.remoteAddress;const now=Date.now();let r=rates.get(key);if(!r||r.until<now){r={count:0,until:now+60000};rates.set(key,r);}if(rates.size>10000)for(const [k,v]of rates)if(v.until<now)rates.delete(k);check(++r.count<=limit,'Demasiados intentos. Esperá un minuto.','RATE');}
  function user(req){const raw=(req.headers.authorization??'').replace(/^Bearer /,'');check(raw.length>=32,'Iniciá sesión nuevamente.','AUTH');const row=db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?').get(hash(raw),Date.now());check(row,'La sesión venció. Iniciá sesión nuevamente.','AUTH');return row;}
  function session(u){const t=token();db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(t),u.id,Date.now()+30*DAY);return {token:t,user:{id:u.id,email:u.email,verified:!!u.verified}};}
  function getStore(u){const row=db.prepare('SELECT * FROM stores WHERE owner_id=?').get(u.id);check(row,'Primero creá tu tienda.','NO_STORE');return row;}
  function snapshot(row){const state=JSON.parse(row.state),access=license(storeView(row));access.offlinePermit=issueOfflinePermit(adminKey,row.id,access);return {store:{...storeView(row),category:state.storeProfile?.category??'otros'},license:access,state};}
  function admin(req){const t=req.headers['x-admin-key'];check(typeof t==='string'&&t.length===adminKey.length&&timingSafeEqual(Buffer.from(t),Buffer.from(adminKey)),'Acceso exclusivo de la central.','AUTH');}
  function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
  function html(res,body,status=200){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/web/style.css"><title>Henrytech Gestión</title><main class="legal"><h1>Henrytech Gestión</h1>'+body+'</main></html>');}
  async function body(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;check(size<=1024*1024,'Solicitud demasiado grande.');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw new DomainError('Solicitud inválida.');}}
  async function sendMail(message){
    if(config.mailSender)return config.mailSender(message);
    if(!config.production&&!config.mailKey){outbox.push({...message,at:Date.now()});return;}
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+config.mailKey,'Content-Type':'application/json',...(message.idempotencyKey?{'Idempotency-Key':message.idempotencyKey}:{})},body:JSON.stringify({from:config.mailFrom,to:[message.email],subject:message.subject,text:message.text}),signal:AbortSignal.timeout(15000)});check(response.ok,'No se pudo enviar el correo. Volvé a intentarlo.','MAIL');
  }
  async function mailLink(u,kind){const raw=token();db.prepare('INSERT INTO links VALUES(?,?,?,?)').run(hash(raw),u.id,kind,Date.now()+(kind==='verify'?2*3600000:3600000));const url=config.publicUrl+'/account/'+kind+'?token='+raw;const subject={verify:'Confirmá tu correo',reset:'Restablecer contraseña',delete:'Confirmar eliminación de cuenta'}[kind];await sendMail({email:u.email,subject:subject+' · Henrytech Gestión',url,text:subject+': '+url+'\nSi no lo solicitaste, ignorá este mensaje.'});}
  function deleteUser(userId, request){
    check(request.confirm==='ELIMINAR','Escribí ELIMINAR para confirmar.');
    const mode=request.mode??'legacy';
    check(['keep','full'].includes(mode)||request.mode===undefined,'Elegí qué querés eliminar.');
    const entry=transact(db,()=>{
      const user=db.prepare('SELECT * FROM users WHERE id=?').get(userId);
      check(user,'Cuenta no disponible.','AUTH');
      const store=db.prepare('SELECT id FROM stores WHERE owner_id=?').get(userId);
      const entry=registry.record(user,store?.id,mode);
      registry.applyEntry(db,entry);
      return entry;
    });
    if(mode==='full'&&entry.storeId){
      try{purgeStoreBackups(config.backupDir,entry.storeId);}
      catch(error){console.error('No se pudo completar la limpieza de copias individuales:',error.code);}
    }
  }
  function onboardingOptions(user){
    if(!user.verified)return {};
    return {trialAvailable:!hasUsedTrial(db,user),canRestoreStore:!!registry.retainedStore(db,user)};
  }
  function createStore(userId,data){
    return transact(db,()=>{
      const owner=db.prepare('SELECT * FROM users WHERE id=?').get(userId);
      check(owner?.verified,'Confirmá tu correo antes de crear la tienda.','VERIFY');
      check(!db.prepare('SELECT id FROM stores WHERE owner_id=?').get(owner.id),'Tu cuenta ya tiene una tienda.');
      const retained=registry.retainedStore(db,owner);
      if(retained){
        db.prepare('UPDATE stores SET owner_id=? WHERE id=?').run(owner.id,retained.id);
        db.prepare('DELETE FROM users WHERE id=?').run(retained.owner_id);
      }else{
        const name=string(data.name,70),category=data.category??'otros';
        check(isShopCategory(category),'Elegí una categoría de tienda válida.');
        const now=Date.now(),state=emptyState();
        state.storeProfile={category,version:1};
        const trialSkipped=hasUsedTrial(db,owner);
        const trialEnd=trialSkipped?now:now+15*DAY;
        db.prepare('INSERT INTO stores(id,owner_id,name,trial_end,created_at,state,trial_skipped) VALUES(?,?,?,?,?,?,?)')
          .run(randomUUID(),owner.id,name,trialEnd,now,JSON.stringify(state),Number(trialSkipped));
      }
      rememberAccount(db,owner,true);
      return snapshot(getStore(owner));
    });
  }
  function sendWorkbook(res,bytes,name){res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store'});res.end(Buffer.from(bytes));}
  const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Permissions-Policy':'camera=(self), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; img-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"};
  async function handle(req,res,isAdmin=false){
    for(const [k,v]of Object.entries(headers))res.setHeader(k,v);
    const origin=req.headers.origin;
    if(origin){const allowed=[new URL(config.publicUrl).origin,'https://app.henrytech.local'];if(!config.production)allowed.push('http://127.0.0.1:8787','http://localhost:8787');if(isAdmin)allowed.push('http://127.0.0.1:8788');if(!allowed.includes(origin)){json(res,{error:'Origen no autorizado.'},403);return;}res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, X-Admin-Key');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');}
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    try{
      const url=new URL(req.url,'http://local');const p=url.pathname;const method=req.method;
      if(p==='/health')return json(res,{ok:true,version:'3.0.0-beta.15'});
      if(p==='/api/config')return json(res,{googleEnabled:!!(config.googleClient&&config.googleSecret),production:config.production,privacyUrl:config.publicUrl+'/privacy',deletionUrl:config.publicUrl+'/delete-account'});
      if(p.startsWith('/admin/api/')){
        check(isAdmin,'Ruta no disponible.','AUTH');admin(req);
        if(method==='GET'&&p==='/admin/api/stores')return json(res,{stores:db.prepare('SELECT s.*,u.email,u.verified FROM stores s JOIN users u ON u.id=s.owner_id ORDER BY s.created_at DESC').all().map(r=>({...storeView(r),email:r.owner_id.startsWith('retained:')?null:r.email,accountRetained:r.owner_id.startsWith('retained:'),license:license(storeView(r)),products:JSON.parse(r.state).products.length,sales:JSON.parse(r.state).sales.length})),outbox:config.production?[]:outbox});
        if(method==='GET'&&p==='/admin/api/store'){const row=db.prepare('SELECT * FROM stores WHERE id=?').get(url.searchParams.get('id'));check(row,'Tienda inexistente.');return json(res,{...snapshot(row),payments:db.prepare('SELECT * FROM payments WHERE store_id=? ORDER BY at DESC').all(row.id),audit:db.prepare('SELECT * FROM audit WHERE store_id=? ORDER BY at DESC').all(row.id),backups:listStoreBackups(config.backupDir,row.id)});}
        if(method==='POST'&&p==='/admin/api/backup'){const d=await body(req);const result=d.storeId?writeStoreBackup(db,config.backupDir,d.storeId):writeCentralBackup(db,config.backupDir);return json(res,result,201);}
        if(method==='POST'&&p==='/admin/api/payment'){const d=await body(req);id(d.id);id(d.storeId);integer(d.amountCents,1,Number.MAX_SAFE_INTEGER);integer(d.periods,1,12);string(d.reference,300);check(/^[0-9]{1,300}$/.test(d.reference),'La referencia de pago debe contener solo dígitos (hasta 300).');
          const result=transact(db,()=>{const duplicate=db.prepare('SELECT * FROM payments WHERE id=?').get(d.id);if(duplicate){check(duplicate.store_id===d.storeId&&duplicate.amount===d.amountCents&&duplicate.reference===d.reference&&duplicate.periods===d.periods,'El identificador de pago ya fue utilizado.','CONFLICT');return duplicate;}
            const row=db.prepare('SELECT * FROM stores WHERE id=?').get(d.storeId);check(row,'Tienda inexistente.');const now=Date.now();const term=paymentPeriod(storeView(row),now,d.periods);
            db.prepare('INSERT INTO payments VALUES(?,?,?,?,?,?,?,?,?)').run(d.id,row.id,now,d.amountCents,d.reference,d.periods,term.start,term.end,term.graceUsed);
            db.prepare('UPDATE stores SET paid_until=? WHERE id=?').run(term.end,row.id);db.prepare('INSERT INTO audit(store_id,at,action,details) VALUES(?,?,?,?)').run(row.id,now,'payment',JSON.stringify({id:d.id,...term,amountCents:d.amountCents,reference:d.reference}));return {id:d.id,...term};});return json(res,result);}
        if(method==='POST'&&p==='/admin/api/block'){const d=await body(req);id(d.storeId);check(typeof d.blocked==='boolean','Estado inválido.');const reason=string(d.reason,300);transact(db,()=>{const changes=db.prepare('UPDATE stores SET blocked=? WHERE id=?').run(d.blocked?1:0,d.storeId);check(changes.changes===1,'Tienda inexistente.');db.prepare('INSERT INTO audit(store_id,at,action,details) VALUES(?,?,?,?)').run(d.storeId,Date.now(),d.blocked?'blocked':'unblocked',reason);});return json(res,{ok:true});}
        throw new DomainError('Ruta no disponible.','NOT_FOUND');
      }
      if(method==='POST'&&p==='/api/catalog/export'){const u=user(req),row=getStore(u),d=await body(req);let state=JSON.parse(row.state),cutoff=Date.now();if(d.backupName){const file=weeklyFiles(config.backupDir).find(f=>f.name===d.backupName&&f.storeId===row.id&&!f.expired);check(file,'Respaldo no disponible.');const saved=readBackupState(file.path);state=saved.state;cutoff=saved.cutoff;}const bytes=await catalogWorkbook(state,{cutoff});return json(res,{name:'Henrytech_Catalogo.xlsx',base64:Buffer.from(bytes).toString('base64'),cutoff});}
      if(method==='POST'&&p==='/api/catalog/recovery-request'){rate(req,20);const d=await body(req),owner=email(d.email),saved=findRecoveryBackup(config.backupDir,owner,Date.now(),registry.isPurged);if(saved){const raw=token();db.prepare('INSERT INTO catalog_recovery VALUES(?,?,?,?,?)').run(hash(raw),hash(owner),saved.id,saved.name,Date.now()+3600000);const link=config.publicUrl+'/account/catalog-recovery?token='+raw;await sendMail({email:owner,subject:'Recuperar catálogo · Henrytech',url:link,text:'Confirmá que este correo te pertenece para descargar solo el catálogo: '+link+'\nEl enlace vence en una hora. No reactiva una cuenta eliminada.'});}return json(res,{message:'Si hay una copia disponible, recibirás un enlace para verificar tu correo.'});}
      if(method==='GET'&&p==='/account/catalog-recovery'){const raw=url.searchParams.get('token')??'',claim=db.prepare('SELECT * FROM catalog_recovery WHERE hash=? AND expires>?').get(hash(raw),Date.now());check(claim&&!registry.isPurged(claim.store_id),'El enlace venció o ya fue utilizado.');return html(res,'<h2>Recuperar catálogo</h2><p>Esta descarga incluye únicamente productos, variantes e insumos. No reactiva la cuenta eliminada.</p><a href="/api/catalog/recovery-download?token='+encodeURIComponent(raw)+'">Descargar catálogo Excel</a>');}
      if(method==='GET'&&p==='/api/catalog/recovery-download'){const raw=url.searchParams.get('token')??'',claim=db.prepare('SELECT * FROM catalog_recovery WHERE hash=? AND expires>?').get(hash(raw),Date.now());check(claim&&!registry.isPurged(claim.store_id),'El enlace venció o ya fue utilizado.');const file=weeklyFiles(config.backupDir).find(f=>f.name===claim.backup_name&&f.storeId===claim.store_id&&!f.expired);check(file,'El respaldo ya no está disponible.');const saved=readBackupState(file.path);check(hash(email(saved.email))===claim.email_hash,'No se pudo verificar la titularidad.');const bytes=await catalogWorkbook(saved.state,{cutoff:saved.cutoff});transact(db,()=>{const result=db.prepare('DELETE FROM catalog_recovery WHERE hash=? AND expires>?').run(hash(raw),Date.now());check(result.changes===1,'El enlace ya fue utilizado.');});return sendWorkbook(res,bytes,'Henrytech_Catalogo_Recuperado.xlsx');}
      if(p.startsWith('/api/auth/'))rate(req,90);
      if(method==='POST'&&p==='/api/auth/signup'){const d=await body(req);const e=email(d.email);const password=await passwordHash(d.password);check(!db.prepare('SELECT id FROM users WHERE email=?').get(e),'No se pudo crear la cuenta. Si ya está registrada, iniciá sesión o recuperá tu contraseña.');const u={id:randomUUID(),email:e,password,verified:0,created_at:Date.now()};transact(db,()=>{db.prepare('INSERT INTO users(id,email,password,created_at) VALUES(?,?,?,?)').run(u.id,u.email,password,u.created_at);rememberAccount(db,u);});await mailLink(u,'verify');return json(res,session(u),201);}
      if(method==='POST'&&p==='/api/auth/login'){const d=await body(req);const u=db.prepare('SELECT * FROM users WHERE email=?').get(email(d.email));const valid=await passwordCheck(d.password,u?.password);check(u&&u.password&&valid,'Correo o contraseña incorrectos.','AUTH');return json(res,session(u));}
      if(method==='POST'&&p==='/api/auth/logout'){const raw=(req.headers.authorization??'').replace(/^Bearer /,'');check(raw.length>=32,'Sesión inválida.','AUTH');db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(raw));return json(res,{ok:true});}
      if(method==='POST'&&p==='/api/auth/resend'){await body(req);const u=user(req);if(!u.verified)await mailLink(u,'verify');return json(res,{ok:true});}
      if(method==='POST'&&p==='/api/auth/reset'){const d=await body(req);const u=db.prepare('SELECT * FROM users WHERE email=?').get(email(d.email));if(u)await mailLink(u,'reset');return json(res,{message:'Si el correo está registrado, recibirás un enlace.'});}
      if(method==='POST'&&p==='/api/auth/google/start'){
        await body(req);check(config.googleClient&&config.googleSecret,'Google todavía no está configurado en la central.');const d={id:randomUUID(),secret:token(),state:token(),nonce:token(),verifier:token()};
        db.prepare('INSERT INTO oauth(id,secret_hash,state,nonce,verifier,expires) VALUES(?,?,?,?,?,?)').run(d.id,hash(d.secret),d.state,d.nonce,d.verifier,Date.now()+600000);
        const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');auth.search=new URLSearchParams({client_id:config.googleClient,redirect_uri:config.publicUrl+'/oauth/google/callback',response_type:'code',scope:'openid email',state:d.state,nonce:d.nonce,code_challenge:Buffer.from(hash(d.verifier),'hex').toString('base64url'),code_challenge_method:'S256',prompt:'select_account'});return json(res,{id:d.id,secret:d.secret,url:auth.href});}
      if(method==='GET'&&p==='/oauth/google/callback'){
        rate(req);const flow=db.prepare('SELECT * FROM oauth WHERE state=? AND expires>? AND used=0').get(url.searchParams.get('state'),Date.now());check(flow,'La solicitud de Google venció.');check(url.searchParams.get('code'),'Google no autorizó el acceso.');
        const exchange=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.googleClient,client_secret:config.googleSecret,redirect_uri:config.publicUrl+'/oauth/google/callback',code:url.searchParams.get('code'),grant_type:'authorization_code',code_verifier:flow.verifier}),signal:AbortSignal.timeout(15000)});check(exchange.ok,'No se pudo completar el acceso con Google.');const identity=await verifyGoogle((await exchange.json()).id_token,config.googleClient,flow.nonce);
        const completion=token();
        transact(db,()=>{check(db.prepare('SELECT used FROM oauth WHERE id=?').get(flow.id)?.used===0,'Solicitud utilizada.');const e=email(identity.email);let u=db.prepare('SELECT * FROM users WHERE google_sub=?').get(identity.sub);if(!u){const existing=db.prepare('SELECT * FROM users WHERE email=?').get(e);check(!existing,'Esta cuenta ya usa correo y contraseña. Ingresá con ese método; no se vinculan identidades automáticamente.');u={id:randomUUID(),email:e,google_sub:identity.sub,created_at:Date.now()};db.prepare('INSERT INTO users(id,email,google_sub,verified,created_at) VALUES(?,?,?,1,?)').run(u.id,e,identity.sub,u.created_at);rememberAccount(db,u);}db.prepare('UPDATE oauth SET user_id=?,used=1,completion_hash=? WHERE id=?').run(u.id,hash(completion),flow.id);});return html(res,googleReturnHtml(flow.id,completion));}
      if(method==='POST'&&p==='/api/auth/google/exchange'){const d=await body(req);const f=db.prepare('SELECT * FROM oauth WHERE id=? AND secret_hash=? AND completion_hash=? AND expires>? AND used=1').get(d.id,hash(string(d.secret,100)),hash(string(d.ticket,100)),Date.now());check(f?.user_id,'Código incorrecto o vencido.');const result=transact(db,()=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(f.user_id);check(u,'Cuenta no disponible.');db.prepare('DELETE FROM oauth WHERE id=?').run(f.id);return session(u);});return json(res,result);}
      if(method==='GET'&&p==='/api/packaged-product'){
        user(req);
        rate(req,60);
        return json(res,await packagedProduct(url.searchParams.get('code')??''));
      }
      if(method==='GET'&&p==='/api/me'){const u=user(req);const row=db.prepare('SELECT * FROM stores WHERE owner_id=?').get(u.id);return json(res,{user:{id:u.id,email:u.email,verified:!!u.verified},...(row?snapshot(row):{store:null,...onboardingOptions(u)})});}
      if(method==='POST'&&p==='/api/stores'){
        const owner=user(req),data=await body(req);
        return json(res,createStore(owner.id,data),201);
      }
      if(method==='POST'&&p==='/api/reports/commercial'){const u=user(req),d=await body(req),row=getStore(u);return json(res,commercialReport(JSON.parse(row.state),d));}
      if(method==='GET'&&p==='/api/snapshot')return json(res,snapshot(getStore(user(req))));
      if(method==='POST'&&p==='/api/sync'){
        const u=user(req);const d=await body(req);check(Array.isArray(d.commands)&&d.commands.length<=50,'Lote inválido.');check(Buffer.byteLength(JSON.stringify(d))<=1024*1024,'El lote supera 1 MiB.');const accepted=[],idMappings=[];let failure=null;
        for(const command of d.commands){try{const commandMappings=[];transact(db,()=>{const row=getStore(u);id(command.id);const digest=hash(JSON.stringify(command));const old=db.prepare('SELECT digest FROM operations WHERE store_id=? AND id=?').get(row.id,command.id);if(old){check(old.digest===digest,'Operación repetida con distinto contenido.','CONFLICT');const stored=db.prepare('SELECT result FROM operation_results WHERE store_id=? AND operation_id=?').get(row.id,command.id);if(stored)commandMappings.push(...JSON.parse(stored.result));return;}
          check(!row.blocked&&(license(storeView(row)).canWrite||allowsOfflineCommand(adminKey,row.id,command)),'La tienda está en modo consulta. Los registros pendientes se conservan en el dispositivo.','READ_ONLY');
          check(command.data&&typeof command.data==='object','Comando inválido.');check(!command.productDependencies||(typeof command.productDependencies==='object'&&!Array.isArray(command.productDependencies)&&Object.keys(command.productDependencies).length<=100),'Dependencias inválidas.');const mappings=[];for(const operationId of Object.values(command.productDependencies??{})){id(operationId);const result=db.prepare('SELECT result FROM operation_results WHERE store_id=? AND operation_id=?').get(row.id,operationId);check(result,'Primero confirmá el alta del producto dependiente.','CONFLICT');mappings.push(...JSON.parse(result.result));}
          const effective=remapProductReferences(command,mappings),now=Date.now(),created=[];const next=applyCommand(JSON.parse(row.state),effective,{now,actor:u.email,onIdMapping:m=>created.push(m)});db.prepare('UPDATE stores SET state=? WHERE id=?').run(JSON.stringify(next),row.id);db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(row.id,command.id,digest,now);db.prepare('INSERT INTO operation_results VALUES(?,?,?)').run(row.id,command.id,JSON.stringify(created));commandMappings.push(...created);
        });idMappings.push(...commandMappings);accepted.push(command.id);}catch(e){failure={id:command.id,code:e.code??'VALIDATION',message:e.message};break;}}
        return json(res,{...snapshot(getStore(u)),accepted,failure,idMappings});}
      if(method==='POST'&&p==='/api/account/delete'){const u=user(req);const d=await body(req);deleteUser(u.id,d);return json(res,{ok:true});}
      if(method==='POST'&&p==='/api/account/delete-request'){rate(req,20);const d=await body(req);const u=db.prepare('SELECT * FROM users WHERE email=?').get(email(d.email));if(u)await mailLink(u,'delete');return json(res,{message:'Si existe una cuenta con ese correo, recibirás un enlace de confirmación.'});}
      if(p.startsWith('/account/')){
        const kind=p.slice('/account/'.length);check(['verify','reset','delete'].includes(kind),'Ruta no disponible.');const raw=url.searchParams.get('token')??'';const link=db.prepare('SELECT * FROM links WHERE hash=? AND kind=? AND expires>?').get(hash(raw),kind,Date.now());check(link,'El enlace venció o ya fue utilizado.');
        if(kind==='verify'&&method==='GET'){transact(db,()=>{db.prepare('UPDATE users SET verified=1 WHERE id=?').run(link.user_id);db.prepare('DELETE FROM links WHERE hash=?').run(link.hash);});return html(res,'<h2>Correo confirmado</h2><p>Volvé a la app para crear tu tienda.</p>');}
        if(method==='GET')return html(res,'<h2>'+ (kind==='reset'?'Nueva contraseña':'Eliminar cuenta') +'</h2><div id="account-form" data-kind="'+kind+'"></div><script type="module" src="/web/account.mjs"></script>');
        if(method==='POST'&&kind!=='verify'){const d=await body(req);if(kind==='reset'){const pw=await passwordHash(d.password);transact(db,()=>{check(db.prepare('SELECT hash FROM links WHERE hash=?').get(link.hash),'Enlace utilizado.');db.prepare('UPDATE users SET password=? WHERE id=?').run(pw,link.user_id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(link.user_id);db.prepare('DELETE FROM links WHERE user_id=? AND kind=?').run(link.user_id,'reset');});}else{deleteUser(link.user_id,d);}return json(res,{ok:true});}
      }
      if(method==='GET'&&p==='/privacy')return html(res,`<h2>Privacidad</h2><p>Esta versión de prueba registra el correo de la cuenta, inventario, costos, ventas, datos de entrega y el estado de acceso. La información se utiliza para prestar el servicio, sincronizar dispositivos y administrar la cuenta.</p><p>Los datos se guardan en el dispositivo y en la central configurada. No se incorporan publicidad ni seguimiento comercial. El acceso con Google utiliza tu identificador y correo verificado. El servicio de correo transaccional recibe la dirección y los mensajes de autenticación. Si elegís recordatorios por correo, enviamos los avisos de entrega al correo de tu cuenta.</p><p>Podés exportar tus registros desde Cuenta y solicitar la eliminación desde la app o <a href="/delete-account">esta página</a>. Podés eliminar tu cuenta y conservar los datos de la tienda para recuperarlos al verificar la misma identidad. Si elegís eliminar también los datos, se eliminan de la central y sus copias individuales. Las copias generales rotan dentro de 30 días y la baja impide recuperar los datos al restaurarlas. Guardamos huellas de la identidad y del uso de la prueba para evitar repetir el beneficio.</p><p>Responsable y contacto: ${escape(config.contact||'PENDIENTE DE CONFIGURACIÓN: versión de desarrollo; no publicar todavía.')}</p><p>La falta de pago bloquea nuevas cargas y conserva la consulta. El plan no se cobra automáticamente desde esta aplicación.</p>`);
      if(method==='GET'&&p==='/delete-account')return html(res,'<h2>Solicitar eliminación</h2><p>Te enviaremos un enlace para confirmar la eliminación y elegir si querés conservar los datos de tu tienda.</p><div id="account-form" data-kind="request-delete"></div><script type="module" src="/web/account.mjs"></script>');
      if(method==='GET'){
        let rel=p==='/'?(isAdmin?'admin/index.html':'web/index.html'):p.slice(1);check(/^(web|shared|admin)\//.test(rel),'Ruta no disponible.','NOT_FOUND');if(rel.startsWith('admin/'))check(isAdmin,'Ruta no disponible.','NOT_FOUND');
        const target=path.resolve(root,rel);check(target.startsWith(root+path.sep)&&!rel.includes('..'),'Ruta no disponible.','NOT_FOUND');
        if(!existsSync(target))throw new DomainError('No encontrado.','NOT_FOUND');const ext=path.extname(target);const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};check(types[ext],'Ruta no disponible.','NOT_FOUND');res.writeHead(200,{'Content-Type':types[ext],'Cache-Control':'no-store'});res.end(readFileSync(target));return;
      }
      throw new DomainError('Ruta no disponible.','NOT_FOUND');
    }catch(e){const status={AUTH:401,RATE:429,NOT_FOUND:404,READ_ONLY:403,VERIFY:403,CONFLICT:409,STOCK:409}[e.code]??(e instanceof DomainError?400:500);if(status===500)console.error('Error de servidor:',e.message);json(res,{error:status===500?'Error interno. Tus datos guardados se conservan.':e.message,code:e.code??'INTERNAL'},status);}
  }
  let reminderRun=null;function runReminders(){if(!reminderRun)reminderRun=sendDeliveryReminders(db,sendMail).finally(()=>reminderRun=null);return reminderRun;}
  const api=http.createServer((req,res)=>handle(req,res,false));const central=http.createServer((req,res)=>handle(req,res,true));
  return {db,api,central,adminKey,config,outbox,handle,registry,runReminders,ensureWeeklyBackups:()=>ensureWeeklyBackups(db,config.backupDir),close(){api.close();central.close();db.close();}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const service=createService();const port=Number(process.env.PORT??8787);const adminPort=Number(process.env.ADMIN_PORT??8788);
  service.api.listen(port,process.env.BIND_HOST??'127.0.0.1',()=>console.log('API disponible en puerto '+port));
  service.central.listen(adminPort,'127.0.0.1',()=>{mkdirSync(path.join(root,'.runtime'),{recursive:true});writeFileSync(path.join(root,'.runtime','central-url.txt'),'http://127.0.0.1:'+adminPort+'/#'+service.adminKey,{mode:0o600});console.log('Central disponible en este ordenador, puerto '+adminPort);});
  const reminders=setInterval(()=>service.runReminders().catch(error=>console.error('No se pudo procesar recordatorios:',error.message)),60000);reminders.unref();
  const cleanup=setInterval(()=>{const now=Date.now();service.db.prepare('DELETE FROM sessions WHERE expires<?').run(now);service.db.prepare('DELETE FROM links WHERE expires<?').run(now);service.db.prepare('DELETE FROM oauth WHERE expires<?').run(now);service.db.prepare('DELETE FROM catalog_recovery WHERE expires<?').run(now);},3600000);cleanup.unref();
}
