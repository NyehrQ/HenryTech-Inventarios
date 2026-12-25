import test from 'node:test';
import assert from 'node:assert/strict';
import {matches,variantCode,newCode,printable} from '../web/codes.mjs';
import {Encoder,MultiFormatReader,RGBLuminanceSource,BinaryBitmap,HybridBinarizer} from '../web/vendor/barcodes.mjs';

const p={id:'shirt',sku:'00045',variants:[{id:'red'},{id:'blue'}]};
test('Un SKU conserva ceros iniciales y exige elegir si hay más de una variante',()=>{
  assert.equal(matches([p],'45').length,0);
  assert.equal(matches([p,{...p,deleted:true},{...p,archived:true}],'00045').length,2);
  assert.equal(matches([p,{...p,id:'other'}],'00045').length,4);
  const code=variantCode(p,p.variants[1]);
  assert.deepEqual(matches([{...p,sku:'cambio'}],code).map(x=>x.v.id),['blue']);
  assert.equal(matches([p],'').length,0);
});
function decode(rows){
  const width=rows[0].length*4,height=rows.length*4;
  const pixels=new Uint8ClampedArray(width*height);
  for(let i=0;i<pixels.length;i++)pixels[i]=rows[Math.floor(i/width/4)][Math.floor(i%width/4)]==='1'?0:255;
  return new MultiFormatReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,width,height)))).getText();
}
test('Las etiquetas Code 128 se leen con el mismo lector de la cámara',()=>{
  for(const code of [newCode([p]),variantCode(p,p.variants[0]),'00045','Camisa-A/42']){
    assert.ok(printable(code));
    const bits=new Encoder(code,{}).encode().data;
    assert.equal(decode(Array(48).fill('0'.repeat(16)+bits+'0'.repeat(16))),code);
  }
  assert.equal(printable('Ñ'),false);
});
test('El QR se interpreta como texto de SKU',()=>{
  assert.equal(decode([
    '00000000000000000000000000000',
    '00000000000000000000000000000',
    '00000000000000000000000000000',
    '00000000000000000000000000000',
    '00001111111000111011111110000',
    '00001000001011101010000010000',
    '00001011101000111010111010000',
    '00001011101011001010111010000',
    '00001011101001001010111010000',
    '00001000001010010010000010000',
    '00001111111010101011111110000',
    '00000000000001000000000000000',
    '00001111101110010101010100000',
    '00000101000011111110001110000',
    '00001011001001001011001000000',
    '00000101100001111110001000000',
    '00001011011011001001010000000',
    '00000000000010101001001110000',
    '00001111111010110100101000000',
    '00001000001000100001101100000',
    '00001011101011110100110100000',
    '00001011101010011111011000000',
    '00001011101010101011001000000',
    '00001000001011111110001000000',
    '00001111111010001000010100000',
    '00000000000000000000000000000',
    '00000000000000000000000000000',
    '00000000000000000000000000000',
    '00000000000000000000000000000',
  ]),'00045');
});
