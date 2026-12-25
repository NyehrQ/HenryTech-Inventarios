import {productGroups} from './product-groups.mjs';
const costFields=v=>({costCents:v.costCents??null,extraCostCents:v.extraCostCents??0,recipe:structuredClone(v.recipe??[]),costing:structuredClone(v.costing??null)});
// IDs used in the cost selector are presentation-only. Commands retain each SKU's IDs.
export function groupedCostProduct(products,productId,variantId){
  const group=productGroups(products).find(g=>g.products.some(p=>p.id===productId));
  const choices=group.variants.map(({product,variant})=>({...structuredClone(variant),id:product.id+'::'+variant.id,name:variant.name+(group.products.length>1&&product.sku?' · '+product.sku:'')}));
  return {product:{...structuredClone(group.products[0]),name:group.name,variants:choices},variantId:productId+'::'+variantId,
    changes(saved){
      const selected=new Map(saved.variants.map(v=>[v.id,costFields(v)]));
      return group.products.flatMap(product=>{
        let changed=false;
        const variants=product.variants.map(variant=>{
          const cost=selected.get(product.id+'::'+variant.id);
          if(JSON.stringify(cost)!==JSON.stringify(costFields(variant)))changed=true;
          return {...structuredClone(variant),...cost};
        });
        return changed?[{...structuredClone(product),expectedVersion:product.version,variants}]:[];
      });
    }};
}
