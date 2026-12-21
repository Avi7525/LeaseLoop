import { useEffect, useMemo, useState } from 'react';
import { request, download } from './leaseloop/api';
import contract,{ sections,forSection,isRowAction,lookupPaths,routeExists,routePermitted,leaseSubresources } from './leaseloop/workflows';
import './App.css';

const SESSION='leaseloop-session';
const pretty=v=>String(v??'').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const privateKey=k=>/password|refreshToken|accessToken|secret|passwordHash|resetToken/i.test(k);
const getSession=()=>{try{return JSON.parse(sessionStorage.getItem(SESSION))}catch{return null}};
const listKeys=['items','results','properties','buildings','units','users','owners','tenants','contractors','managers','leases','applications','tickets','invoices','payments','expenses','reports','distributions','notifications','renewals','inspections','deposits'];
function rowsOf(data){
 if(Array.isArray(data))return data;
 if(!data||typeof data!=='object')return null;
 for(const k of listKeys)if(Array.isArray(data[k]))return data[k];
 return Object.values(data).find(Array.isArray)??null;
}
const rowId=r=>r?.id??r?.propertyId??r?.unitId??r?.invoiceId;
function display(v){
 if(v===undefined||v===null)return 'â€”';
 if(typeof v==='boolean')return v?'Yes':'No';
 if(typeof v==='object')return v.name??v.title??v.number??v.email??'View details';
 if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v))return new Date(v).toLocaleDateString();
 return String(v);
}
const labelOf=r=>r?.name??r?.propertyName??r?.unitNumber??r?.ticketNumber??r?.invoiceNumber??r?.title??r?.email??([r?.firstName,r?.lastName].filter(Boolean).join(' ')||r?.period||rowId(r));
const localDate=()=>new Date().toISOString().slice(0,7);

function Login({onLogin}){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[organization,setOrganization]=useState('leaseloop-demo'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  try{
   const body={email,password};
   if(contract.organizationField)body[contract.organizationField]=organization;
   const d=await request('/auth/login',{method:'POST',body});
   const token=d.accessToken??d.token??d.tokens?.accessToken,user=d.user??d.profile;
   if(!token||!user?.role)throw Error('Unexpected login response');
   onLogin({token,user,refreshToken:d.refreshToken??d.tokens?.refreshToken});
  }catch(err){setError(err.status===429?'Too many sign-in attempts. Wait for the sign-in limit to reset.':err.message)}
  finally{setBusy(false)}
 }
 return <main className="login-layout"><section className="login-brand">
  <div className="brand"><span className="mark">L</span> LeaseLoop</div>
  <div><span className="eyebrow">PROPERTY MANAGEMENT</span><h1>Manage every lease.<br/>Stay in control.</h1><p>One workspace for applications, leasing, rent, property maintenance and owner finances.</p></div>
  <small>LeaseLoop â€¢ Multi-role property management</small>
 </section><section className="login-side"><form className="login-form" onSubmit={submit}>
  <h2>Welcome back</h2><p>Sign in to access your workspace.</p>
  {error&&<div className="error">{error}</div>}
  {contract.organizationField&&<label>{pretty(contract.organizationField)}<input value={organization} required onChange={e=>setOrganization(e.target.value)}/></label>}
  <label>Email address<input type="email" autoComplete="username" value={email} required onChange={e=>setEmail(e.target.value)}/></label>
  <label>Password<input type="password" autoComplete="current-password" value={password} required onChange={e=>setPassword(e.target.value)}/></label>
  <button className="primary full" disabled={busy}>{busy?'Signing inâ€¦':'Sign in'}</button>
 </form></section></main>
}

function Modal({title,children,close}){
 useEffect(()=>{const handler=e=>{if(e.key==='Escape')close()};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[close]);
 return <div className="modal-backdrop" onClick={close}><section className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}><div className="modal-heading"><h2>{title}</h2><button aria-label="Close" onClick={close}>Ã—</button></div>{children}</section></div>
}
function Details({data,depth=0}){
 if(data===null||data===undefined)return <span>â€”</span>;
 if(typeof data!=='object')return <span>{display(data)}</span>;
 if(depth>4)return <p>Additional details omitted.</p>;
 if(Array.isArray(data))return data.length?<div className="detail-list">{data.map((v,i)=><div className="detail-item" key={rowId(v)??i}><Details data={v} depth={depth+1}/></div>)}</div>:<p className="muted">No records.</p>;
 return <dl className="details">{Object.entries(data).filter(([k])=>!privateKey(k)).map(([k,v])=><div key={k}><dt>{pretty(k)}</dt><dd>{v&&typeof v==='object'?<details><summary>{Array.isArray(v)?v.length+' records':'View details'}</summary><Details data={v} depth={depth+1}/></details>:display(v)}</dd></div>)}</dl>
}
function DataTable({rows,rowActions=[],onAction,onDetails,onDownload}){
 const [index,setIndex]=useState(0),[query,setQuery]=useState('');
 const filtered=useMemo(()=>rows.filter(r=>Object.entries(r??{}).filter(([k])=>!privateKey(k)).some(([,v])=>display(v).toLowerCase().includes(query.toLowerCase()))),[rows,query]);
 useEffect(()=>setIndex(0),[rows,query]);
 const keys=['name','propertyName','unitNumber','number','title','message','email','ticketNumber','invoiceNumber','period','status','priority','category','amount','netAmount','totalIncome','totalExpenses','netIncome','monthlyRent','dueDate','createdAt','isRead','occupancyRate','totalUnits'];
 const cols=keys.filter(k=>rows.some(r=>r?.[k]!==undefined)).slice(0,7);
 if(!cols.length&&rows.length)cols.push(...Object.keys(rows[0]).filter(k=>!privateKey(k)&&k!=='id'&&typeof rows[0][k]!=='object').slice(0,6));
 const size=10,pages=Math.max(1,Math.ceil(filtered.length/size)),safe=Math.min(index,pages-1);
 return <><div className="table-tools"><input aria-label="Search loaded records" placeholder="Search loaded records" value={query} onChange={e=>setQuery(e.target.value)}/><small>{filtered.length} loaded records</small></div>
  {!filtered.length?<div className="empty">No records found.</div>:<div className="table-wrap"><table><thead><tr>{cols.map(k=><th key={k}>{pretty(k)}</th>)}{onDetails&&<th>Actions</th>}</tr></thead><tbody>{filtered.slice(safe*size,safe*size+size).map((r,i)=><tr key={rowId(r)??i}>{cols.map(k=><td key={k}>{['status','priority'].includes(k)?<span className={'status status-'+String(r[k]).toLowerCase()}>{display(r[k])}</span>:display(r[k])}</td>)}{onDetails&&<td className="row-actions"><button onClick={()=>onDetails(r)}>Details</button>{onDownload&&rowId(r)&&<button onClick={()=>onDownload(r)}>PDF</button>}{rowId(r)&&rowActions.map(a=><button key={a.label} onClick={()=>onAction(a,r)}>{a.label}</button>)}</td>}</tr>)}</tbody></table></div>}
  {pages>1&&<div className="pagination"><button disabled={safe===0} onClick={()=>setIndex(safe-1)}>Previous</button><span>{safe+1} / {pages}</span><button disabled={safe+1>=pages} onClick={()=>setIndex(safe+1)}>Next</button></div>}
 </>;
}
function MetricData({data,onDetails,depth=0}){
 if(!data||typeof data!=='object')return <div className="empty">{display(data)}</div>;
 if(Array.isArray(data))return <DataTable rows={data} onDetails={onDetails}/>;
 const entries=Object.entries(data).filter(([k])=>!privateKey(k)&&!['id','organizationId','ownerId','userId'].includes(k));
 const metrics=entries.filter(([,v])=>v!==null&&typeof v!=='object');
 return <>{!!metrics.length&&<div className="metric-grid">{metrics.map(([k,v])=><div className="metric" key={k}><small>{pretty(k)}</small><strong>{display(v)}{typeof v!=='object'&&/Rate$/.test(k)&&!String(v).endsWith('%')?'%':''}</strong></div>)}</div>}
 {depth<3&&entries.filter(([,v])=>v&&typeof v==='object').map(([k,v])=><section className="panel" key={k}><h3>{pretty(k)}</h3><MetricData data={v} onDetails={onDetails} depth={depth+1}/></section>)}</>
}
function put(obj,key,value){
 const parts=key.split('.');
 let target=obj;
 for(const p of parts.slice(0,-1)){if(!target[p])target[p]={};target=target[p]}
 target[parts.at(-1)]=value;
}
function ActionForm({item,row,session,resource,close,done}){
 const [values,setValues]=useState({}),[choices,setChoices]=useState({}),[raw,setRaw]=useState('{}'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const params=[...item.path.matchAll(/:(\w+)/g)].map(m=>m[1]).filter(k=>k!=='id');
 const inputFields=[...item.fields,...params.filter(k=>!item.fields.some(f=>f.name===k)).map(name=>({name,type:'text',required:true}))];
 const initialKey=JSON.stringify(inputFields);
 useEffect(()=>{
  let active=true;
  const initial={};
  for(const f of inputFields){
   const value=f.initial;
   if(value!==undefined)initial[f.name]=value;
   else if(f.type==='month')initial[f.name]=localDate();
   else if(f.type==='boolean'&&f.literal!==true&&f.required)initial[f.name]=false;
   else if(row&&item.fromRow===f.name)initial[f.name]=rowId(row);
   else if(row&&f.name==='documentHash'&&row.documentHash)initial[f.name]=row.documentHash;
   else if(row&&item.method==='PATCH'&&!item.path.includes('/decision')&&row[f.name]!==undefined&&typeof row[f.name]!=='object'&&!['status','priority','confirmed'].includes(f.name))initial[f.name]=String(row[f.name]);
  }
  setValues(initial);
  const lookup=async f=>{
   let p=lookupPaths[f.name];
   if(f.name==='unitId'&&session.user.role==='TENANT')p=item.path==='/applications'?'/applications/available-units':'/leases';
   if(f.name==='renewalId'&&rowId(row))p='/leases/'+rowId(row)+'/renewals';
   if(f.name==='inspectionId'&&rowId(row))p='/leases/'+rowId(row)+'/inspections';
   if(!p)return;
   try{
    const d=await request(p,{token:session.token});
    const rows=rowsOf(d)??[];
    const items=rows.flatMap(r=>{
     const id=f.name==='unitId'&&p==='/leases'?r.unitId:rowId(r);
     return id?[{id,label:labelOf(r.unit??r)}]:[];
    });
    if(active)setChoices(v=>({...v,[f.name]:items}));
   }catch{/* Manual identifier entry remains available. */}
  };
  inputFields.filter(f=>/Id$/.test(f.name)).forEach(lookup);
  if(item.path.endsWith('/sign')&&rowId(row)&&!initial.documentHash){
   request('/leases/'+rowId(row),{token:session.token}).then(d=>{
    const h=d.documentHash??d.lease?.documentHash;if(active&&h)setValues(v=>({...v,documentHash:v.documentHash??h}));
   }).catch(()=>{});
  }
  return()=>{active=false};
 },[item.path,initialKey,session.token]); // input fields are derived from the contract
 const visible=inputFields.filter(f=>f.name!==item.fromRow||!rowId(row));
 function set(k,v){setValues(old=>({...old,[k]:v}));}
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  try{
   let path=item.path;
   if(rowId(row))path=path.replace(':id',encodeURIComponent(rowId(row)));
   let body=item.raw?JSON.parse(raw):{};
   if(!body||Array.isArray(body)||typeof body!=='object')throw Error('Request data must be a JSON object');
   for(const f of inputFields){
    let v=values[f.name];
    if(f.name===item.fromRow&&rowId(row))v=rowId(row);
    if(path.includes(':'+f.name)){if(!v)throw Error(pretty(f.name)+' is required');path=path.replace(':'+f.name,encodeURIComponent(v));continue}
    if(v===undefined||v===''){if(f.required&&!item.raw)throw Error(pretty(f.name)+' is required');continue}
    if(f.literal===true&&v!==true)throw Error('Explicit confirmation is required');
    if(f.type==='number'){v=Number(v);if(!Number.isFinite(v))throw Error('Invalid number')}
    if(f.type==='datetime-local')v=new Date(v).toISOString();
    if(f.type==='json')v=JSON.parse(v);
    if(f.type==='select'&&f.options?.some(x=>typeof x==='number'&&String(x)===String(v)))v=Number(v);
    put(body,f.name,v);
   }
   if(/:\w+/.test(path))throw Error('Missing record identifier');
   const d=await request(path,{token:session.token,method:item.method,...(Object.keys(body).length?{body}:{})});
   if(item.checkout){
    const value=d.checkoutUrl??d.url??d.sessionUrl??d.checkoutSession?.url;
    if(!value)throw Error('Checkout URL missing from response');
    const url=new URL(value);
    if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')throw Error('Unexpected payment URL');
    window.location.assign(url.href);return;
   }
   done();
  }catch(err){setError(err.status===429?'Request limit reached. Wait before trying again.':err.message)}
  finally{setBusy(false)}
 }
 return <Modal title={item.label} close={close}><form onSubmit={submit}>
  {item.notice&&<div className="notice">{item.notice}</div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {row&&<p className="muted">Record: {labelOf(row)}</p>}
  {visible.map((f,i)=><label key={f.name}>{pretty(f.name.split('.').join(' / '))}{!f.required&&<small className="muted">Optional</small>}
   {f.type==='boolean'?<span className="confirmation"><input type="checkbox" required={f.literal===true&&f.required} checked={values[f.name]===true} onChange={e=>set(f.name,e.target.checked)}/>{f.literal===true?'I confirm this action.':'Yes'}</span>
    :f.type==='select'?<select required={f.required} value={values[f.name]??''} onChange={e=>set(f.name,e.target.value)}><option value="">Select</option>{(f.options??[]).map(v=><option key={v} value={v}>{pretty(v)}</option>)}</select>
    :['textarea','json'].includes(f.type)?<textarea required={f.required&&!item.raw} placeholder={f.type==='json'?'Enter JSON value':undefined} value={values[f.name]??''} onChange={e=>set(f.name,e.target.value)}/>
    :<><input type={f.type} step={f.type==='number'?'any':undefined} required={f.required&&!item.raw} list={choices[f.name]?.length?'choices-'+i:undefined} value={values[f.name]??''} onChange={e=>set(f.name,e.target.value)}/>{choices[f.name]?.length>0&&<datalist id={'choices-'+i}>{choices[f.name].map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</datalist>}</>}
  </label>)}
  {item.raw&&<label>Additional request data (JSON)<textarea value={raw} onChange={e=>setRaw(e.target.value)}/><small className="muted">This validator could not be detected automatically. Consult the local API schema before submitting.</small></label>}
  {!visible.length&&!item.raw&&<p>Confirm this operation.</p>}
  <div className="form-footer"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy?'Processingâ€¦':'Confirm'}</button></div>
 </form></Modal>
}
function RecordDialog({resource,record,session,close}){
 const [data,setData]=useState(record),[error,setError]=useState('');
 const [children,setChildren]=useState({});
 useEffect(()=>{
  let active=true;
  const template=resource?.path+'/:id',id=rowId(record);
  if(id&&routeExists('GET',template)&&!(session.user.role==='OWNER'&&resource.id==='properties')){
   request(template.replace(':id',encodeURIComponent(id)),{token:session.token}).then(d=>{if(active)setData(d)}).catch(e=>{if(active)setError(e.message)});
  }
  if(resource?.id==='leases'&&id){
   for(const [label,suffix] of leaseSubresources){
    request('/leases/'+encodeURIComponent(id)+'/'+suffix,{token:session.token}).then(d=>{if(active)setChildren(v=>({...v,[label]:d}))}).catch(e=>{if(active)setChildren(v=>({...v,[label]:e.message}))});
   }
  }
  return()=>{active=false};
 },[resource?.id,session.token,record]);
 return <Modal title={labelOf(record)||'Record details'} close={close}>
  {error&&<div className="notice">{error}</div>}
  <Details data={data}/>{Object.entries(children).map(([label,value])=><details className="nested" key={label}><summary>{label}</summary><Details data={value}/></details>)}
 </Modal>
}
function SafeWorkspace({session,logout}){
 const role=session.user.role;
 const isSuperAdmin=role==='SUPER_ADMIN';

 return (
  <div className="workspace">
   <aside className="sidebar">
    <div className="brand">
     <span className="mark">L</span> LeaseLoop
    </div>
    <div className="workspace-role">
     {pretty(role)} workspace
    </div>
    <nav>
     <button className="active">Overview</button>
    </nav>
    <button className="logout" onClick={logout}>
     Sign out
    </button>
   </aside>

   <main className="main">
    <header className="topbar">
     <div>
      <div className="eyebrow">LeaseLoop Platform</div>
      <h1>{isSuperAdmin?'Super Admin Dashboard':'Account Overview'}</h1>
     </div>
    </header>

    <section className="panel">
     <h2>Welcome, {session.user.firstName??pretty(role)}</h2>
     <div className="success">
      Authentication successful
     </div>
     <div className="metric-grid">
      <div className="metric">
       <small>Account role</small>
       <strong>{pretty(role)}</strong>
      </div>
      <div className="metric">
       <small>Session status</small>
       <strong>Authenticated</strong>
      </div>
      <div className="metric">
       <small>Organization access</small>
       <strong>{session.user.organizationId?'Assigned':'Not assigned'}</strong>
      </div>
     </div>
    </section>

    <section className="panel">
     <h3>Account information</h3>
     <Details data={{
      email:session.user.email,
      role:role,
      organizationId:session.user.organizationId
     }}/>
    </section>

    <section className="panel">
     <h3>Platform access</h3>
     <p>
      {isSuperAdmin
       ? 'Platform management APIs are not currently available. Use an organization administrator account for property and financial management.'
       : 'No permitted workspace sections are available for this account.'}
     </p>
     <div className="notice">
      Organization-level access restrictions remain enabled.
     </div>
    </section>
   </main>
  </div>
 );
}

function Workspace({session,logout}){
 const role=session.user.role;
 const menu=sections.filter(s=>s.roles.includes(role)&&(!s.path||routePermitted('GET',role==='OWNER'&&s.ownerPath?s.ownerPath:s.path,role)));

 if(role==='SUPER_ADMIN'||menu.length===0){
  return <SafeWorkspace session={session} logout={logout}/>;
 }

 return <OrganizationWorkspace session={session} logout={logout}/>;
}

function OrganizationWorkspace({session,logout}){
 const role=session.user.role,token=session.token;
 const menu=sections.filter(s=>s.roles.includes(role)&&(!s.path||routePermitted('GET',role==='OWNER'&&s.ownerPath?s.ownerPath:s.path,role)));
 const [page,setPage]=useState('overview'),[data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[revision,setRevision]=useState(0),[modal,setModal]=useState(null),[serverPage,setServerPage]=useState(1),[unread,setUnread]=useState(0);
 const section=menu.find(s=>s.id===page)??menu[0];
 const endpoint=role==='OWNER'&&section.ownerPath?section.ownerPath:section.path;
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setData(null);
  const load=async()=>{
   if(page==='overview'){
    const urls=role==='OWNER'?[['Owner portfolio','/dashboard/owner']]:['ADMIN','MANAGER'].includes(role)?[['Occupancy','/analytics/occupancy'],['Rent billing','/billing/summary'],['Maintenance','/maintenance/dashboard']]:[['Maintenance','/maintenance/dashboard']];
    const results=await Promise.allSettled(urls.map(async([label,p])=>[label,await request(p,{token})]));
    return Object.fromEntries(results.map((r,i)=>r.status==='fulfilled'?r.value:[urls[i][0],{error:r.reason.message}]));
   }
   return request(endpoint+(serverPage>1?'?page='+serverPage:''),{token});
  };
  load().then(d=>{if(active)setData(d)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
  request('/notifications/unread-count',{token}).then(d=>{if(active)setUnread(d.count??0)}).catch(()=>{});
  return()=>{active=false};
 },[page,endpoint,token,revision,serverPage]);
 const actions=forSection(page,role);
 const rows=page==='overview'||page==='analytics'?null:rowsOf(data);
 const meta=data?.pagination??data?.meta??data;
 const total=Number(meta?.total??meta?.totalCount),limit=Number(meta?.limit??meta?.pageSize??rows?.length),current=Number(meta?.page??serverPage);
 const pages=Number(meta?.totalPages??(limit>0?Math.ceil(total/limit):0));
 const canPage=Number.isFinite(pages)&&pages>1&&Number.isFinite(current);
 const switchPage=id=>{setPage(id);setServerPage(1);setNotice('');setModal(null)};
 const close=()=>setModal(null);
 const done=()=>{close();setNotice('Operation completed successfully.');setRevision(r=>r+1)};
 const details=record=>setModal({record});
 async function pdf(row){
  const id=rowId(row);
  try{await download(page==='payments'?'/payments/'+id+'/receipt':'/financial-reports/'+id+'/pdf',token,(page==='payments'?'receipt-':'statement-')+(row.period??id)+'.pdf')}
  catch(e){setError(e.message)}
 }
 return <div className="workspace"><aside className="sidebar"><div className="brand"><span className="mark">L</span> LeaseLoop</div><div className="workspace-role">{pretty(role)} workspace</div><nav>{[...new Set(menu.map(s=>s.group))].map(group=><div className="nav-group" key={group}><span>{group}</span>{menu.filter(s=>s.group===group).map(s=><button key={s.id} className={s.id===page?'active':''} onClick={()=>switchPage(s.id)}><span className="nav-dot"/> {s.label}{s.id==='notifications'&&unread>0&&<span className="count">{unread}</span>}</button>)}</div>)}</nav><button className="logout" onClick={logout}>Sign out</button></aside>
 <main className="main"><header className="topbar"><div><div className="eyebrow">{pretty(role)} workspace</div><h1>{section.label}</h1></div><div className="profile"><span className="avatar">{(session.user.firstName??session.user.name??role).slice(0,1).toUpperCase()}</span><div><strong>{session.user.firstName??session.user.name??pretty(role)}</strong><small>{pretty(role)}</small></div></div></header>
 {error&&<div className="error" role="alert">{error}</div>}{notice&&<div className="success" role="status">{notice}</div>}
 <div className="toolbar"><div className="toolbar-actions">{actions.filter(a=>!isRowAction(a)).map(a=><button className="primary" key={a.label} onClick={()=>setModal({item:a})}>{a.label}</button>)}</div><button onClick={()=>setRevision(r=>r+1)}>Refresh</button></div>
 {loading?<div className="empty">Loading workspaceâ€¦</div>:rows?<section className="panel"><DataTable rows={rows} rowActions={actions.filter(isRowAction)} onAction={(item,record)=>setModal({item,record})} onDetails={details} onDownload={['reports','payments'].includes(page)?pdf:null}/>{canPage&&<div className="pagination"><button disabled={current<=1} onClick={()=>setServerPage(current-1)}>Previous API page</button><span>Page {current} / {pages} â€¢ {total} total</span><button disabled={current>=pages} onClick={()=>setServerPage(current+1)}>Next API page</button></div>}</section>:error?<div className="empty">Unable to load this section.</div>:<MetricData data={data} onDetails={details}/>}
 {modal?.item&&<ActionForm key={modal.item.label+rowId(modal.record)} item={modal.item} row={modal.record} session={session} resource={section} close={close} done={done}/>}
 {modal?.record&&!modal.item&&<RecordDialog resource={section} record={modal.record} session={session} close={close}/>}
 </main></div>
}
export default function App(){
 const [session,setSession]=useState(getSession);
 function login(s){sessionStorage.setItem(SESSION,JSON.stringify(s));setSession(s)}
 async function logout(){
  const old=session;sessionStorage.removeItem(SESSION);setSession(null);
  if(old?.refreshToken){
   try{await request('/auth/logout',{method:'POST',token:old.token,body:{refreshToken:old.refreshToken}})}catch{/* Local session already cleared. */}
  }
 }
 return session?.token&&session?.user?.role?<Workspace session={session} logout={logout}/>:<Login onLogin={login}/>;
}
