import {accountDeletionFields} from './account-delete-ui.mjs';

const box=document.querySelector('#account-form');
const kind=box.dataset.kind;
const reset=kind==='reset';
const request=kind==='request-delete';
const fields=reset?'<label>Contraseña nueva (8 a 40 caracteres)<input name="password" type="password" required minlength="8" maxlength="40" autocomplete="new-password"></label>':
  request?'<label>Correo electrónico<input name="email" type="email" required autocomplete="email"></label>':accountDeletionFields();
box.innerHTML='<form>'+fields+'<p class="form-error" role="alert"></p><button>'+(reset?'Guardar contraseña':request?'Enviar confirmación':'Confirmar eliminación')+'</button></form>';
box.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button'),data=Object.fromEntries(new FormData(form));
  button.disabled=true;
  try{
    const route=request?'/api/account/delete-request':location.pathname+location.search;
    const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error);
    box.textContent=result.message??(reset?'Contraseña actualizada. Volvé a iniciar sesión en la app.':data.mode==='keep'?'Cuenta eliminada. Los datos de tu tienda se conservaron.':'Cuenta y datos eliminados.');
  }catch(error){form.querySelector('.form-error').textContent=error.message;button.disabled=false;}
});
