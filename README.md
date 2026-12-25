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
