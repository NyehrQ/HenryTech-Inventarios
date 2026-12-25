import {validGTIN} from '../shared/gtin.mjs';
const catalogs=[
  ['openfoodfacts','Open Food Facts','Alimentos y bebidas'],
  ['openbeautyfacts','Open Beauty Facts','Cuidado personal'],
  ['openproductsfacts','Open Products Facts','Otros']
];

const clean=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
export async function packagedProduct(code,fetcher=fetch){
  if(!validGTIN(code))return {product:null};
  let unavailable=false;
  for(const [host,source,category] of catalogs){
    try{
      const url='https://world.'+host+'.org/api/v2/product/'+code+'.json?fields=code,product_name_es,product_name,brands,quantity';
      const response=await fetcher(url,{
        headers:{'User-Agent':'HenryTech/3.0 (https://github.com/NyehrQ/HenryTech-Inventarios)'},
        signal:AbortSignal.timeout(4500),redirect:'error'
      });
      if(!response.ok&&response.status!==404)throw Error();
      const data=await response.json();
      if(data.status===0)continue;
      const p=data.product;
      if(!response.ok||data.status!==1||p?.code!==code)throw Error();
      let name=clean(p.product_name_es)||clean(p.product_name);
      if(!name)continue;
      const brand=clean(p.brands).split(',')[0], quantity=clean(p.quantity);
      const normalize=s=>s.toLowerCase().replace(/[\s-]/g,'');
      for(const part of [brand,quantity]){
        if(part&&!normalize(name).includes(normalize(part)))name+=' '+part;
      }
      return {product:{name:name.slice(0,120),category,source}};
    }catch{unavailable=true}
  }
  return {product:null,unavailable};
}
