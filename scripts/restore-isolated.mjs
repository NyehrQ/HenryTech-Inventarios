import {restoreIsolated} from '../server/restore.mjs';
const [backup,currentLedger,destination]=process.argv.slice(2);
if(!backup||!currentLedger||!destination)throw new Error('Uso: node scripts/restore-isolated.mjs respaldo.sqlite registro-actual-de-bajas.jsonl carpeta-nueva');
console.log(JSON.stringify(restoreIsolated({backup,currentLedger,destination})));
