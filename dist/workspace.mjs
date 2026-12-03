// Audience, campaigns and original image bytes stay in this browser, never tokens.
export const freshCampaign = (name = 'Untitled campaign') => ({id:crypto.randomUUID(),name,csv:null,audience:[],sample:false,fileName:'',step:0,template:{subject:'Hello {{volunteer_name}}',body:'Hello {{volunteer_name}}',format:'text'},fields:{content1:'',content2:'',content3:''},blocks:[],deliveries:[]});
export function duplicateCampaign(campaign) {
 const copy=structuredClone(campaign); copy.id=crypto.randomUUID();copy.name+=' (copy)';
 // A duplicate keeps history: making a copy must never silently permit a resend.
 copy.deliveryCampaignId=campaign.deliveryCampaignId||campaign.id;
 return copy;
}
export function personalize(defaults,recipient){
 return {...defaults,...Object.fromEntries(Object.entries(recipient).filter(([,v])=>String(v??'').trim()!==''))};
}
export function mergeWorkspace(previous,next){
 if(!previous)return next;
 const campaigns=new Map(previous.campaigns.map(c=>[c.id,c]));
 for(const c of next.campaigns){
  const prior=campaigns.get(c.id);const history=new Map(prior?.deliveries||[]);
  for(const [key,record] of c.deliveries||[]){const existing=history.get(key);if(!existing||existing.status==='Unconfirmed')history.set(key,record);}
  campaigns.set(c.id,{...c,deliveries:[...history]});
 }
 const assets=new Map(previous.assets.map(a=>[a.id,a]));for(const a of next.assets)assets.set(a.id,a);
 return {...next,campaigns:[...campaigns.values()],assets:[...assets.values()]};
}
export function openWorkspace(factory=globalThis.indexedDB){
 return new Promise((resolve,reject)=>{
  if(!factory)return reject(Error('IndexedDB is unavailable. Enable browser storage before editing or sending.'));
  const request=factory.open('letterly-workspace',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('workspace');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>resolve({
   read:()=>new Promise((yes,no)=>{const r=request.result.transaction('workspace').objectStore('workspace').get('current');r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);}),
   write:value=>new Promise((yes,no)=>{const tx=request.result.transaction('workspace','readwrite'),os=tx.objectStore('workspace'),r=os.get('current');r.onsuccess=()=>os.put(mergeWorkspace(r.result,structuredClone(value)),'current');tx.oncomplete=()=>yes();tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error||Error('Storage transaction aborted'));})
  });
 });
}
