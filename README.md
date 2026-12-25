# Henrytech Gestión

Aplicación de inventario para Android y web con una central en Node.js y SQLite. El código corresponde al cliente **3.0.0 beta 17** y a la API con la que funciona.

- `web/` contiene el cliente web y la interfaz incluida en Android.
- `android/` contiene el código nativo y los recursos de Android.
- `server/` y `shared/` contienen la API, la persistencia y las reglas de negocio.
- `admin/` contiene el panel de la central y `tests/` las pruebas.

## Ejecutar en local

Necesitás Node.js 24 o superior. Desde la raíz ejecutá `npm start`. La interfaz está en http://127.0.0.1:8787. La central escribe el enlace de su panel privado en `.runtime/central-url.txt`. Ese enlace contiene la clave de acceso al panel.

La configuración se lee del entorno. En Windows también podés copiar `.env.example` a `.env` y ejecutar `node scripts/run-central.mjs`. El inicio local permite trabajar sin credenciales externas. Google y el correo transaccional se habilitan con sus respectivas variables.

## Pruebas

Ejecutá `npm test`. Para habilitar las pruebas de interfaz, instalá LinkeDOM con `npm install --no-save --package-lock=false linkedom` y definí `HENRYTECH_UI_TEST_MODULE` con la URL `file:` absoluta de `node_modules/linkedom/esm/index.js`. Las verificaciones de empaquetado se ejecutan con `python -m unittest discover -s tests -p test_apk_packaging.py`.

## Compilar Android en Windows

Configurá Java 17, Python 3 y Android SDK Platform 36 con Build Tools 36.0.0. Usá `JAVA_HOME`, `PYTHON`, `ANDROID_SDK_ROOT` y `ANDROID_BUILD_TOOLS` para indicar esas herramientas. Definí `ANDROID_APK_ONLY=1` para generar solo APK y ejecutá `npm run build:android`. Los archivos generados quedan en `release/`. Para actualizar una instalación existente, indicá su directorio de firma con `ANDROID_SIGNING_DIR`.

El código de SheetJS que se usa para importar y exportar planillas está acompañado por su licencia en `web/vendor/SHEETJS-LICENSE.txt`.

## Códigos de producto

En Inventario, abrí un producto y elegí Editar. Escribí un SKU propio, usá Generar para crear uno interno o Escanear para asociar un código existente. Guardá los cambios. Abrí la variante y elegí Etiqueta para descargar un PNG o imprimir desde la web. Para imprimir el SKU en Code 128 usá de 1 a 40 caracteres ASCII visibles, sin espacios en los extremos. Si hay varias variantes o el SKU no es imprimible, la etiqueta usa un identificador interno derivado de los IDs de producto y variante. Al recrear un producto con IDs nuevos, volvé a imprimir las etiquetas internas. Estos códigos no son GTIN registrados.

En Inventario, Escanear abre la ficha para consultar o ajustar stock. El lector emite un pitido al reconocer un código del catálogo activo. En inventario y ventas ignora los desconocidos y sigue buscando en silencio. Para asociar un código nuevo, abrí el editor del producto, escanealo y confirmá la asociación. En una venta, cada lectura agrega una unidad al carrito. Si hay varias coincidencias se debe elegir una. Los QR deben contener el código exacto en texto, sin enlaces ni prefijos adicionales.

La cámara requiere permiso y, en la web, HTTPS o localhost. También se admite escribir el código. El lector procesa las imágenes localmente, sin enviar fotos. La disponibilidad de las operaciones sin conexión sigue las reglas de acceso de la tienda.

Para reconstruir el módulo local de ZXing y JsBarcode, ejecutá `sh scripts/barcodes/build.sh` desde la raíz. Las licencias se encuentran en `web/vendor`.

### Añadir por escaneo

En Inventario elegí Añadir por escaneo. Si el producto ya existe, abrí su ficha para ajustar stock. Si falta, la central autenticada consulta por GTIN válido en [Open Food Facts](https://world.openfoodfacts.org/), [Open Beauty Facts](https://world.openbeautyfacts.org/) y [Open Products Facts](https://world.openproductsfacts.org/) hasta encontrar un nombre. Datos comunitarios bajo [ODbL](https://opendatacommons.org/licenses/odbl/). La cobertura varía. Solo se envía el código comercial a estos servicios, sin imágenes, precios ni datos de la tienda. Las ventas siguen usando exclusivamente el inventario.

Confirmá nombre, categoría sugerida, unidad, precio y stock antes de guardar. Si falta el producto o la consulta falla, podés cargarlo manualmente con el código leído. Actualizá la central y el cliente juntos. En redes con proxy configurado por variables de entorno, usá Node 24 actualizado con NODE_USE_ENV_PROXY=1.
