import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const backend = path.resolve('../backend');
const read = file => fs.readFileSync(file, 'utf8');
const app = read(path.join(backend,'src/app.js'));
const baseContract = JSON.parse(read('src/leaseloop/contract.json'));
const validators = new Map();
const warnings = [];
const access = {};
const imports = new Map([...app.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g)].map(m=>[m[1],m[2]]));

function kind(s) {
  const d=s?._def ?? s?.def ?? {};
  return String(d.typeName ?? d.type ?? '').replace(/^Zod/,'').toLowerCase();
}
function unpack(s) {
  let optional=false, initial;
  for(let i=0;i<12 && s;i++){
    const d=s._def??s.def??{}, k=kind(s);
    if(['optional','nullable','default','catch','prefault','readonly','branded','nonoptional'].includes(k)){
      if(['optional','default','catch','prefault'].includes(k)) optional=true;
      if(k==='default') {
        try { initial=typeof d.defaultValue==='function'?d.defaultValue():d.defaultValue; } catch{}
      }
      const n=d.innerType??(typeof d.type==='object'?d.type:null);
      if(!n)break;
      s=n;
    } else if(k==='effects'&&d.schema){s=d.schema}
    else if(k==='pipe'||k==='pipeline'){s=d.in??d.out; }
    else break;
  }
  return {s,optional,initial};
}
function fields(s,prefix='',parentOptional=false){
  const {s:base,optional,initial}=unpack(s);
  if(!base) return [];
  const d=base._def??base.def??{}, k=kind(base);
  if(k==='object'){
    const shape=base.shape??(typeof d.shape==='function'?d.shape():d.shape);
    if(!shape) throw Error('Missing object shape');
    return Object.entries(shape).flatMap(([name,value])=>fields(value,prefix?prefix+'.'+name:name,parentOptional||optional));
  }
  let type='text',options, literal;
  const name=prefix;
  const last=name.split('.').at(-1)??'';
  const checks=d.checks??[];
  const formats=[base.format,d.format,...checks.map(c=>String(c.format??c.kind??c._zod?.def?.format??c._zod?.def?.check??''))].filter(Boolean).join(' ');
  if(k==='enum'||k==='nativeenum'){
    options=base.options??d.values??Object.values(d.entries??{});
    options=[...new Set(options.filter(v=>typeof v==='string'||typeof v==='number'))];
    type='select';
  } else if(k==='literal'){
    literal=d.value??d.values?.[0];
    if(typeof literal==='boolean')type='boolean';
    else {type='select';options=[literal]}
  } else if(k==='boolean') type='boolean';
  else if(k==='number'||k==='bigint'||k==='int') type='number';
  else if(k==='date')type='datetime-local';
  else if(k==='string'){
    if(last==='period'||last==='billingPeriod')type='month';
    else if(/datetime/i.test(formats))type='datetime-local';
    else if(/\bdate\b/i.test(formats))type='date';
    else if(/At$|Date$/.test(last))type='datetime-local';
    else if(/email/i.test(formats)||/email/i.test(last))type='email';
    else if(/password/i.test(last))type='password';
    else if(/description|message|notes|reason|comment|address|signatureText/i.test(last))type='textarea';
  } else type='json';
  if(!name)throw Error('Non-object schema');
  const required=!(optional||parentOptional);
  return [{name,type,required,...(options?{options}:{}),...(literal!==undefined?{literal}:{}),...(initial!==undefined&&typeof initial!=='object'?{initial}:{})}];
}

for(const m of app.matchAll(/app\.use\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)/g)){
  const src=imports.get(m[2]);
  if(!src?.startsWith('.'))continue;
  const file=path.resolve(backend,'src',src);
  if(!fs.existsSync(file))continue;
  const code=read(file);
  const roleNames=['ADMIN','MANAGER','TENANT','OWNER','CONTRACTOR','SUPER_ADMIN'];
  const extractRoles=value=>[...value.matchAll(/['"]([A-Z_]+)['"]/g)].map(x=>x[1]).filter(x=>roleNames.includes(x));
  const aliases=new Map([...code.matchAll(/(?:const|let)\s+(\w+)\s*=\s*authorize\s*\(([^)]*)\)/g)].map(x=>[x[1],extractRoles(x[2])]));
  const named=new Map(),namespaces=new Map();
  for(const im of code.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"]/g)){
    if(!im[2].startsWith('.')||!im[2].includes('validat'))continue;
    for(const symbol of im[1].split(',')){
      const [exp,local]=symbol.trim().split(/\s+as\s+/);
      if(exp)named.set(local??exp,{file:path.resolve(path.dirname(file),im[2]),exp});
    }
  }
  for(const im of code.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g)){
    if(im[2].startsWith('.')&&im[2].includes('validat'))namespaces.set(im[1],path.resolve(path.dirname(file),im[2]));
  }
  const routes=[...code.matchAll(/router\.(get|post|patch|put|delete)\s*\(\s*['"]([^'"]+)['"]/g)];
  for(let i=0;i<routes.length;i++){
    const r=routes[i],method=r[1].toUpperCase();
    const endpoint=m[1].replace(/^\/api/,'')+(r[2]==='/'?'':r[2]);
    const block=code.slice(r.index,routes[i+1]?.index??code.length);
    const direct=block.match(/\bauthorize\s*\(([^)]*)\)/);
    const permitted=direct?extractRoles(direct[1]):[...aliases].find(([alias])=>new RegExp('(?:,|\\n)\\s*'+alias+'\\s*,').test(block))?.[1];
    if(permitted?.length)access[method+' '+endpoint]=permitted;
    if(method==='GET')continue;
    const v=block.match(/\bvalidate\s*\(\s*([\w.]+)\s*\)/);
    if(!v){ validators.set(method+' '+endpoint,{fields:[],known:true});continue; }
    const parts=v[1].split('.');
    const ref=parts.length===2?{file:namespaces.get(parts[0]),exp:parts[1]}:named.get(parts[0]);
    try{
      if(!ref?.file)throw Error('Validator import not resolved');
      const mod=await import(pathToFileURL(ref.file).href);
      const schema=mod[ref.exp]; if(!schema)throw Error('Schema export not found');
      validators.set(method+' '+endpoint,{fields:fields(schema),known:true});
    }catch(err){
      warnings.push(method+' '+endpoint+': '+err.message);
      validators.set(method+' '+endpoint,{fields:[],known:false});
    }
  }
}
const result={...baseContract,validators:Object.fromEntries(validators),access,warnings};
fs.writeFileSync('src/leaseloop/workflow-contract.json',JSON.stringify(result,null,2));
console.log('API route contracts:',result.routes.length);
console.log('Mutation schemas detected:',validators.size);
console.log('Schema warnings:',warnings.length);
for(const warning of warnings) console.warn('SCHEMA REVIEW:',warning);
