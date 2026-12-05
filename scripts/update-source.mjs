// Verify user-provided original checklist or a complete previously published mod.
// No original or merged checklist is fetched from the website.
import {readChecklist,sha256} from './checklist.mjs';
import {readDirectory,extract} from './archive.mjs';

const TARGET='dlc_aircraft_a350_1000/aircraft/a350_1000/checklist.tmc';
const MAX_PREVIOUS_TME=64*1024*1024;

async function verifyPreviousTme(file,previous,checklist) {
  const metadata=previous.upgradeSource;
  if(!metadata||!Array.isArray(metadata.entries))throw Error('No verified upgrade source is available for this previous release.');
  if(file.size>MAX_PREVIOUS_TME)throw Error('The previous release TME exceeds the supported update size.');
  const dir=await readDirectory(file);
  const expected=new Map(metadata.entries.map(x=>[x.path,x]));
  if(dir.entries.size!==expected.size+1||!dir.entries.has(TARGET))throw Error('The earlier TME has unexpected archive entries. Use an unmodified official A350 Dynamics TME.');
  if(checklist.bytes.length!==metadata.checklistBytes||checklist.sha!==metadata.checklistSha256)throw Error('The previous TME checklist does not match the published release.');
  for(const [path,entry] of dir.entries){
    if(path===TARGET)continue;
    const trusted=expected.get(path);
    if(!trusted||trusted.bytes!==entry.uncompressed)throw Error('The selected TME is not a matching published A350 Dynamics release.');
    if(path.endsWith('/')){
      if(entry.uncompressed!==0||entry.compressed>64||![0,8].includes(entry.method))throw Error('Invalid directory entry in the earlier TME.');
    }else{
      const bytes=await extract(file,dir,path,trusted.bytes);
      if(await sha256(bytes)!==trusted.sha256)throw Error('A previous-version system file was modified: '+path.split('/').pop());
    }
  }
  return true;
}
export async function inspectInput(file,manifest,catalog) {
  const c=await readChecklist(file);
  if(c.bytes.length===manifest.originalBytes&&c.sha===manifest.originalSha256){
    return {type:'original',bytes:c.bytes,sha:c.sha,version:null,name:file.name||'Original A350 checklist'};
  }
  // Earlier combined checklist by itself is not accepted: validate the full
  // published TME to prevent misidentifying unrelated or modified checklists.
  if(!/\.(?:tme|zip)$/i.test(file.name||''))throw Error('Use an original stock checklist, original A350 DLC, or a complete earlier A350 Dynamics .tme file.');
  const previous=catalog.releases.filter(r=>r.approved===true&&r.upgradeSource&&r.upgradeSource.checklistSha256===c.sha&&r.upgradeSource.checklistBytes===c.bytes.length);
  if(!previous.length)throw Error('The checklist does not match the supported original DLC or a verified previous A350 Dynamics release.');
  let found=null;
  for(const release of previous){
    try{
      await verifyPreviousTme(file,release,c);
      found=release;
      break;
    }catch(e){
      // When the checklist hash is shared across multiple approved releases,
      // try each exact core fingerprint before rejecting the input.
    }
  }
  if(!found)throw Error('The earlier A350 Dynamics TME failed system-file verification. Select an unmodified public release TME.');
  if(found.version===catalog.latest)throw Error('This TME is already the latest public release ('+catalog.latest+'). No update is required.');
  return {type:'previous',version:found.version,bytes:c.bytes,sha:c.sha,name:file.name||'Previous A350 Dynamics TME'};
}
