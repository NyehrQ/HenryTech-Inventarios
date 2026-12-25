const link=document.querySelector('#google-app-return');
if(link&&typeof BroadcastChannel!=='undefined'){
  const url=new URL(link.href),flow=url.searchParams.get('flow'),ticket=url.searchParams.get('ticket');
  const channel=new BroadcastChannel('henrytech-google');
  channel.onmessage=event=>{if(event.data?.type==='completed'&&event.data.flow===flow){document.querySelector('#google-return-status').textContent='El ingreso se completó. Podés cerrar esta ventana.';channel.close();window.close();}};
  channel.postMessage({type:'google-return',flow,ticket});
}
