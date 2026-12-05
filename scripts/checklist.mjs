
// Local-only checklist reader and JSON patch application.
const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM:true });
const MAX_DIRECTORY = 4 * 1024 * 1024;
const SIG = { end:0x06054b50, central:0x02014b50, local:0x04034b50 };
const dv = a => new DataView(a.buffer,a.byteOffset,a.byteLength);
const same = (a,b) => a.length===b.length && a.every((v,i)=>v===b[i]);
const hex = a => Array.from(a,v=>v.toString(16).padStart(2,'0')).join('');
const prettyBytes = n => n<1024 ? n+' B' : n<1048576 ? (n/1024).toFixed(1)+' KiB' : (n/1048576).toFixed(1)+' MiB';
async function sha256(bytes) {
  if(globalThis.crypto?.subtle) return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
  return sha256Fallback(bytes);
}
function fail(message){throw new Error(message);}
function ensure(ok,message){if(!ok)fail(message);}
const u16=(v,o)=>v.getUint16(o,true),u32=(v,o)=>v.getUint32(o,true);
const bounds=(offset,len,total)=>Number.isSafeInteger(offset)&&Number.isSafeInteger(len)&&offset>=0&&len>=0&&offset+len<=total;
async function readSlice(blob,off,len){ensure(bounds(off,len,blob.size),'ZIP structure is truncated.');return new Uint8Array(await blob.slice(off,off+len).arrayBuffer());}
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=0xffffffff;for(const x of bytes)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function safeName(name){return name.length>0&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').some(p=>p==='..'||p==='.')&&!name.includes('\0');}
async function readDirectory(blob){
  ensure(blob instanceof Blob&&blob.size>=22,'Not a complete TME/ZIP archive.');
  const length=Math.min(blob.size,65557),start=blob.size-length,tail=await readSlice(blob,start,length),v=dv(tail);
  let end=-1;
  for(let i=tail.length-22;i>=0;i--)if(u32(v,i)===SIG.end && i+22+u16(v,i+20)===tail.length){end=i;break;}
  ensure(end>=0,'ZIP end record not found.');
  ensure(u16(v,end+4)===0&&u16(v,end+6)===0,'Multi-volume ZIP archives are not supported.');
  const count=u16(v,end+10),diskCount=u16(v,end+8),size=u32(v,end+12),offset=u32(v,end+16);
  ensure(count===diskCount&&count<5000&&count!==65535&&size<=MAX_DIRECTORY,'Unsupported ZIP directory size or ZIP64 archive.');
  ensure(bounds(offset,size,blob.size)&&offset+size<=start+end,'Invalid ZIP directory location.');
  const bytes=await readSlice(blob,offset,size),c=dv(bytes),entries=new Map();let at=0;
  for(let i=0;i<count;i++){
    ensure(bounds(at,46,bytes.length)&&u32(c,at)===SIG.central,'Invalid central directory entry.');
    const nameLen=u16(c,at+28),extra=u16(c,at+30),comment=u16(c,at+32),recordSize=46+nameLen+extra+comment;
    ensure(bounds(at,recordSize,bytes.length),'Truncated ZIP directory entry.');
    const name=text.decode(bytes.subarray(at+46,at+46+nameLen));
    ensure(safeName(name)&&!entries.has(name),'Unexpected or duplicate path in archive.');
    const flags=u16(c,at+8),method=u16(c,at+10),compressed=u32(c,at+20),uncompressed=u32(c,at+24),crc=u32(c,at+16),local=u32(c,at+42);
    ensure(!(flags&1)&&compressed!==0xffffffff&&uncompressed!==0xffffffff&&local<offset,'Unsupported encrypted or ZIP64 entry.');
    entries.set(name,{name,flags,method,compressed,uncompressed,crc,local});
    at+=recordSize;
  }
  ensure(at===size,'Unexpected trailing directory data.');
  return {entries,offset,size,bytes,end:start+end};
}
async function boundedInflate(bytes,expected){
  ensure(typeof DecompressionStream!=='undefined','ZIP extraction is unavailable in this browser. Select the original checklist.tmc directly.');
  let stream;try{stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{fail('This browser cannot decompress TME archives. Select the original checklist.tmc or use an up-to-date Chrome browser.');}
  const reader=stream.getReader(),out=new Uint8Array(expected);let pos=0;
  try{
    while(true){const {value,done}=await reader.read();if(done)break;ensure(pos+value.length<=out.length,'Decompressed checklist exceeds its declared size.');out.set(value,pos);pos+=value.length;}
  }finally{try{await reader.cancel();}catch{}}
  ensure(pos===expected,'Uncompressed checklist size does not match ZIP entry.');
  return out;
}
async function extract(blob,dir,path,expected){
  const e=dir.entries.get(path);ensure(e,'A350 checklist.tmc was not found at the expected DLC path.');
  ensure(e.uncompressed===expected&&e.compressed<=MAX_CHECKLIST+65536,'Checklist archive entry is too large or inconsistent.');
  const local=await readSlice(blob,e.local,30),v=dv(local);
  ensure(u32(v,0)===SIG.local&&u16(v,8)===e.method,'ZIP local entry does not match directory.');
  const nameLen=u16(v,26),extra=u16(v,28),name=text.decode(await readSlice(blob,e.local+30,nameLen));
  ensure(name===path,'ZIP entry path mismatch.');
  const dataOffset=e.local+30+nameLen+extra;
  ensure(dataOffset+e.compressed<=dir.offset,'ZIP data overlaps central directory.');
  const data=await readSlice(blob,dataOffset,e.compressed);
  let out;
  if(e.method===0){ensure(data.length===expected,'Stored entry size mismatch.');out=data;}
  else if(e.method===8)out=await boundedInflate(data,expected);
  else fail('Unsupported ZIP compression method.');
  ensure(crc32(out)===e.crc,'Checklist CRC verification failed.');
  return out;
}
const MAX_CHECKLIST=4*1024*1024,MAX_JSON=24*1024*1024,MAX_OPS=500000;
const TARGET='dlc_aircraft_a350_1000/aircraft/a350_1000/checklist.tmc';
const RO=(x,n)=>((x>>>n)|(x<<(32-n)))>>>0;
function sha256Fallback(input){
 const k=Uint32Array.from([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
 const H=Uint32Array.from([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
 const n=Math.ceil((input.length+9)/64)*64,b=new Uint8Array(n),v=dv(b),W=new Uint32Array(64);b.set(input);b[input.length]=0x80;v.setUint32(n-8,Math.floor(input.length*8/4294967296));v.setUint32(n-4,(input.length*8)>>>0);
 for(let p=0;p<n;p+=64){
  for(let j=0;j<16;j++)W[j]=v.getUint32(p+j*4);
  for(let j=16;j<64;j++){let a=W[j-15],z=W[j-2];W[j]=(W[j-16]+(RO(a,7)^RO(a,18)^(a>>>3))+W[j-7]+(RO(z,17)^RO(z,19)^(z>>>10)))>>>0;}
  let [a,c,d,e,f,g,h,i]=H;
  for(let j=0;j<64;j++){const t1=(i+(RO(f,6)^RO(f,11)^RO(f,25))+((f&g)^(~f&h))+k[j]+W[j])>>>0,t2=((RO(a,2)^RO(a,13)^RO(a,22))+((a&c)^(a&d)^(c&d)))>>>0;i=h;h=g;g=f;f=(e+t1)>>>0;e=d;d=c;c=a;a=(t1+t2)>>>0;}
  [a,c,d,e,f,g,h,i].forEach((x,j)=>H[j]=(H[j]+x)>>>0);
 }
 return Array.from(H,x=>x.toString(16).padStart(8,'0')).join('');
}
function validateChecklist(b){
 ensure(b.length>0&&b.length<=MAX_CHECKLIST,'Select a nonempty checklist of at most 4 MiB.');
 let str;try{str=text.decode(b);}catch{fail('Checklist is not valid UTF-8.');}
 ensure(!str.includes('\0'),'Checklist must be a UTF-8 text file.');
 return str;
}
async function readChecklist(file){
 ensure(file instanceof Blob&&file.size>0,'Select a checklist file first.');
 const header=await readSlice(file,0,Math.min(4,file.size));let b,path=null;
 if(header.length===4&&dv(header).getUint32(0,true)===SIG.local){
   const dir=await readDirectory(file);const e=dir.entries.get(TARGET);
   ensure(e,'No checklist.tmc at the original A350 DLC path.');ensure(e.uncompressed>0&&e.uncompressed<=MAX_CHECKLIST,'Checklist exceeds the 4 MiB limit.');
   b=await extract(file,dir,TARGET,e.uncompressed);path=TARGET;
 }else{ensure(file.size<=MAX_CHECKLIST,'Checklist exceeds the 4 MiB limit.');b=new Uint8Array(await file.arrayBuffer());}
 const str=validateChecklist(b);return {bytes:b,sha:await sha256(b),lines:splitLinesExact(str).length,path,name:file.name||'checklist.tmc'};
}
function splitLinesExact(s){return s.match(/[^\n]*\n|[^\n]+$/g)||[];}
function eachLine(b,fn){let s=0;for(let i=0;i<b.length;i++){if(b[i]===10){fn(s,i+1);s=i+1;}}if(s<b.length)fn(s,b.length);}
function b64encode(b){let parts=[];for(let i=0;i<b.length;i+=16384)parts.push(String.fromCharCode(...b.subarray(i,i+16384)));return btoa(parts.join(''));}
function b64decode(s,remaining){ensure(typeof s==='string'&&s.length<=4*Math.ceil(remaining/3)&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s),'Invalid or oversized literal encoding.');const raw=atob(s);ensure(raw.length>0&&raw.length<=remaining,'Literal exceeds output size.');return Uint8Array.from(raw,x=>x.charCodeAt(0));}
function validatedPatch(p){
 ensure(p&&p.format==='aerofly-tmc-patch'&&(p.schemaVersion===1||p.schemaVersion===2),'Unsupported JSON patch format/schema.');
 ensure(p.targetFile===TARGET,'Patch does not target the A350 checklist path.');
 const v=p.verification;
 ensure(v&&[v.originalSha256,v.outputSha256].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)),'Patch must include original and output SHA-256.');
 ensure([v.originalBytes,v.outputBytes].every(n=>Number.isInteger(n)&&n>0&&n<=MAX_CHECKLIST),'Invalid original or output size.');
 ensure(Array.isArray(p.ops)&&p.ops.length<=MAX_OPS,'Invalid operations list.');
 return p;
}
async function readPatch(file){ensure(file instanceof Blob&&file.size>0&&file.size<=MAX_JSON,'Select a valid JSON patch (max. 24 MiB).');let p;try{p=JSON.parse(await file.text());}catch{fail('Invalid JSON document.');}return validatedPatch(p);}
async function reconstruct(base,p,knownHash){
 p=validatedPatch(p);const v=p.verification;
 ensure(base.length===v.originalBytes&&(knownHash||await sha256(base))===v.originalSha256,'Original checksum mismatch. Use the exact original DLC checklist; no output produced.');
 let result=new Uint8Array(v.outputBytes),pos=0;
 function emit(b){ensure(b.length<=result.length-pos,'Patch exceeds expected output size.');result.set(b,pos);pos+=b.length;}
 if(p.schemaVersion===2){
  for(const o of p.ops){
   ensure(Array.isArray(o),'Malformed source-copy operation.');
   if(o[0]==='c'){ensure(o.length===3&&o[2]>0&&bounds(o[1],o[2],base.length),'Invalid source-copy range.');emit(base.subarray(o[1],o[1]+o[2]));}
   else if(o[0]==='l'){ensure(o.length===2,'Malformed literal operation.');emit(b64decode(o[1],result.length-pos));}
   else fail('Unknown source-copy instruction.');
  }
 }else{
  const original=splitLinesExact(validateChecklist(base));let cursor=0;
  function unchanged(end){ensure(Number.isInteger(end)&&end>=cursor&&end<=original.length,'Legacy operation has invalid or overlapping range.');while(cursor<end){emit(utf8.encode(original[cursor++]));}}
  for(const o of p.ops){
   ensure(o&&typeof o==='object','Invalid legacy operation.');
   if(o.op==='insert'){unchanged(o.at);ensure(typeof o.data==='string','Invalid insert text.');emit(utf8.encode(o.data));}
   else if(o.op==='replace'||o.op==='delete'){unchanged(o.start);ensure(Number.isInteger(o.end)&&o.end>=o.start&&o.end<=original.length,'Invalid legacy end index.');cursor=o.end;if(o.op==='replace'){ensure(typeof o.data==='string','Invalid replace text.');emit(utf8.encode(o.data));}}
   else fail('Unknown legacy operation.');
  }
  unchanged(original.length);
 }
 ensure(pos===result.length,'Output byte count mismatch. Export blocked.');validateChecklist(result);
 ensure(await sha256(result)===v.outputSha256,'Output checksum mismatch. Export blocked.');
 return result;
}

export {readChecklist,readPatch,reconstruct,sha256,prettyBytes};
