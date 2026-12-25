export function googleReturnHtml(flow,ticket){
  const link='henrytechgestion://oauth?flow='+encodeURIComponent(flow)+'&ticket='+encodeURIComponent(ticket);
  return '<h2>Tu cuenta está lista</h2><p>Ya confirmamos tu acceso con Google.</p><p><a id="google-app-return" href="'+link+'">Volver a Henrytech Gestión</a></p><p id="google-return-status">Tocá el botón para continuar en la app.</p><script type="module" src="/web/google-return.mjs"></script>';
}
