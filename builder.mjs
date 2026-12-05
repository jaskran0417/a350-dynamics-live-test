// Latest-release-only browser builder: original DLC or verified earlier mod TME.
import {getReleaseCatalog,readManifest} from './releases.mjs?rev=20261205-picker-toast';
import {readPatch,reconstruct,sha256,prettyBytes} from './scripts/checklist.mjs';
import {inspectInput} from './scripts/update-source.mjs';
import {assembleMod} from './scripts/archive.mjs';

const $=id=>document.getElementById(id);
const s={manifest:null,catalog:null,source:null,selectedFile:null,busy:false,result:null,epoch:0};
let toastTimer=null;
function dismissToast(){
  if(toastTimer!==null){clearTimeout(toastTimer);toastTimer=null;}
  $('builder-toast').hidden=true;
}
function showToast(kind,title,message){
  dismissToast();
  const box=$('builder-toast');
  box.dataset.state=kind;
  $('builder-toast-icon').textContent=kind==='error'?'!':kind==='info'?'i':'✓';
  $('builder-toast-title').textContent=title;
  $('builder-toast-message').textContent=message;
  box.hidden=false;
  toastTimer=setTimeout(()=>{box.hidden=true;toastTimer=null;},4800);
}
function picker(state,file,source){
  const target=$('drop-zone');
  target.dataset.state=state;
  const title=$('picker-title'),name=$('picker-file'),hint=$('source-label'),change=$('picker-change'),icon=$('picker-state-icon');
  name.hidden=!(file&&file.name);
  name.textContent=file?.name||'';
  change.hidden=state==='idle'||state==='checking'||state==='building';
  change.textContent=state==='rejected'?'Tap to choose another file':'Tap to change file';
  if(state==='idle'){
    icon.textContent='+';
    title.textContent='Choose original checklist, purchased DLC or previous A350 Dynamics TME';
    hint.textContent='Original files and verified previous public builds are supported';
    target.setAttribute('aria-label','Choose your A350 source file');
  }else if(state==='checking'){
    icon.textContent='…';
    title.textContent='Checking selected file…';
    hint.textContent='Verifying file contents locally';
    target.setAttribute('aria-label','Verifying '+file.name);
  }else if(state==='verified'){
    icon.textContent='✓';
    title.textContent='File accepted — ready to build';
    hint.textContent=(source?.type==='previous'?'Verified previous A350 Dynamics '+source.version:'Verified original A350 source')+' · '+prettyBytes(file.size);
    target.setAttribute('aria-label','Accepted '+file.name+'. Tap to change file');
  }else if(state==='building'){
    icon.textContent='…';
    title.textContent='Building complete '+s.manifest.version+' TME…';
    hint.textContent='Source verified · '+prettyBytes(file.size);
    target.setAttribute('aria-label','Building from '+file.name);
  }else if(state==='rejected'){
    icon.textContent='!';
    title.textContent='File not accepted';
    hint.textContent='Select a supported original or previous A350 Dynamics TME';
    target.setAttribute('aria-label','Rejected '+file.name+'. Tap to choose another file');
  }
}

function visible(id,on){$(id).hidden=!on;}
function error(message){$('error').textContent=message;visible('error',!!message);}
function render(){
  const locked=s.busy||!s.manifest;
  $('drop-zone').disabled=locked;
  $('source-input').disabled=locked;
  $('build-button').disabled=locked||!s.source;
  $('release-select').disabled=true; // latest release only; older releases are informational
}
function reset(clearFile=true){
  s.source=null;s.selectedFile=null;s.result=null;
  visible('result',false);visible('progress-area',false);
  picker('idle');
  if(clearFile)$('source-input').value='';
  error('');
  inspection(null);
  dismissToast();
}
function inspection(state,file,title,description){
  const panel=$('source-inspection');
  if(!file){panel.hidden=true;return;}
  panel.hidden=false;
  panel.dataset.state=state;
  $('source-inspection-mark').textContent=state==='verified'?'✓':state==='rejected'?'!':'…';
  $('source-inspection-status').textContent=title;
  $('source-inspection-name').textContent=file.name||'Selected file';
  $('source-inspection-size').textContent=prettyBytes(file.size);
  $('source-inspection-detail').textContent=description;
}
function progress(value,message){
  visible('progress-area',true);
  $('progress').value=value;
  $('progress-text').textContent=message;
}
async function asset(m,file,bytes,hash){
  const r=await fetch('releases/'+m.version+'/'+file,{cache:'no-store',credentials:'omit'});
  if(!r.ok)throw Error('Required release resource is unavailable: '+file);
  const data=new Uint8Array(await r.arrayBuffer());
  if(data.length!==bytes||await sha256(data)!==hash)throw Error('Release resource integrity mismatch.');
  return data;
}
async function checklistForBuild(m,source){
  if(source.type==='previous'){
    if(source.bytes.length===m.outputBytes&&source.sha===m.outputSha256){
      progress(60,'Reusing the verified combined checklist from '+source.version+'…');
      return source.bytes;
    }
    const upgrade=m.upgradePatches?.[source.version];
    if(!upgrade)throw Error('This release changes the checklist, but no verified upgrade patch exists for '+source.version+'. Use your original A350 checklist instead.');
    progress(40,'Applying the approved checklist upgrade from '+source.version+'…');
    const raw=await asset(m,upgrade.file,upgrade.bytes,upgrade.sha256);
    const patch=await readPatch(new Blob([raw]));
    if(patch.verification.originalSha256!==source.sha||
       patch.verification.originalBytes!==source.bytes.length||
       patch.verification.outputSha256!==m.outputSha256||
       patch.verification.outputBytes!==m.outputBytes)throw Error('Checklist upgrade patch is not compatible with this release.');
    return reconstruct(source.bytes,patch,source.sha);
  }
  progress(40,'Reconstructing original plus custom checklist…');
  const raw=await asset(m,m.patchFile,m.patchBytes,m.patchSha256);
  const patch=await readPatch(new Blob([raw]));
  if(patch.verification.originalSha256!==m.originalSha256||
     patch.verification.originalBytes!==m.originalBytes||
     patch.verification.outputSha256!==m.outputSha256||
     patch.verification.outputBytes!==m.outputBytes)throw Error('Original checklist patch does not match this release.');
  return reconstruct(source.bytes,patch,source.sha);
}
async function selectFile(file){
  if(!file||s.busy||!s.manifest||!s.catalog)return;
  s.busy=true;reset();
  s.selectedFile={name:file.name||'Selected file',size:file.size};
  picker('checking',s.selectedFile);render();
  inspection('checking',file,'Checking selected file…','Verifying this file locally. It is not uploaded to a server.');
  try{
    progress(12,'Verifying your selected source locally…');
    const src=await inspectInput(file,s.manifest,s.catalog);
    s.source=src;
    const description=src.type==='previous'?
      'Previous A350 Dynamics '+src.version+' TME verified. Its combined checklist is accepted for the latest '+s.manifest.version+' build.':
      'Original purchased A350 checklist verified. The builder can now create the complete '+s.manifest.version+' checklist and TME.';
    inspection('verified',file,'File verified — ready to build',description);
    picker('verified',s.selectedFile,src);
    showToast('success','File verified',s.selectedFile.name+' is ready to build.');
    $('builder-message').textContent=src.type==='previous'?
      'Verified '+src.version+' package. The website will carry its combined checklist into '+s.manifest.version+' and build a single replacement TME. No original DLC extraction is required.':
      'Original purchased A350 checklist verified. The website will combine the original and custom procedures into the complete '+s.manifest.version+' TME.';
  }catch(e){
    inspection('rejected',file,'File not accepted — choose another','Verification failed. The selected file cannot be used to build the latest release.');
    picker('rejected',s.selectedFile);
    error(e.message||'Could not verify selected file.');
    showToast('error','File not accepted',e.message||'Try a different A350 checklist or TME.');
  }finally{
    s.busy=false;
    visible('progress-area',false);
    render();
  }
}
async function build(){
  if(!s.source||s.busy||!s.manifest)return;
  s.busy=true;s.result=null;picker('building',s.selectedFile);render();error('');visible('result',false);dismissToast();
  try{
    const m=s.manifest,source=s.source;
    progress(15,'Checking latest release resources…');
    const checklist=await checklistForBuild(m,source);
    if(checklist.length!==m.outputBytes||await sha256(checklist)!==m.outputSha256)throw Error('The combined checklist does not match the latest release.');
    progress(72,'Loading latest aircraft-system core…');
    const core=await asset(m,m.coreFile,m.coreBytes,m.coreSha256);
    progress(85,'Building one complete optional TME…');
    const blob=await assembleMod(core,checklist,m);
    s.result=blob;
    progress(100,'Complete package verified — download ready.');
    $('result-source-name').textContent=source.name;
    $('result-output-name').textContent=m.finalName;
    $('result-detail').textContent=prettyBytes(blob.size)+(source.type==='previous'?' · updated from '+source.version+' with verified checklist':' · combined from original purchased DLC checklist');
    $('download-mod').textContent='Download complete '+m.version+' TME';
    $('output-name').textContent=m.finalName;
    visible('result',true);
    picker('verified',s.selectedFile,source);
    showToast('success','Complete TME ready',m.finalName+' passed package verification. Tap Download.');
  }catch(e){
    picker('verified',s.selectedFile,s.source);
    error(e.message||'Build failed. No output was produced.');
    visible('progress-area',false);
    showToast('error','Build failed',e.message||'No output was generated.');
  }finally{s.busy=false;render();}
}

$('drop-zone').addEventListener('click',()=>$('source-input').click());
$('source-input').addEventListener('change',e=>{
  const file=e.target.files?.[0];
  e.target.value='';
  selectFile(file);
});
for(const type of ['dragenter','dragover','dragleave','drop']){
  $('drop-zone').addEventListener(type,e=>{
    e.preventDefault();
    $('drop-zone').classList.toggle('drag',type==='dragenter'||type==='dragover');
    if(type==='drop')selectFile(e.dataTransfer?.files?.[0]);
  });
}
$('build-button').addEventListener('click',build);
$('builder-toast-close').addEventListener('click',dismissToast);
picker('idle');
$('download-mod').addEventListener('click',()=>{
  if(!s.result||s.busy||!s.manifest)return;
  const filename=s.manifest.finalName;
  const url=URL.createObjectURL(s.result);
  const a=document.createElement('a');
  a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  reset();$('progress').value=0;render();
  showToast('info','Download requested',filename+' — check your browser downloads.');
  $('builder-message').textContent='Download requested for '+filename+'. The original file selection has been cleared.';
  setTimeout(()=>{
    const guide=$('post-download-guide');
    if(guide){guide.textContent='Download requested for '+filename+'. Once Chrome finishes saving it, follow the installation steps below. Replace the previous optional A350 Dynamics TME; do not keep both versions installed.';guide.hidden=false;}
    const destination='#installation/install';
    if(location.hash===destination)window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash=destination;
  },350);
});
(async()=>{
  try{
    const catalog=await getReleaseCatalog();
    const latest=catalog.releases.find(x=>x.version===catalog.latest);
    if(!latest)throw Error('No approved current release.');
    const manifest=await readManifest(latest.version);
    s.catalog=catalog;s.manifest=manifest;
    const select=$('release-select');
    select.replaceChildren();
    const option=document.createElement('option');
    option.value=manifest.version;option.textContent=latest.displayName||manifest.version;
    select.append(option);select.value=manifest.version;
    $('builder-status').textContent='Latest release ready · '+manifest.version;
    $('output-name').textContent=manifest.finalName;
    $('build-button').textContent='Build '+manifest.finalName;
    $('builder-message').textContent='Choose your original purchased A350 checklist/DLC for a first installation, or an earlier complete A350 Dynamics TME to build the latest version without repeating checklist extraction.';
  }catch(e){
    error(e.message||'Release information unavailable.');
    $('builder-message').textContent='Unable to load the latest release. No downloads are enabled.';
  }finally{render();}
})();
