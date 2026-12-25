import {createHash} from 'node:crypto';
export async function sendDeliveryReminders(db,send,now=Date.now()){
  let count=0;for(const row of db.prepare('SELECT s.id,s.state,u.email FROM stores s JOIN users u ON u.id=s.owner_id WHERE u.verified=1').all()){
    for(const shipment of JSON.parse(row.state).shipments){const deliveryAt=Date.parse(shipment.scheduledDate+'T'+(shipment.scheduledTime||'09:00')+':00-03:00');if(shipment.reminderChannel!=='email'||!shipment.reminderEnabled||!Number.isFinite(shipment.reminderAt)||shipment.reminderAt>now||deliveryAt<=now||['cancelado','entregado'].includes(shipment.status))continue;
      const key=createHash('sha256').update(JSON.stringify([row.id,shipment.id,shipment.reminderAt,deliveryAt])).digest('hex');if(db.prepare('SELECT sent_at FROM delivery_notifications WHERE store_id=? AND shipment_id=? AND schedule_key=?').get(row.id,shipment.id,key))continue;
      await send({email:row.email,subject:'Recordatorio de entrega · Henrytech',text:'Tenés una entrega programada para el '+shipment.scheduledDate+' a las '+(shipment.scheduledTime||'09:00')+'. Revisá sus datos en Mis envíos.',idempotencyKey:'delivery-'+key});
      db.prepare('INSERT OR IGNORE INTO delivery_notifications VALUES(?,?,?,?)').run(row.id,shipment.id,key,now);count++;
    }
  }return count;
}
