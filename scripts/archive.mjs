// A350 Dynamics: local-only, fail-closed release builder. No dependencies.
const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { fatal: true });
const MAX_DIRECTORY = 4 * 1024 * 1024;
const SIG = { end:0x06054b50, central:0x02014b50, local:0x04034b50 };
const dv = a => new DataView(a.buffer,a.byteOffset,a.byteLength);
const same = (a,b) => a.length===b.length && a.every((v,i)=>v===b[i]);
const hex = a => Array.from(a,v=>v.toString(16).padStart(2,'0')).join('');
export const prettyBytes = n => n<1024 ? n+' B' : n<1048576 ? (n/1024).toFixed(1)+' KiB' : (n/1048576).toFixed(1)+' MiB';
export async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 is unavailable in this browser. Use a modern browser over HTTPS with modern Web Crypto support.');
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}
function fail(message){throw new Error(message);}
function ensure(ok,message){if(!ok)fail(message);}
const u16=(v,o)=>v.getUint16(o,true),u32=(v,o)=>v.getUint32(o,true);
const bounds=(offset,len,total)=>Number.isSafeInteger(offset)&&Number.isSafeInteger(len)&&offset>=0&&len>=0&&offset+len<=total;
async function readSlice(blob,off,len){ensure(bounds(off,len,blob.size),'ZIP structure is truncated.');return new Uint8Array(await blob.slice(off,off+len).arrayBuffer());}
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
export function crc32(bytes){let c=0xffffffff;for(const x of bytes)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function safeName(name){return name.length>0&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').some(p=>p==='..'||p==='.')&&!name.includes('\0');}
export async function readDirectory(blob){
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
export async function extract(blob,dir,path,expected){
  const e=dir.entries.get(path);ensure(e,'A350 checklist.tmc was not found at the expected DLC path.');
  ensure(e.uncompressed===expected&&e.compressed<=2*1024*1024,'The checklist size does not match the supported release.');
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
function localHeader(name,compressed,raw,crc,method){
  const n=utf8.encode(name),buf=new Uint8Array(30+n.length),v=dv(buf);
  v.setUint32(0,SIG.local,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(8,method,true);
  v.setUint16(12,((2026-1980)<<9)|(11<<5)|30,true);v.setUint32(14,crc,true);v.setUint32(18,compressed,true);v.setUint32(22,raw,true);
  v.setUint16(26,n.length,true);buf.set(n,30);return buf;
}
function centralHeader(name,compressed,raw,crc,offset,method){
  const n=utf8.encode(name),buf=new Uint8Array(46+n.length),v=dv(buf);
  v.setUint32(0,SIG.central,true);v.setUint16(4,0x0314,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(10,method,true);
  v.setUint16(14,((2026-1980)<<9)|(11<<5)|30,true);v.setUint32(16,crc,true);v.setUint32(20,compressed,true);v.setUint32(24,raw,true);v.setUint16(28,n.length,true);
  v.setUint32(38,0x81a40000,true);v.setUint32(42,offset,true);buf.set(n,46);return buf;
}
function endHeader(count,size,offset){
  const buf=new Uint8Array(22),v=dv(buf);
  v.setUint32(0,SIG.end,true);v.setUint16(8,count,true);v.setUint16(10,count,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return buf;
}
async function compress(bytes){
  ensure(typeof CompressionStream!=='undefined','TME compression is unavailable. Use a modern browser.');
  let stream;try{stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));}
  catch{fail('This browser does not support ZIP DEFLATE compression. Use an up-to-date Chrome or Edge browser.');}
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function assembleMod(coreBytes,checklist,manifest){
  ensure(coreBytes.length===manifest.coreBytes&&await sha256(coreBytes)===manifest.coreSha256,'Core package integrity check failed.');
  ensure(checklist.length===manifest.outputBytes&&await sha256(checklist)===manifest.outputSha256,'Checklist verification failed.');
  const core=new Blob([coreBytes]),dir=await readDirectory(core);
  ensure(dir.entries.size===manifest.coreEntries&&!dir.entries.has(manifest.targetPath),'Unexpected core archive contents.');
  const packed=await compress(checklist),crc=crc32(checklist),local=localHeader(manifest.targetPath,packed.length,checklist.length,crc,8);
  const central=centralHeader(manifest.targetPath,packed.length,checklist.length,crc,dir.offset,8);
  const end=endHeader(dir.entries.size+1,dir.size+central.length,dir.offset+local.length+packed.length);
  const result=new Blob([core.slice(0,dir.offset),local,packed,dir.bytes,central,end],{type:'application/octet-stream'});
  const final=await readDirectory(result);
  ensure(final.entries.size===manifest.finalEntries&&final.entries.size===dir.entries.size+1,'Final archive membership mismatch.');
  for(const [name,e] of dir.entries){
    const f=final.entries.get(name);ensure(f&&f.crc===e.crc&&f.compressed===e.compressed&&f.uncompressed===e.uncompressed&&f.local===e.local&&f.method===e.method,'Core entry was changed: '+name);
  }
  const check=await extract(result,final,manifest.targetPath,manifest.outputBytes);
  ensure(await sha256(check)===manifest.outputSha256,'Final TME checklist verification failed.');
  return result;
}
