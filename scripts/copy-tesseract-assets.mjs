import {copyFile,mkdir,rm,stat,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const destination=path.join(projectRoot,'public','ocr');

function packageRoot(name){
  const manifestPath=require.resolve(name+'/package.json');
  return path.dirname(manifestPath);
}

async function copyRequired(source,name){
  const info=await stat(source).catch(()=>null);
  if(!info?.isFile()||info.size<1024){
    throw new Error('Required OCR asset is missing or unexpectedly small: '+source);
  }
  const target=path.join(destination,name);
  await copyFile(source,target);
  process.stdout.write('OCR asset ready: '+name+' ('+info.size+' bytes)\n');
}

async function main(){
  const tesseractRoot=packageRoot('tesseract.js');
  const coreRoot=packageRoot('tesseract.js-core');
  const assets=[
    [path.join(tesseractRoot,'dist','worker.min.js'),'worker.min.js'],
    ...[
      'tesseract-core.wasm.js',
      'tesseract-core.wasm',
      'tesseract-core-simd.wasm.js',
      'tesseract-core-simd.wasm',
      'tesseract-core-lstm.wasm.js',
      'tesseract-core-lstm.wasm',
      'tesseract-core-simd-lstm.wasm.js',
      'tesseract-core-simd-lstm.wasm',
    ].map(name=>[path.join(coreRoot,name),name]),
    ...['eng','fas'].map(lang=>[
      path.join(packageRoot('@tesseract.js-data/'+lang),'4.0.0_best_int',lang+'.traineddata.gz'),
      lang+'.traineddata.gz',
    ]),
  ];

  await rm(destination,{recursive:true,force:true});
  await mkdir(destination,{recursive:true});
  for(const [source,name] of assets) await copyRequired(source,name);
  process.stdout.write('Self-hosted Persian and English OCR assets are ready in public/ocr.\n');

  // Keep the PDF.js worker at a stable same-origin path. The file is copied
  // from the installed pdfjs-dist package, so API and worker versions match.
  const pdfWorkerSource=require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  const pdfWorkerInfo=await stat(pdfWorkerSource).catch(()=>null);
  if(!pdfWorkerInfo?.isFile()||pdfWorkerInfo.size<1024){
    throw new Error('Required PDF.js module worker is missing or unexpectedly small: '+pdfWorkerSource);
  }
  const pdfWorkerDestination=path.join(projectRoot,'public','pdfjs');
  await rm(pdfWorkerDestination,{recursive:true,force:true});
  await mkdir(pdfWorkerDestination,{recursive:true});
  await copyFile(pdfWorkerSource,path.join(pdfWorkerDestination,'pdf.worker.min.mjs'));
  const compatibilityWorker = [
    "import '../compat/promise-with-resolvers.js';",
    "import './pdf.worker.min.mjs';",
    '',
  ].join('\n');
  await writeFile(path.join(pdfWorkerDestination,'pdf.worker.compat.mjs'),compatibilityWorker,'utf8');
  process.stdout.write('PDF.js legacy worker and WebKit compatibility entrypoint ready in public/pdfjs ('+pdfWorkerInfo.size+' bytes)\n');
}

main().catch(error=>{
  console.error('[Customs OS] Failed to prepare local OCR assets:',error);
  process.exitCode=1;
});
