import test from 'node:test';
import assert from 'node:assert/strict';
import {rowsToProducts,generateVariants,importCommands,commandBatch,readProductFile,templateWorkbook,IMPORT_HEADERS} from '../web/product-import.mjs';
import {emptyState,applyCommand} from '../shared/domain.mjs';
import {googleReturnHtml} from '../server/google-return.mjs';
const row=(size='S',color='Negro')=>['Remera','REM-01','Indumentaria','un.',size,color,15000,10,8000];

test('Los precios vacíos al importar no se confunden con un precio explícito de cero',()=>{
  const result=rowsToProducts([['Producto','Precio','Talle'],['Remera','','S'],['Remera',0,'M']]);
  assert.deepEqual(result[0].variants.map(variant=>variant.priceCents),[null,0]);
});

test('Excel agrupa variantes por SKU y conserva precio, costo, stock y atributos exactos',()=>{
  const products=rowsToProducts([IMPORT_HEADERS,row(),row('M'),['Taza','TAZA','Hogar','un.','','',1500.25,'2,5','']]);
  assert.equal(products.length,2);assert.equal(products[0].variants.length,2);assert.deepEqual(products[0].variants[0].attributes,[{name:'Talle',value:'S'},{name:'Color',value:'Negro'}]);
  assert.equal(products[1].variants[0].priceCents,150025);assert.equal(products[1].variants[0].stockMilli,2500);assert.equal(products[1].variants[0].costCents,null);
  let saved=emptyState();for(const command of importCommands(saved,products))saved=applyCommand(saved,command);
  assert.equal(saved.products.length,2);assert.equal(saved.products[0].variants[0].stockMilli,10000);
});
test('La importación informa filas inválidas y no devuelve un lote parcial',()=>{
  const invalid=row('M');invalid[6]='-1';
  assert.throws(()=>rowsToProducts([IMPORT_HEADERS,row(),invalid]),error=>error.issues?.some(x=>x.startsWith('Fila 3:')));
  assert.throws(()=>rowsToProducts([IMPORT_HEADERS,row(),row()]),error=>error.issues?.some(x=>x.includes('repetida')));
  const changed=row('M');changed[0]='Otro nombre';assert.equal(rowsToProducts([IMPORT_HEADERS,row(),changed]).length,2);
});
test('Las altas importadas conservan identidades independientes sin sobrescribir un SKU existente',()=>{
  const products=rowsToProducts([IMPORT_HEADERS,row()]);const existing={id:'product_existing',sku:'rem-01',name:'Remera anterior'};
  assert.equal(rowsToProducts([IMPORT_HEADERS,row()],[existing]).length,1);
  const current=emptyState();current.products=[existing];const commands=importCommands(current,products);let next=current;for(const command of commands)next=applyCommand(next,command);assert.equal(next.products.length,2);assert.notEqual(next.products[0].id,next.products[1].id);assert.equal(current.products[0].name,'Remera anterior');
});
test('Talles por colores generan todas las combinaciones; no duplican ni reemplazan existentes',()=>{
  const generated=generateVariants({sizes:'S, M, L, S',colors:'Negro; Blanco',price:'15000,50',stock:4,cost:''});
  assert.equal(generated.length,6);assert.equal(generated[0].priceCents,1500050);assert.equal(generated[0].costCents,null);
  const original=structuredClone(generated[0]);const added=generateVariants({sizes:'S,M',colors:'Negro',price:20000,stock:1,existing:[original]});
  assert.equal(added.length,1);assert.equal(added[0].name,'M · Negro');assert.equal(original.priceCents,1500050);
  assert.throws(()=>generateVariants({sizes:Array.from({length:11},(_,i)=>'T'+i).join(','),colors:Array.from({length:10},(_,i)=>'C'+i).join(','),price:1,stock:1}),/100/);
  assert.throws(()=>generateVariants({sizes:'',colors:'',price:1,stock:1}),/Talle o Color/);
});
test('La plantilla Excel se vuelve a leer con el mismo contenido y rechaza fórmulas',async()=>{
  const buffer=await templateWorkbook();const file={name:'productos.xlsx',size:buffer.byteLength,arrayBuffer:async()=>buffer};
  const products=await readProductFile(file);assert.equal(products.length,1);assert.equal(products[0].variants.length,3);
  const XLSX=await import('../web/vendor/xlsx.mjs');const book=XLSX.read(buffer);book.Sheets.Productos.G2={t:'n',v:15000,f:'10000+5000'};
  const bad=XLSX.write(book,{type:'array',bookType:'xlsx'});await assert.rejects(readProductFile({...file,arrayBuffer:async()=>bad}),/fórmula/);
  await assert.rejects(readProductFile({...file,name:'otro.pdf'}),/xlsx o CSV/);
});
test('CSV acepta encabezados con tildes y números argentinos entre comillas',async()=>{
  const bytes=new TextEncoder().encode('Producto;SKU;Categoría;Talle;Color;Precio;Stock;Costo\nRemera;REM;Ropa;S;Negro;"1500,50";"2,5";\n');
  const products=await readProductFile({name:'productos.csv',size:bytes.byteLength,arrayBuffer:async()=>bytes});
  assert.equal(products[0].variants[0].priceCents,150050);assert.equal(products[0].variants[0].stockMilli,2500);
});
test('La sincronización limita los lotes sin perder comandos',()=>{
  const commands=Array.from({length:120},(_,i)=>({id:'op-'+i,data:'x'.repeat(1000)}));
  const sent=[];while(sent.length<commands.length){const batch=commandBatch(commands.slice(sent.length),5000);assert.ok(batch.length>0&&batch.length<=50);assert.ok(new TextEncoder().encode(JSON.stringify({commands:batch})).length<=5000);sent.push(...batch);}
  assert.deepEqual(sent,commands);
});
test('Google conserva el retorno seguro y no muestra códigos técnicos en el contenido visible',()=>{
  const ticket='un-comprobante-secreto-de-prueba';const html=googleReturnHtml('flow-id',ticket);
  assert.ok(html.includes('henrytechgestion://oauth?flow=flow-id&ticket='+ticket));
  const visible=html.replace(/<[^>]*>/g,'');assert.ok(!visible.includes(ticket));assert.doesNotMatch(html,/<code>|copiá este código|Código de confirmación/);assert.match(html,/Volver a Henrytech/);
});
