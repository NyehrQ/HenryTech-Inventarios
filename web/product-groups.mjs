// Group the presentation without changing product IDs, SKUs, stock or history.
const key=value=>String(value??'').trim().normalize('NFKC').toLocaleLowerCase('es-AR').replace(/\s+/g,' ');
export function productGroups(products){
  const groups=new Map();
  for(const product of products){
    const signature=JSON.stringify([key(product.name),key(product.category),key(product.unit)]);
    let group=groups.get(signature);
    if(!group){group={name:product.name,category:product.category,unit:product.unit,products:[],variants:[]};groups.set(signature,group);}
    group.products.push(product);
    group.variants.push(...product.variants.map(variant=>({product,variant})));
  }
  return [...groups.values()];
}
