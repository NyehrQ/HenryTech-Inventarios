export function accountDeletionFields() {
  return `<fieldset class="delete-options"><legend>Elegí qué querés eliminar</legend>
    <label class="check"><input type="radio" name="mode" value="keep" required>
      <span>Solo eliminar la cuenta<small>Conservá la tienda. Podrás recuperarla al verificar la misma identidad.</small></span></label>
    <label class="check"><input type="radio" name="mode" value="full" required>
      <span>Eliminar la cuenta y los datos<small>Se borrarán tu tienda, su inventario, ventas y entregas.</small></span></label>
    </fieldset><label>Escribí ELIMINAR para confirmar<input name="confirm" required autocomplete="off"></label>`;
}
