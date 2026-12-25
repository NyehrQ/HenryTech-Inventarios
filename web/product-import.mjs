import {readCatalogWorkbook} from '../shared/catalog.mjs';
import {availableProductId,unitCodeFor,unitLabelFor} from '../shared/units.mjs';
import {shopProfile} from '../shared/shop-profiles.mjs';
import {check,decimal,string,applyCommand,emptyState} from '../shared/domain.mjs';

export const IMPORT_HEADERS=['Producto','SKU','Categoría','Unidad','Talle','Color','Precio','Stock','Costo'];
const key=value=>String(value??'').trim().normalize('NFC').toLocaleLowerCase('es-AR');
const headerKey=value=>key(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const text=value=>String(value??'').trim();
const aliases={producto:'name',nombre:'name',nombreproducto:'name',sku:'sku',codigo:'sku',categoria:'category',unidad:'unit',talle:'size',talla:'size',presentacion:'size',tamano:'size',color:'color',sabor:'color',tipo:'color',precio:'price',precioventa:'price',preciodeventa:'price',stock:'stock',stockinicial:'stock',cantidad:'stock',costo:'cost',costounitario:'cost',variante:'variant'};
const uuid=()=>crypto.randomUUID();
function issue(message){const e=new Error(message);return e;}
export function validateNewProducts(products,existing=[]){check(Array.isArray(products),'Productos inválidos.');}
export function rowsToProducts(rows,existing=[],newId=uuid){
  check(rows.length>1,'El archivo no tiene filas de productos.');
  check(rows.length<=5001,'Importá como máximo 5.000 filas por archivo.');
  const attributeLabels={talle:'Talle',talla:'Talle',presentacion:'Presentación',tamano:'Tamaño',color:'Color',sabor:'Sabor',tipo:'Tipo'};
  const normalized=rows[0].map(h=>headerKey(h).replace(/[^a-z0-9]/g,''));
  const headers=normalized.map(name=>Object.hasOwn(aliases,name)?aliases[name]:null);
  const attributeColumns=normalized.map((name,index)=>Object.hasOwn(attributeLabels,name)?index:-1).filter(index=>index>=0);
  check(attributeColumns.length<=2,'Usá hasta dos columnas de atributos por archivo.');
  check(new Set(attributeColumns.map(index=>attributeLabels[normalized[index]])).size===attributeColumns.length,'Hay atributos repetidos en el encabezado.');
  attributeColumns.forEach((index,position)=>headers[index]=position===0?'size':'color');
  check(headers.includes('name'),'Se necesita la columna Producto. Usá la plantilla de ejemplo.');
  check(new Set(headers.filter(Boolean)).size===headers.filter(Boolean).length,'Hay columnas repetidas en el encabezado.');
  const label=column=>attributeLabels[headerKey(rows[0][headers.indexOf(column)])]??(column==='size'?'Talle':'Color');
  const groups=new Map(),issues=[];
  for(let i=1;i<rows.length;i++){
    const row=rows[i];if(!row.some(v=>text(v)))continue;
    try{
      const d=Object.fromEntries(headers.map((h,j)=>[h,row[j]??'']).filter(([h])=>h));
      const name=string(text(d.name),120),sku=string(text(d.sku),80,true),category=string(text(d.category)||'Otros',80),rawUnit=string(text(d.unit)||'un.',20),unitCode=/^\d{1,20}$/.test(rawUnit)?rawUnit:unitCodeFor(rawUnit),unit=/^\d+$/.test(rawUnit)?unitLabelFor(unitCode):rawUnit;
      const groupKey=JSON.stringify([key(sku),key(name),key(category),key(unit)]);
      let p=groups.get(groupKey);
      if(!p){p={id:newId(),name,sku,category,unit,unitCode,expectedVersion:0,create:true,archived:false,variants:[]};groups.set(groupKey,p);}
      check(p.name===name&&p.category===category&&p.unit===unit,'Las filas del mismo producto deben tener el mismo nombre, categoría y unidad.');
      const size=string(text(d.size),100,true),color=string(text(d.color),100,true);
      const attributes=[...(size?[{name:label('size'),value:size}]:[]),...(color?[{name:label('color'),value:color}]:[])];
      const variantName=string(text(d.variant)||[size,color].filter(Boolean).join(' · ')||'Única',150);
      const signature=key(size)+'|'+key(color)+'|'+key(text(d.variant));
      check(!p.variants.some(v=>v._signature===signature),'La misma variante está repetida.');
      check(p.variants.length<100,'Un producto puede tener hasta 100 variantes.');
      p.variants.push({id:newId(),name:variantName,attributes,priceCents:text(d.price)?decimal(d.price):null,stockMilli:decimal(text(d.stock)||'0',3),costCents:text(d.cost)?decimal(d.cost):null,extraCostCents:0,recipe:[],_signature:signature});
    }catch(e){issues.push('Fila '+(i+1)+': '+e.message);}
  }
  const products=[...groups.values()].map(p=>({...p,variants:p.variants.map(({_signature,...v})=>v)}));
  if(issues.length){const error=issue('Revisá el archivo antes de importar.');error.issues=issues;throw error;}
  check(products.length,'El archivo no tiene productos para importar.');
  check(products.length<=500,'Importá como máximo 500 productos por archivo.');
  validateNewProducts(products,existing.filter(p=>!p.deleted));
  let validation=emptyState();for(const p of products)validation=applyCommand(validation,{id:newId(),type:'product.save',data:p});
  return products;
}
export function importCommands(current,input,newId=uuid){
  const plan=Array.isArray(input)?{products:input,supplies:[],costSheets:[]}:input;validateNewProducts(plan.products,current.products);let next=current;const commands=[],productIds=new Map();
  const push=(type,data)=>{const command={id:newId(),type,data,createdAt:Date.now()};next=applyCommand(next,command);commands.push(command);};
  for(const supply of plan.supplies??[])push('supply.save',structuredClone(supply));
  for(const product of plan.products){const data=structuredClone(product);data.id=availableProductId(next.products,data.id);data.create=true;productIds.set(product.id,data.id);push('product.save',data);}
  for(const sheet of plan.costSheets??[])push('costSheet.save',{...structuredClone(sheet),linkedProductId:productIds.get(sheet.linkedProductId)??sheet.linkedProductId});return commands;
}

function values(input){return [...new Map(String(input??'').split(/[,;\n]/).map(text).filter(Boolean).map(v=>[key(v),v])).values()];}
function variantKey(v,names=['Talle','Color']){const attrs=v.attributes??[];return names.map(name=>key(attrs.find(a=>a.name===name)?.value)).join('|');}
export function generateVariants({sizes,colors,price,stock,cost='',existing=[],attributeNames=['Talle','Color']},newId=uuid){
  check(Array.isArray(attributeNames)&&attributeNames.length===2,'Tipos de variante inválidos.');const names=attributeNames.map(name=>string(name,50));
  const ss=values(sizes),cs=values(colors);check(ss.length||cs.length,'Completá al menos '+names.join(' o ')+'.');
  const priceCents=text(price)?decimal(price):null,stockMilli=decimal(text(stock)||'0',3),costCents=text(cost)?decimal(cost):null;
  check((ss.length||1)*(cs.length||1)<=100,'La combinación supera las 100 variantes.');
  const seen=new Set(existing.map(v=>variantKey(v,names)));const result=[];
  for(const size of ss.length?ss:[''])for(const color of cs.length?cs:['']){
    const attrs=[...(size?[{name:names[0],value:string(size,100)}]:[]),...(color?[{name:names[1],value:string(color,100)}]:[])];
    const v={id:newId(),name:string([size,color].filter(Boolean).join(' · '),150),attributes:attrs,priceCents,stockMilli,costCents,extraCostCents:0,recipe:[]};
    if(!seen.has(variantKey(v,names))){result.push(v);seen.add(variantKey(v,names));}
  }
  check(existing.length+result.length<=100,'El producto puede tener hasta 100 variantes en total.');
  check(result.length,'Todas esas combinaciones ya están agregadas.');return result;
}
export function commandBatch(commands,maxBytes=1024*1024){
  const result=[];let bytes=20;
  for(const command of commands.slice(0,50)){const size=new TextEncoder().encode(JSON.stringify(command)).length+1;check(size<maxBytes,'Un producto supera el tamaño permitido para sincronizar.');if(bytes+size>maxBytes)break;result.push(command);bytes+=size;}
  return result;
}
export async function readProductFile(file,existing=[]){
  check(/\.(xlsx|csv)$/i.test(file.name),'Elegí un archivo Excel .xlsx o CSV.');
  check(file.size<=5*1024*1024,'El archivo debe pesar menos de 5 MB.');
  const XLSX=await import('./vendor/xlsx.mjs');
  const buffer=await file.arrayBuffer(),csv=/\.csv$/i.test(file.name);
  let contents=buffer;
  if(csv){try{contents=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{throw issue('Guardá el CSV con codificación UTF-8 o usá Excel .xlsx.');}}
  const book=XLSX.read(contents,{type:csv?'string':'array',raw:csv,sheetRows:5002,cellFormula:true,cellHTML:false,cellStyles:false});
  check(book.SheetNames.length,'El archivo no contiene hojas.');if(['Productos','Variantes','Insumos'].every(name=>book.Sheets[name]))return readCatalogWorkbook(book,XLSX);
  const sheet=book.Sheets[book.SheetNames[0]];
  const range=sheet['!fullref']??sheet['!ref'];check(range,'La primera hoja está vacía.');
  check(XLSX.utils.decode_range(range).e.r<5001,'La primera hoja supera las 5.000 filas de productos.');
  check(XLSX.utils.decode_range(range).e.c<100,'La hoja tiene demasiadas columnas.');
  for(const [address,cell] of Object.entries(sheet)){if(address.startsWith('!'))continue;check(!cell.f,'La celda '+address+' contiene una fórmula. Pegá los valores antes de importar.');}
  const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:true});
  return rowsToProducts(rows,existing);
}
export async function templateWorkbook(category='otros'){
  const p=shopProfile(category),headers=[...IMPORT_HEADERS];headers[4]=p.axes[0];headers[5]=p.axes[1];const a=p.axisValues[0],b=p.axisValues[1],cost=p.example.totalCents/(p.example.yieldMilli/1000)/100,price=Math.round(cost*180)/100;
  const XLSX=await import('./vendor/xlsx.mjs');const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([headers,...[[a[0],b[0]],[a[1],b[0]],[a[0],b[1]]].map(([first,second],i)=>[p.example.product,p.sku,p.categories[0],p.stockUnits[0],first,second,price,10-i*2,cost])]);
  sheet['!cols']=[{wch:26},{wch:20},{wch:20},{wch:12},{wch:12},{wch:16},{wch:16},{wch:12},{wch:16}];
  XLSX.utils.book_append_sheet(book,sheet,'Productos');return XLSX.write(book,{bookType:'xlsx',type:'array'});
}
