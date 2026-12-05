const safeSegment=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(s)&&s!=='.'&&s!=='..';
const fileName=s=>safeSegment(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const size=(n,limit)=>Number.isSafeInteger(n)&&n>0&&n<=limit;
const validText=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const validNotes=x=>Array.isArray(x)&&x.length<=30&&x.every(y=>validText(y,350));
const fingerprintPath=path=>{
  if(typeof path!=='string'||path.length>256||!path.startsWith('dlc_aircraft_a350_1000/')||path.includes('\\'))return false;
  const core=path.endsWith('/')?path.slice(0,-1):path;
  return !core.split('/').some(y=>y==='..'||y==='.'||y==='');
};
function validUpgradeSource(u){
  if(!u)return false;
  if(!size(u.checklistBytes,4194304)||!hash(u.checklistSha256)||
    !Array.isArray(u.entries)||u.entries.length<1||u.entries.length>100)return false;
  const paths=new Set();
  for(const e of u.entries){
    if(!e||!fingerprintPath(e.path)||e.path==='dlc_aircraft_a350_1000/aircraft/a350_1000/checklist.tmc'||
       !Number.isSafeInteger(e.bytes)||e.bytes<0||e.bytes>52428800||!hash(e.sha256)||
       (e.path.endsWith('/')&&e.bytes!==0)||paths.has(e.path))return false;
    paths.add(e.path);
  }
  return true;
}
function validUpgradePatches(m){
  if(m.upgradePatches===undefined)return true;
  if(!m.upgradePatches||typeof m.upgradePatches!=='object'||Array.isArray(m.upgradePatches))return false;
  const entries=Object.entries(m.upgradePatches);
  return entries.length<=100&&entries.every(([v,p])=>
    safeSegment(v)&&v!==m.version&&p&&fileName(p.file)&&p.file.endsWith('.tmcpatch.json')&&
    size(p.bytes,25165824)&&hash(p.sha256));
}

export function validateManifest(m,version){
  if(!m||m.schemaVersion!==1||m.version!==version||!safeSegment(version)||
    !fileName(m.patchFile)||!m.patchFile.endsWith('.tmcpatch.json')||
    !fileName(m.coreFile)||!m.coreFile.endsWith('.tme')||
    !fileName(m.finalName)||!m.finalName.endsWith('.tme')||
    m.targetPath!=='dlc_aircraft_a350_1000/aircraft/a350_1000/checklist.tmc'||
    !['originalSha256','outputSha256','patchSha256','coreSha256'].every(k=>hash(m[k]))||
    !size(m.originalBytes,4194304)||!size(m.outputBytes,2097152)||
    !size(m.patchBytes,25165824)||!size(m.coreBytes,52428800)||
    !size(m.coreEntries,4998)||m.finalEntries!==m.coreEntries+1||!validUpgradePatches(m)){
    throw Error('Invalid release metadata. Contact the maintainer.');
  }
  return m;
}
export function validateCatalog(d){
  if(!d||d.schemaVersion!==1||!Array.isArray(d.releases)||d.releases.length>100||
    !['in-preparation','available'].includes(d.status)||!safeSegment(d.latest))throw Error('Invalid release catalog.');
  const approved=d.releases.filter(x=>x&&x.approved===true);
  for(const x of approved){
    if(!safeSegment(x.version)||!validText(x.displayName,120)||!validText(x.summary,500)||
       !validText(x.date,24)||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||
       (x.notes!==undefined&&!validText(x.notes,800))||
       (x.knownBehavior!==undefined&&!validText(x.knownBehavior,1000))||
       (x.catalogDownload!==undefined&&typeof x.catalogDownload!=='boolean')||
       (x.upgradeSource!==undefined&&!validUpgradeSource(x.upgradeSource))||
       (x.changes!==undefined&&(!x.changes||!['added','improved','fixed'].every(k=>validNotes(x.changes[k]))))){
      throw Error('Invalid approved release entry.');
    }
  }
  if(new Set(approved.map(x=>x.version)).size!==approved.length)throw Error('Duplicate public release version.');
  if(d.status!=='available')return {latest:d.latest,releases:[]};
  if(!approved.some(x=>x.version===d.latest))throw Error('Latest version is not approved.');
  approved.sort((a,b)=>a.version===d.latest?-1:b.version===d.latest?1:b.date.localeCompare(a.date));
  return {latest:d.latest,releases:approved};
}
async function fetchCatalog(){
  const r=await fetch('releases/index.json',{cache:'no-store'});
  if(!r.ok)throw Error('Release information unavailable.');
  return validateCatalog(await r.json());
}
export async function getReleaseCatalog(){return fetchCatalog();}
export async function getReleases(){
  const catalog=await fetchCatalog();
  // The actual builder must offer only the latest approved version.
  return catalog.releases.filter(x=>x.version===catalog.latest);
}
export async function readManifest(v){
  if(!safeSegment(v))throw Error('Invalid release version.');
  const r=await fetch('releases/'+v+'/release.json',{cache:'no-store'});
  if(!r.ok)throw Error('Release metadata unavailable.');
  return validateManifest(await r.json(),v);
}
const el=(tag,cls,body)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(body!==undefined)n.textContent=body;
  return n;
};
let currentCatalog=null;
function makeReleaseBody(release){
  const body=el('div','release-detail-body');
  const titles={added:'Included in this release',improved:'Improvements',fixed:'Fixes'};
  for(const category of ['added','improved','fixed']){
    const entries=release.changes?.[category]||[];
    if(!entries.length)continue;
    const section=el('section','');
    section.append(el('h4','',titles[category]));
    const list=el('ul','');
    for(const entry of entries)list.append(el('li','',entry));
    section.append(list);body.append(section);
  }
  if(release.knownBehavior){
    const note=el('p','release-known');
    note.append(el('strong','','Known behavior: '),document.createTextNode(release.knownBehavior));
    body.append(note);
  }
  if(release.notes)body.append(el('p','release-notes',release.notes));
  return body;
}
function fillReleaseDetail(release,latest){
  const title=document.getElementById('release-detail-title');
  const date=document.getElementById('release-detail-date');
  const content=document.getElementById('release-detail-content');
  if(!title||!content)return;
  content.replaceChildren();
  if(!release){
    title.textContent='Release not available';
    if(date)date.textContent='Only approved public versions are listed.';
    content.append(el('p','eng-note','This public release was not found in the catalog.'));
    return;
  }
  title.textContent=release.displayName+' — release notes';
  if(date)date.textContent='Published '+release.date+' · Android · '+(release.version===latest?'Current release':'Previous release');
  content.append(el('h2','',release.displayName),el('p','release-summary',release.summary),makeReleaseBody(release));
  if(release.version===latest&&release.catalogDownload===true){
    const a=el('a','btn btn-primary','Open latest release builder');
    a.href='#patcher';
    content.append(a);
  }else{
    content.append(el('p','release-history-only','Release notes only · No download is provided on this page.'));
  }
}
export async function renderReleaseDetail(){
  const route=typeof location!=='undefined'?location.hash.replace(/^#/,'').split('/'):[];
  if(route[0]!=='release')return;
  try{
    const catalog=currentCatalog||await fetchCatalog();
    currentCatalog=catalog;
    fillReleaseDetail(catalog.releases.find(x=>x.version===(route[1]||catalog.latest)),catalog.latest);
  }catch{
    fillReleaseDetail(null,'');
  }
}
function buildCard(release,isLatest,latest){
  const card=el('article','release-card'+(isLatest?' latest':''));
  card.setAttribute('aria-label',(release.displayName||release.version)+' release history');
  const heading=el('div','release-card-head');
  const headingText=el('div','');
  headingText.append(el('h3','',release.displayName),el('p','version-date','Published '+release.date+' · Android'));
  heading.append(headingText,el('span','release-tag',isLatest?'Current release':'Previous release'));
  card.append(heading,el('p','release-summary',release.summary));
  if(release.knownBehavior)card.append(el('p','release-known','Known behavior: '+release.knownBehavior));
  const actions=el('div','release-actions');
  const info=el('a','btn btn-glass','View release notes');
  info.href='#release/'+encodeURIComponent(release.version);
  info.addEventListener('click',()=>fillReleaseDetail(release,latest));
  actions.append(info);
  if(isLatest&&release.catalogDownload===true){
    const a=el('a','btn btn-primary','Open latest release builder');
    a.href='#patcher';
    actions.append(a);
  }
  card.append(actions);
  if(!isLatest||release.catalogDownload!==true){
    card.append(el('p','release-history-only','Release details only · No download in this catalog'));
  }
  return card;
}
export async function renderReleaseCatalog(){
  const listNode=document.getElementById('release-list');
  if(!listNode)return;
  const status=document.getElementById('release-status');
  const title=document.getElementById('release-title');
  const intro=document.getElementById('release-desc');
  try{
    const catalog=await fetchCatalog(),list=catalog.releases;
    currentCatalog=catalog;
    listNode.replaceChildren();
    if(!list.length){
      status.textContent='No approved release';
      title.textContent='Release archive';
      intro.textContent='No approved public release is currently listed.';
      return;
    }
    const current=list[0];
    status.textContent='Current public release · '+catalog.latest;
    title.textContent=current.displayName;
    intro.textContent='Public version history, features, changes and known behaviors.';
    const home=document.getElementById('home-status');
    if(home)home.textContent='Free · '+catalog.latest+' Released';
    for(const release of list)listNode.append(buildCard(release,release.version===catalog.latest,catalog.latest));
    await renderReleaseDetail();
  }catch{
    status.textContent='Catalog unavailable';
    title.textContent='Releases & changelog';
    intro.textContent='Release metadata could not be verified. Please check again later.';
    listNode.replaceChildren(el('p','eng-note','Release history could not be loaded.'));
  }
}
if(typeof window!=='undefined'){
  window.addEventListener('popstate',renderReleaseDetail);
  window.addEventListener('hashchange',renderReleaseDetail);
}
if(typeof document!=='undefined'&&document.getElementById('release-list'))renderReleaseCatalog();
