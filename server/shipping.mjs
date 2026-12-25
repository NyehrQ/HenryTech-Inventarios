// Contract for future server-only integrations. Never place carrier credentials in the app.
export const carriers = Object.freeze({
  correo_argentino:{name:'Correo Argentino',docs:'https://www.correoargentino.com.ar/MiCorreo/public/img/pag/apiMiCorreo.pdf',enabled:false},
  andreani:{name:'Andreani',docs:'https://developers.andreani.com/',enabled:false}
});
export class ShippingProvider {
  async quote(_shipment){throw new Error('Integración pendiente de contrato, credenciales y homologación.');}
  async create(_shipment,_idempotencyKey){throw new Error('Integración pendiente de contrato, credenciales y homologación.');}
  async label(_providerShipmentId){throw new Error('Integración pendiente.');}
  async track(_providerShipmentId){throw new Error('Integración pendiente.');}
  async cancel(_providerShipmentId){throw new Error('Integración pendiente.');}
}
