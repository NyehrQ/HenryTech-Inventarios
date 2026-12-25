export function productReferences(command){
  const d=command.data,ids=new Set();if(command.type.startsWith('product.')&&!(command.type==='product.save'&&d.create))ids.add(d.id);if(d.productId)ids.add(d.productId);if(d.linkedProductId)ids.add(d.linkedProductId);for(const line of d.lines??[])if(line.productId)ids.add(line.productId);return [...ids];
}
export function addProductDependencies(command,pending){
  const dependencies={};for(const id of productReferences(command)){const create=pending.find(c=>c.type==='product.save'&&c.data.create===true&&c.data.id===id);if(create)dependencies[id]=create.id;}return Object.keys(dependencies).length?{...command,productDependencies:dependencies}:command;
}
export function remapProductReferences(command,mappings){
  const result=structuredClone(command),map=new Map();for(const [productId,operationId]of Object.entries(result.productDependencies??{})){const mapping=mappings.find(m=>m.commandId===operationId&&m.from===productId);if(mapping)map.set(productId,mapping.to);}
  const d=result.data;if(result.type.startsWith('product.')&&!(result.type==='product.save'&&d.create)&&map.has(d.id))d.id=map.get(d.id);for(const key of ['productId','linkedProductId'])if(map.has(d[key]))d[key]=map.get(d[key]);for(const line of d.lines??[])if(map.has(line.productId))line.productId=map.get(line.productId);
  return result;
}
