import contract from './workflow-contract.json';

const staff=['ADMIN','MANAGER'], admin=['ADMIN'], tenant=['TENANT'], owners=['OWNER'], contractors=['CONTRACTOR'];
const all=[...staff,...tenant,...owners,...contractors];
const role=(...groups)=>[...new Set(groups.flat())];

const nav=(id,label,path,roles,group='Operations',opts={})=>({id,label,path,roles,group,...opts});
export const sections=[
 nav('overview','Overview',null,all,'Workspace'),
 nav('properties','Properties','/properties',role(staff,owners),'Portfolio',{ownerPath:'/analytics/occupancy'}),
 nav('buildings','Buildings','/buildings',staff,'Portfolio'),
 nav('units','Units','/units',staff,'Portfolio'),
 nav('owners','Property owners','/owners',admin,'Portfolio'),
 nav('tenants','Tenants','/tenants',staff,'Portfolio'),
 nav('contractors','Contractors','/contractors',staff,'Portfolio'),
 nav('managers','Managers','/users/managers',admin,'Portfolio'),
 nav('available','Available units','/applications/available-units',tenant,'Leasing'),
 nav('applications','Applications','/applications',role(staff,tenant),'Leasing'),
 nav('leases','Leases','/leases',role(staff,tenant),'Leasing'),
 nav('billing','Rent invoices','/billing/invoices',role(staff,tenant),'Finance'),
 nav('payments','Payments & receipts','/payments',role(staff,tenant),'Finance'),
 nav('maintenance','Maintenance','/maintenance',role(staff,tenant,contractors),'Operations'),
 nav('contractorInvoices','Contractor invoices','/maintenance-invoices',role(staff,contractors),'Operations'),
 nav('expenses','Expenses','/expenses',role(staff,owners),'Finance'),
 nav('reports','Financial statements','/financial-reports',role(staff,owners),'Finance'),
 nav('distributions','Distributions','/distributions',role(admin,owners),'Finance'),
 nav('analytics','Occupancy analytics','/analytics/occupancy',role(staff,owners),'Workspace'),
 nav('notifications','Notifications','/notifications',all,'Workspace')
];
const routeExists=(method,path)=>contract.routes.some(r=>r.method===method&&r.path===path);
export {routeExists};
export const routePermitted=(method,path,role)=>routeExists(method,path)&&(!contract.access?.[method+' '+path]||contract.access[method+' '+path].includes(role));
const fields=(...names)=>names.map(name=>({name,type:/amount|rent|cost|fee|deductions/i.test(name)?'number':name==='confirmed'?'boolean':'text',required:true,...(name==='confirmed'?{literal:true}:{})}));
const make=(label,method,path,roles,fallback=[],opts={})=>{
 const schema=contract.validators[method+' '+path];
 return {label,method,path,roles,fields:schema?.known?schema.fields:fallback,raw:!schema?.known, ...opts};
};
const a=make;
const manual={notice:'This records a manual settlement in LeaseLoop. It does not send money.'};
export const actions={
 properties:[a('Add property','POST','/properties',admin),a('Edit property','PATCH','/properties/:id',staff)],
 buildings:[a('Add building','POST','/buildings',admin)],
 units:[a('Add unit','POST','/units',admin),a('Edit unit','PATCH','/units/:id',staff)],
 owners:[a('Add owner','POST','/owners',admin)],
 tenants:[a('Add tenant','POST','/tenants',admin)],
 contractors:[a('Add contractor','POST','/contractors',admin)],
 available:[a('Apply for unit','POST','/applications',tenant,fields('unitId'),{fromRow:'unitId'})],
 applications:[
 a('Submit application','POST','/applications',tenant,fields('unitId')),
 a('Record credit consent','POST','/applications/:id/credit-consent',tenant),
 a('Record simulated credit result','POST','/applications/:id/credit-result',staff,[],{notice:'Demo simulation only. No external credit bureau is contacted.'}),
 a('Review application','PATCH','/applications/:id/review',staff)],
 leases:[
 a('Create lease','POST','/leases',staff),
 a('Sign lease','POST','/leases/:id/sign',role(staff,tenant),[],{notice:'Review the lease terms and confirm your own consent. Demo e-signature only.'}),
 a('Activate lease','POST','/leases/:id/activate',staff),
 a('Propose renewal','POST','/leases/:id/renewals',staff,fields('newStartDate','newEndDate','newRent')),
 a('Respond to renewal','PATCH','/leases/:id/renewals/:renewalId/decision',tenant),
 a('Activate renewal','POST','/leases/:id/renewals/:renewalId/activate',staff),
 a('Schedule inspection','POST','/leases/:id/inspections',staff),
 a('Complete inspection','PATCH','/leases/:id/inspections/:inspectionId/complete',staff),
 a('Record deposit receipt','POST','/leases/:id/deposits/receive',staff,fields('confirmed'),manual),
 a('Settle move-out','POST','/leases/:id/move-out',staff,fields('confirmed'),manual)],
 billing:[
 a('Generate invoice','POST','/billing/generate',admin),
 a('Generate monthly invoices','POST','/billing/generate-monthly',admin),
 a('Apply late fees','POST','/billing/apply-late-fees',admin),
 a('Pay rent (Stripe test)','POST','/payments/checkout',tenant,fields('invoiceId'),{fromRow:'invoiceId',checkout:true})],
 maintenance:[
 a('New maintenance request','POST','/maintenance',tenant),
 a('Assign contractor','PATCH','/maintenance/:id/assign',staff),
 a('Change priority','PATCH','/maintenance/:id/priority',staff),
 a('Change status','PATCH','/maintenance/:id/status',role(staff,contractors)),
 a('Add update','POST','/maintenance/:id/updates',role(staff,tenant,contractors))],
 contractorInvoices:[
 a('Submit invoice','POST','/maintenance-invoices',contractors),
 a('Approve','PATCH','/maintenance-invoices/:id/approve',staff),
 a('Reject','PATCH','/maintenance-invoices/:id/reject',staff),
 a('Record manual payment','POST','/maintenance-invoices/:id/pay',staff,fields('confirmed'),manual)],
 expenses:[a('Add expense','POST','/expenses',staff)],
 reports:[a('Generate statement','POST','/financial-reports/generate',staff)],
 distributions:[
 a('Generate distribution','POST','/distributions/generate',admin),
 a('Approve','PATCH','/distributions/:id/approve',admin),
 a('Record manual payout','POST','/distributions/:id/pay',admin,fields('confirmed'),manual)],
 notifications:[
 a('Mark all as read','PATCH','/notifications/read-all',all),
 a('Mark as read','PATCH','/notifications/:id/read',all)]
};
export const forSection=(id,userRole)=>(actions[id]??[]).filter(x=>x.roles.includes(userRole)&&routePermitted(x.method,x.path,userRole));
export const isRowAction=a=>a.path.includes('/:id')||!!a.fromRow;
export const lookupPaths={
 ownerId:'/owners',managerId:'/users/managers',propertyId:'/properties',
 buildingId:'/buildings',unitId:'/units',tenantId:'/tenants',
 contractorId:'/contractors',leaseId:'/leases',invoiceId:'/billing/invoices',
 ticketId:'/maintenance',applicationId:'/applications'
};
export const leaseSubresources=[
 ['Renewals','renewals'],['Inspections','inspections'],['Deposits','deposits']
];
export default contract;
