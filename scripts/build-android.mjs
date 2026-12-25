import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sdk=process.env.ANDROID_SDK_ROOT??path.join(process.env.LOCALAPPDATA,'Android','Sdk');
const javaHome=process.env.JAVA_HOME??'C:/Program Files/Android/Android Studio/jbr';
const java=path.join(javaHome,'bin','java.exe'),javac=path.join(javaHome,'bin','javac.exe');
const python=process.env.PYTHON??'C:/Python312/python.exe';
const buildTools=process.env.ANDROID_BUILD_TOOLS??'35.0.0';
const bt=path.join(sdk,'build-tools',buildTools);
const platform=fs.existsSync(path.join(sdk,'platforms','android-36','android.jar'))?'android-36':'android-35';
const jar=path.join(sdk,'platforms',platform,'android.jar');
const build=path.join(root,'build'),out=path.join(root,'release'),secrets=process.env.ANDROID_SIGNING_DIR??path.join(root,'secrets');
for(const d of [build,out,secrets,path.join(build,'classes'),path.join(build,'dex')])fs.mkdirSync(d,{recursive:true});
function run(exe,args,env={}){const r=spawnSync(exe,args,{cwd:root,env:{...process.env,...env},encoding:'utf8',maxBuffer:10*1024*1024,windowsHide:true});if(r.stdout?.trim())console.log(r.stdout.trim());if(r.stderr?.trim())console.log(r.stderr.trim());if(r.error)throw r.error;if(r.status!==0)throw new Error(path.basename(exe)+' terminó con código '+r.status);}
const signPath=path.join(secrets,'signing.json');
if(!fs.existsSync(signPath)){const password=randomBytes(32).toString('hex');fs.writeFileSync(signPath,JSON.stringify({alias:'henrytech-upload',password,keystore:'upload.jks'},null,2),{mode:0o600});run(path.join(javaHome,'bin','keytool.exe'),['-genkeypair','-keystore',path.join(secrets,'upload.jks'),'-alias','henrytech-upload','-storepass:env','SIGN_PASS','-keypass:env','SIGN_PASS','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Henrytech Gestion, OU=Apps, O=Henrytech, C=AR'],{SIGN_PASS:password});}
const sign=JSON.parse(fs.readFileSync(signPath,'utf8'));
run(path.join(bt,'aapt2.exe'),['compile','--dir',path.join(root,'android','res'),'-o',path.join(build,'resources.zip')]);
run(javac,['-encoding','UTF-8','-source','8','-target','8','-classpath',jar,'-d',path.join(build,'classes'),path.join(root,'android/java/com/henrytech/gestion/MainActivity.java')]);
const javaClasses=[];
function files(dir,callback){if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())files(f,callback);else callback(f);}}
files(path.join(build,'classes'),f=>{if(f.endsWith('.class'))javaClasses.push(f);});
run(java,['-cp',path.join(bt,'lib','d8.jar'),'com.android.tools.r8.D8','--release','--min-api','26','--lib',jar,'--output',path.join(build,'dex'),...javaClasses]);
const bundleScript=`import zipfile,sys,os
src,out,root,proto=sys.argv[1:]
with zipfile.ZipFile(src) as source, zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as target:
 for entry in source.infolist():
  name=entry.filename
  if proto=='true' and name=='AndroidManifest.xml': name='manifest/AndroidManifest.xml'
  # Android API 30+ rejects compressed resources.arsc with install error -124.
  compression=zipfile.ZIP_STORED if name=='resources.arsc' else entry.compress_type
  target.writestr(name,source.read(entry.filename),compress_type=compression)
 target.write(os.path.join(root,'build','dex','classes.dex'),'dex/classes.dex' if proto=='true' else 'classes.dex')
 for sub in ['web','shared']:
  for folder,dirs,files in os.walk(os.path.join(root,sub)):
   for file in files:
    p=os.path.join(folder,file)
    target.write(p,'assets/'+os.path.relpath(p,root).replace(os.sep,'/'))
`;
fs.writeFileSync(path.join(build,'package.py'),bundleScript);
const manifest=fs.readFileSync(path.join(root,'android','AndroidManifest.xml'),'utf8');
for(const debug of [false,true]){
  const suffix=debug?'-prueba':'-release';
  const mf=path.join(build,'AndroidManifest'+suffix+'.xml');
  fs.writeFileSync(mf,debug?manifest.replace('android:usesCleartextTraffic="false"','android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/local_testing_network" android:debuggable="true"'):manifest);
  const linked=path.join(build,'linked'+suffix+'.apk'),unsigned=path.join(build,'unsigned'+suffix+'.apk'),aligned=path.join(build,'aligned'+suffix+'.apk');
  run(path.join(bt,'aapt2.exe'),['link','-o',linked,'--manifest',mf,'-I',jar,path.join(build,'resources.zip')]);
  run(python,[path.join(build,'package.py'),linked,unsigned,root,'false']);
  run(path.join(bt,'zipalign.exe'),['-f','-p','4',unsigned,aligned]);
  const apk=path.join(out,'Henrytech_Gestion_3.0.0_beta17'+suffix+'.apk');
  run(java,['-jar',path.join(bt,'lib','apksigner.jar'),'sign','--ks',path.join(secrets,sign.keystore),'--ks-key-alias',sign.alias,'--ks-pass','env:SIGN_PASS','--key-pass','env:SIGN_PASS','--out',apk,aligned],{SIGN_PASS:sign.password});
  run(java,['-jar',path.join(bt,'lib','apksigner.jar'),'verify','--verbose',apk]);
  run(path.join(bt,'zipalign.exe'),['-c','4',apk]);
  run(python,[path.join(root,'scripts','verify-apk.py'),apk]);
}
if(process.env.ANDROID_APK_ONLY==='1') {
  fs.writeFileSync(path.join(out,'build-info.json'),JSON.stringify({version:'3.0.0-beta.17',package:'com.henrytech.gestion',targetSdk:36,minSdk:26,compilePlatform:platform,buildTools,nativeLibraries:false,defaultCentral:'https://app.henrytech.com.ar',createdAt:new Date().toISOString(),files:fs.readdirSync(out).filter(f=>f.includes('3.0.0_beta17')&&/\.apk$/.test(f)).map(f=>({name:f,bytes:fs.statSync(path.join(out,f)).size}))},null,2));
  console.log('APK compiladas y verificadas.');
  process.exit(0);
}
// Bundletool and its dependencies can be supplied without Gradle or network access.
const depRoot=process.env.BUNDLETOOL_DEPS??path.join(process.env.USERPROFILE,'.gradle','caches','modules-2','files-2.1');
const deps=[];files(depRoot,f=>{if(f.endsWith('.jar')&&!/-sources\.jar$|-javadoc\.jar$/.test(f))deps.push(f);});
// Bundletool requires the JRE flavor of Guava; Android Guava omits stream collectors.
deps.sort((a,b)=>(/guava-.*-jre\.jar$/.test(b)?1:0)-(/guava-.*-jre\.jar$/.test(a)?1:0));
if(!deps.some(f=>path.basename(f).startsWith('bundletool-')))throw new Error('Falta bundletool. Configurá BUNDLETOOL_DEPS con sus dependencias.');
const proto=path.join(build,'proto.apk'),base=path.join(build,'base.zip'),aab=path.join(out,'Henrytech_Gestion_3.0.0_beta17.aab');
run(path.join(bt,'aapt2.exe'),['link','--proto-format','-o',proto,'--manifest',path.join(root,'android','AndroidManifest.xml'),'-I',jar,path.join(build,'resources.zip')]);
run(python,[path.join(build,'package.py'),proto,base,root,'true']);
function bundle(args){const argFile=path.join(build,'bundle.args');fs.writeFileSync(argFile,['-cp','"'+deps.map(f=>f.replaceAll('\\','/')).join(path.delimiter)+'"','com.android.tools.build.bundletool.BundleToolMain',...args.map(a=>'"'+a.replaceAll('\\','/')+'"')].join('\n'));run(java,['@'+argFile]);}
bundle(['build-bundle','--modules='+base,'--output='+aab,'--overwrite']);
run(path.join(javaHome,'bin','jarsigner.exe'),['-keystore',path.join(secrets,sign.keystore),'-storepass:env','SIGN_PASS','-keypass:env','SIGN_PASS',aab,sign.alias],{SIGN_PASS:sign.password});
bundle(['validate','--bundle='+aab]);
fs.writeFileSync(path.join(out,'build-info.json'),JSON.stringify({version:'3.0.0-beta.17',package:'com.henrytech.gestion',targetSdk:36,minSdk:26,compilePlatform:platform,buildTools,nativeLibraries:false,createdAt:new Date().toISOString(),files:fs.readdirSync(out).filter(f=>f.includes('3.0.0_beta17')&&/\.(apk|aab)$/.test(f)).map(f=>({name:f,bytes:fs.statSync(path.join(out,f)).size}))},null,2));
console.log('Compilación Android completa. Plataforma de compilación: '+platform+'; target SDK 36.');
