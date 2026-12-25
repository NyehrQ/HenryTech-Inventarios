import {validGTIN} from '../shared/gtin.mjs';
import {exportBinary} from './storage.mjs';

export function variantCode(p,v){
  // Stable across devices, edits and stock movements. Never resolve collisions silently.
  let h=14695981039346656037n;
  for(const c of p.id+'/'+v.id) h=BigInt.asUintN(64,(h^BigInt(c.codePointAt(0)))*1099511628211n);
  return 'HTV'+h.toString(36).toUpperCase().padStart(13,'0');
}
export function matches(products,raw){
  const code=raw.trim(), found=[];
  if(!code)return found;
  for(const p of products){
    if(p.archived||p.deleted)continue;
    for(const v of p.variants){
      if(p.sku?.trim()===code||(code.startsWith('HTV')&&variantCode(p,v)===code))found.push({p,v});
    }
  }
  return found;
}
export function newCode(products){
  let code;
  do{code='HT'+crypto.randomUUID().replaceAll('-','').slice(0,14).toUpperCase();}
  while(products.some(p=>p.sku===code));
  return code;
}
export function printable(code){return /^[ -~]{1,40}$/.test(code)}

function panel(title){
  const el=document.createElement('dialog');
  el.className='code-panel';
  el.innerHTML='<div class="dialog-head"><h2></h2><button type="button" aria-label="Cerrar">✕</button></div><section></section>';
  el.querySelector('h2').textContent=title;
  el.querySelector('button').onclick=()=>el.close();
  el.onclose=()=>el.remove();
  document.body.append(el);
  el.showModal();
  return el;
}
function option(parent,label,click){
  const b=document.createElement('button');
  b.type='button'; b.textContent=label; b.onclick=click;
  parent.append(b);
}
export async function label(p,v){
  const {Encoder}=await import('./vendor/barcodes.mjs');
  const el=panel('Etiqueta · Code 128'), body=el.querySelector('section');
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  const title=p.name+' · '+v.name;
  const sku=p.sku?.trim(), automatic=variantCode(p,v);
  function draw(value){
    const code=value;
    const bits=new Encoder(code,{}).encode().data;
    canvas.width=(bits.length+32)*4; canvas.height=400;
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,400);
    ctx.fillStyle='black';ctx.textAlign='center';ctx.font='bold 32px sans-serif';
    ctx.fillText(title,canvas.width/2,52,canvas.width-48);
    for(let i=0;i<bits.length;i++)if(bits[i]==='1')ctx.fillRect(64+i*4,80,4,236);
    ctx.font='34px monospace';ctx.fillText(code,canvas.width/2,370);
  }
  body.append(canvas);
  draw(p.variants.length===1&&printable(sku||'')?sku:automatic);
  option(body,'Guardar etiqueta PNG',()=>canvas.toBlob(async blob=>{
    if(blob)exportBinary('etiqueta.png',await blob.arrayBuffer(),'image/png');
  }));
  if(!window.HenryNative)option(body,'Imprimir',()=>window.print());
  if(p.variants.length===1&&printable(sku||'')){
    option(body,'Usar código interno de variante',()=>draw(automatic));
    option(body,'Usar SKU del producto',()=>draw(sku));
  }
  const note=document.createElement('small');
  note.textContent='Código interno para tu tienda. Imprimí sin recortar los márgenes blancos.';
  body.append(note);
}

// Unlock audio during the tap that opens the reader, before requesting the camera.
let audio;
function prepareSound(){
  try{
    audio??=new AudioContext();
    if(audio.state!=='running')audio.resume().catch(()=>{});
  }catch{/* Audio is optional on older WebViews. */}
}
function beep(){
  if(!audio)return;
  try{
    const tone=audio.createOscillator(), gain=audio.createGain(), now=audio.currentTime;
    tone.frequency.value=2350;
    gain.gain.setValueAtTime(0,now);
    gain.gain.linearRampToValueAtTime(0.12,now+0.005);
    gain.gain.setValueAtTime(0.12,now+0.08);
    gain.gain.linearRampToValueAtTime(0,now+0.1);
    tone.connect(gain).connect(audio.destination);
    tone.start(now);
    tone.stop(now+0.1);
  }catch{/* A muted or unavailable device must not block a sale. */}
}

export async function scan({products,select,assign,lookup,create}){
  prepareSound();
  const el=panel(create?'Añadir por escaneo':'Escanear código'), body=el.querySelector('section');
  body.innerHTML='<video muted playsinline></video><small role="status">Iniciando cámara…</small><form><input aria-label="Código" placeholder="Ingresá el código" maxlength="80" required autocomplete="off"><button>Usar código</button></form><div class="code-options"></div>';
  const video=body.querySelector('video'), status=body.querySelector('small'), options=body.querySelector('div');
  let stream,timer,pendingCode,stopped=false;
  function stop(){
    stopped=true; clearTimeout(timer);
    stream?.getTracks().forEach(t=>t.stop());
    video.srcObject=null; video.hidden=true;
    document.removeEventListener('visibilitychange',hide);
  }
  function hide(){if(document.hidden&&video.srcObject){stop();status.textContent='Cámara pausada. Volvé a abrir el lector para reanudar.'}}
  document.addEventListener('visibilitychange',hide);
  el.addEventListener('close',stop);
  let busy=false;
  async function offerProduct(code){
    busy=true;
    stop();
    const form=body.querySelector('form');
    form.hidden=true;
    status.textContent='Buscando el producto en catálogos públicos…';
    let result;
    try{result=validGTIN(code)?await lookup(code):{product:null}}catch{result={unavailable:true}}
    if(!el.open)return;
    const item=result.product;
    if(item){
      beep();
      status.textContent=item.name+' · '+code+' · '+item.source+' (ODbL)';
    }else{
      status.textContent=(result.unavailable?'No se pudo completar la consulta. Revisá la conexión.':'Código no reconocido.')+' '+code;
    }
    option(options,item?'Revisar y añadir':'Cargar manualmente',()=>{el.close();create(code,item)});
    option(options,'Escanear otro',()=>{el.close();scan({products,select,lookup,create})});
  }
  function read(raw){
    if(busy)return;
    const code=raw.trim();
    if(assign&&pendingCode===code)return;
    pendingCode=null;
    options.replaceChildren();
    if(!code||code.length>80||/[\x00-\x1f]/.test(code)){
      status.textContent=create?'Código no reconocido. Probá con otro.':'Código no válido. Probá con otro.';
      return;
    }
    const found=matches(products(),code);
    function finish(fn){el.close();fn()}
    if(!found.length){
      if(create)return offerProduct(code);
      status.textContent='Código sin registrar. Probá con otro.';
      if(assign){
        status.textContent='Código no reconocido. Confirmá para asociarlo al producto.';
        pendingCode=code;
        option(options,'Asociar '+code,()=>{stop();finish(()=>assign(code))});
      }
      return;
    }
    stop();
    beep();
    body.querySelector('input').value=code;
    if(assign)return finish(()=>assign(code));
    if(create&&found.length===1){
      status.textContent='Ya está en tu inventario: '+found[0].p.name;
      option(options,'Ver producto',()=>finish(()=>select(found[0])));
      return;
    }
    if(found.length===1)return finish(()=>select(found[0]));
    status.textContent='Elegí la variante';
    for(const item of found)option(options,item.p.name+' · '+item.v.name,()=>finish(()=>select(item)));
  }
  body.querySelector('form').onsubmit=e=>{e.preventDefault();e.stopPropagation();read(body.querySelector('input').value)};
  try{
    const z=await import('./vendor/barcodes.mjs');
    if(stopped||!el.open)return;
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
    if(stopped||!el.open||document.hidden)return stop();
    video.srcObject=stream;
    await video.play();
    const reader=new z.MultiFormatReader(), canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    status.textContent=create?'Centrá el código del envase. Se consultarán catálogos públicos.':'Centrá el código de barras o QR en la imagen.';
    function frame(){
      if(stopped||!el.open||document.hidden)return stop();
      const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight));
      const w=canvas.width=Math.floor(video.videoWidth*scale), h=canvas.height=Math.floor(video.videoHeight*scale);
      let result;
      if(w&&h){
        ctx.drawImage(video,0,0,w,h);
        const data=ctx.getImageData(0,0,w,h).data, gray=new Uint8ClampedArray(w*h);
        for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2;
        try{result=reader.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray,w,h))))}
        catch{/* No readable symbol in this frame. */}
      }
      if(result)read(result.getText());
      if(stopped)return;
      timer=setTimeout(frame,250);
    }
    frame();
  }catch{
    stop();status.textContent='Cámara no disponible. Revisá el permiso y la conexión HTTPS o ingresá el código a mano.';
  }
}
