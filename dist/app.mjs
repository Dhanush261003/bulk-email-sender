import {parseCSV, buildAudience, inferColumns, mergeTemplate, missingFields} from './core.mjs';
import {renderMessage,previewDocument} from './template.mjs';
import {connectMicrosoft,restoreMicrosoft,clearMicrosoftSession,sendEmail,providerNames} from './providers.mjs';
import {freshCampaign,duplicateCampaign,personalize,openWorkspace} from './workspace.mjs';
import {blocksHTML,referencedAssets,previewAssets,importEmbeddedImages} from './editor.mjs';
import {mountStudio} from './studio.mjs';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function readSaved(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { toast('Browser storage is unavailable. Your changes will last for this session.'); return false; } }
const defaultTemplate = {name:'A heartfelt thank you',subject:$('subject').value,body:$('body').value,format:'text'};
let templates = readSaved('letterly-templates', [defaultTemplate]);
if (!Array.isArray(templates)) templates = [defaultTemplate];
let csv = parseCSV('Volunteer Name,Location of the event happend,Event name,gmail\nAlex Morgan,Chennai,Beach Cleanup,alex.morgan@example.com\nPriya Sharma,Coimbatore,Tree Planting,priya.sharma@example.com\nJames Wilson,Madurai,Food Distribution,james.wilson@example.com\nSofia Chen,Chennai,Beach Cleanup,sofia.chen@example.com\nNoah Williams,Salem,Community Outreach,noah.williams@example.com');
let audience = buildAudience(csv,'volunteer_name','gmail'), sample = true, fileName = '', currentStep = 0;
let insertionTarget='body';
let activeProvider='gmail', sending=false, stop=false, toastTimer, connecting=false;
const sessions={gmail:null,microsoft:null};
const activeSession=()=>sessions[activeProvider];
const deliveries = new Map();
let store, campaigns=[],assets=[],campaign,saveQueue=Promise.resolve(),storageError='',backend=false;
let editorMode='source',blocks=[],fields={content1:'',content2:'',content3:''};
function mergedData(person){return personalize(fields,person?.data||{});}
function snapshot(){
 if(!campaign)return;
 Object.assign(campaign,{csv,audience,sample,fileName,step:currentStep,provider:activeProvider,previewRecipient:$('preview-recipient').value,template:currentTemplate(),fields,blocks,editorMode,deliveries:[...deliveries],mapping:Object.fromEntries(['name','email','event','location'].map(k=>[k,$(k+'-column').value]))});
}
function persist(){
 snapshot();if(!store){storageError='Browser storage is unavailable. Sending is blocked.';return Promise.resolve(false);}
 const value=structuredClone({campaigns,assets,activeId:campaign.id});
 saveQueue=saveQueue.catch(()=>{}).then(()=>store.write(value)).then(()=>{storageError='';$('storage-status').textContent='Saved in this browser · not shared or backed up';return true;},()=>{storageError='Could not save changes. Free browser storage before sending.';$('storage-status').textContent=storageError;return false;});
 return saveQueue;
}
function loadCampaign(c){
 campaign=c;csv=c.csv;audience=c.audience;sample=c.sample;fileName=c.fileName;fields=c.fields||{content1:'',content2:'',content3:''};blocks=c.blocks||[];editorMode=c.editorMode||'source';
 if(['gmail','microsoft'].includes(c.provider))activeProvider=c.provider;
 deliveries.clear();for(const [key,value] of c.deliveries||[])deliveries.set(key,value);
 $('subject').value=c.template.subject;$('body').value=c.template.body;$('template-format').value=c.template.format;
 for(const key of ['name','email','event','location']){const el=$(key+'-column');el.innerHTML=(['event','location'].includes(key)?'<option value="">Not included</option>':'')+(csv?.headers||[]).map(h=>`<option value="${esc(h)}">${esc(h)}</option>`).join('');el.value=c.mapping?.[key]||inferColumns(csv?.headers||[])[key]||'';}
 $('mapping').hidden=!csv||sample;$('consent').checked=false;$('send-status').hidden=true;
 renderAudience();if(c.previewRecipient!==undefined)$('preview-recipient').value=c.previewRecipient;renderPreview();goStep(c.step||0);studio?.render();updateConnection();
}
let studio;
$('client-id').value = readSaved('letterly-client-id','');
$('origin-label').textContent = location.origin;
$('microsoft-client-id').value=readSaved('letterly-microsoft-client-id','');
$('microsoft-tenant').value=readSaved('letterly-microsoft-tenant','organizations');
$('microsoft-redirect').textContent=location.origin+'/auth.html';
function toast(message) { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>{$('toast').hidden=true;},6500); }
function readyPeople() { return audience.filter(p=>p.status==='Ready'); }
function currentTemplate() { return {subject:$('subject').value,body:$('body').value,format:$('template-format').value}; }
function renderEmailPreview(textId,iframeId,template,data){
 const html=template.format==='html', body=renderMessage(template,data);
 $(textId).hidden=html;$(iframeId).hidden=!html;
 if(html){$(textId).textContent='';$(iframeId).srcdoc=previewDocument(previewAssets(body,assets));}
 else{$(iframeId).srcdoc='';$(textId).textContent=body;}
}
function personalizationIssues() {
 const t = currentTemplate(); const combined=t.subject+'\n'+t.body;
 if (!t.subject.trim() || !t.body.trim()) return 'Add an email subject and message before continuing.';
 if (/[\r\n]/.test(t.subject)) return 'The subject must fit on one line.';
 try{const images=t.format==='html'?referencedAssets(t.body,assets):[];if(t.body.length+JSON.stringify(images).length>2500000)return 'Email is too large. Reduce the image sizes or number of images (2.5 MB payload limit).';}catch(e){return e.message;}
 if(t.format==='html'&&/\bsrc\s*=\s*["'](?:data:|blob:|file:)/i.test(t.body))return 'Use the image library for embedded images, or a public HTTPS image URL. Local/data URLs cannot be sent reliably.';
 if(t.format==='html'){const doc=new window.DOMParser().parseFromString(t.body,'text/html');for(const image of doc.querySelectorAll('img')){const src=image.getAttribute('src')||'';if(!/^(https:|cid:|{{)/i.test(src))return 'An image uses a relative, insecure or missing URL. Use the image library or a public HTTPS URL.';}}
 for(const p of readyPeople()) { const data=mergedData(p), missing=missingFields(combined,data); if(missing.length) return 'Missing values for '+missing.map(k=>'{{'+k+'}}').join(', ')+' in '+p.name+'’s row. Update the template or CSV.';if(/[\r\n]/.test(mergeTemplate(t.subject,data)))return 'A personalized subject contains a line break. Correct the CSV or field value.'; }
 return '';
}
function renderAudience() {
 const ready=readyPeople().length;
 $('audience-count').textContent=audience.length;
 $('ready-count').textContent=ready+' ready';
 $('file-label').textContent=sample?'Sample audience · replace with your CSV':fileName || 'No file uploaded';
 $('table-footer-text').textContent=sample?'Showing 5 sample recipients':`${audience.length} rows · ${ready} ready · ${audience.length-ready} excluded`;
 $('audience-body').innerHTML=audience.length?audience.map((p,i)=>`<tr><td class="check-cell"><span class="static-check">${p.status==='Ready'?'✓':'–'}</span></td><td class="name-cell"><span class="avatar avatar-${i%5}">${esc(p.name.split(/\s+/).map(s=>s[0]).slice(0,2).join(''))}</span>${esc(p.name||'No name')}</td><td>${esc(p.data.event_name||'—')}</td><td>${esc(p.data.event_location||'—')}</td><td>${esc(p.email||'No email')}</td><td><span class="status-badge ${p.status==='Ready'?'':'issue'}">${esc((p.status==='Ready'?deliveries.get(p.email.toLowerCase())?.status:null)||p.status)}</span></td></tr>`).join(''):'<tr><td colspan="6" class="empty-state">Your people belong here. Upload a CSV to get started.</td></tr>';
 $('preview-recipient').innerHTML=readyPeople().map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
 $('audience-check').textContent=!sample&&ready?'✓':'';
 document.querySelectorAll('#audience-body .status-badge').forEach(el=>{if(['Failed','Unconfirmed'].includes(el.textContent))el.classList.add('issue');});
 renderFieldButtons();renderPreview();renderHistory();
}
function renderHistory(){
 if(!$('delivery-history'))return;
 $('delivery-history').innerHTML=deliveries.size?`<h3>Saved delivery history · ${deliveries.size} attempts</h3><p>Unconfirmed means the provider may have accepted the message. Check your Sent folder. Every attempted address remains blocked, including failed attempts and recipients removed from the CSV.</p><div class="table-scroll"><table><thead><tr><th>Recipient</th><th>Status</th><th>Attempted</th><th>Details</th></tr></thead><tbody>${[...deliveries].map(([email,d])=>`<tr><td>${esc(email)}</td><td>${esc(d.status)}</td><td>${esc(d.attemptedAt||'Previously recorded')}</td><td>${esc(d.detail||'')}</td></tr>`).join('')}</tbody></table></div>`:'<p>No delivery attempts in this campaign yet.</p>';
}
function renderFieldButtons(){
 const common=[['volunteer_name','Volunteer name'],['event_name','Event name'],['event_location','Event location'],['email','Email']];
 const known=new Set(common.map(([key])=>key));
 const extra=[...new Set([...(csv?.headers||[]),...Object.keys(fields)])].filter(key=>!known.has(key)&&key!=='name'&&key!=='gmail').map(key=>[key,key.replace(/_/g,' ')]);
 $('merge-fields').innerHTML=[...common,...extra].map(([key,label])=>`<button class="chip" data-insert="${esc(key)}" title="{{${esc(key)}}}">+ ${esc(label)}</button>`).join('');
}
function renderPreview() {
 const person=readyPeople().find(p=>String(p.id)===$('preview-recipient').value)||readyPeople()[0];
 const t=currentTemplate(), data=person?mergedData(person):personalize(fields,{name:'Your recipient',email:'recipient@example.com'});
 $('preview-to').textContent=person?.email||'recipient@example.com';
 $('preview-subject').textContent=mergeTemplate(t.subject,data);
 renderEmailPreview('preview-body','preview-html',t,data);
 const warning=personalizationIssues(); $('template-warning').hidden=!warning; $('template-warning').textContent=warning;
}
function showView(view) {
 if(sending) return;
 for(const name of ['campaign','templates','settings']) $(name+'-view').hidden=name!==view;
 document.querySelectorAll('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===view));
 $('breadcrumb').textContent={campaign:'Mail merge',templates:'My templates',settings:'Email accounts'}[view];
 if(view==='templates') renderTemplates();
 if(view==='settings') updateConnection();
}
function goStep(step) {
 if(sending)return;
 currentStep=step; showView('campaign');
 document.querySelectorAll('.step-panel').forEach((p,i)=>p.hidden=i!==step);
 document.querySelectorAll('.step').forEach((b,i)=>{b.classList.toggle('active',i===step);b.setAttribute('aria-selected',i===step?'true':'false');});
 if(step===1)renderPreview(); if(step===2)renderReview();
 if(store)persist();
}
function updateConnection() {
 for(const provider of ['gmail','microsoft'])if(sessions[provider]&&!sessions[provider].server&&Date.now()>=sessions[provider].tokenExpiry)sessions[provider]=null;
 const session=activeSession();
 $('connection-label').textContent=session?providerNames[activeProvider]+' connected':'Connect email';
 $('settings-connection').textContent=sessions.gmail?'Connected as '+sessions.gmail.sender:'Not connected';
 $('microsoft-connection').textContent=sessions.microsoft?'Connected as '+sessions.microsoft.sender:'Not connected';
 $('disconnect-gmail').hidden=!sessions.gmail;
 $('disconnect-microsoft').hidden=!sessions.microsoft;
 $('review-sender').textContent=session?session.sender:'No '+providerNames[activeProvider]+' account connected';
 $('review-connect').hidden=!!session;
 $('connect-gmail').textContent=sessions.gmail?'Reconnect Gmail':'Save & connect Gmail';
 $('connect-microsoft').textContent=sessions.microsoft?'Reconnect Microsoft':'Save & connect Microsoft';
 $('sender-provider').value=activeProvider;
 if(currentStep===2)renderReview();
}
function renderReview() {
 renderHistory();
 const people=readyPeople(), t=currentTemplate(), first=people[0];
 $('review-count').textContent=people.length+' recipients'+(sample?' (sample)':'');
 $('review-subject').textContent=t.subject;
 $('review-to').textContent=first?first.name+' · '+first.email:'No recipients yet';
 renderEmailPreview('review-body','review-html',t,first?mergedData(first):personalize(fields,{name:'Your recipient',email:'recipient@example.com'}));
 const warning=sample?'You’re viewing sample data. Upload your own CSV before sending.':!people.length?'Upload a CSV with at least one valid name and email address.':personalizationIssues();
 $('review-warning').textContent=warning; $('review-warning').hidden=!warning;
 $('send-campaign').disabled=!!warning||!!storageError||!store||!activeSession()||(!activeSession()?.server&&Date.now()>=activeSession()?.tokenExpiry)||!$('consent').checked||sending;
}
function download(name,text,type='text/csv;charset=utf-8') {
 const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importCSV(file) {
 if(!file)return;
 try{
 if(file.size>2*1024*1024)throw Error('Choose a CSV smaller than 2 MB.');
 const parsed=parseCSV(await file.text());
 csv=parsed; fileName=file.name;sample=false;$('consent').checked=false;
 const detected=inferColumns(csv.headers),nameKey=detected.name,emailKey=detected.email;
 for(const id of ['name-column','email-column','event-column','location-column'])$(id).innerHTML=(id==='event-column'||id==='location-column'?'<option value="">Not included</option>':'')+csv.headers.map(h=>`<option value="${esc(h)}">${esc(h)}</option>`).join('');
 $('event-column').value=detected.event;$('location-column').value=detected.location;
 $('name-column').value=nameKey;$('email-column').value=emailKey;$('mapping').hidden=false;
 remap();toast(`${csv.rows.length} rows imported. Review the column mapping and excluded recipients.`);
 }catch(e){toast(e.message);}finally{$('csv-file').value='';}
}
function remap(){audience=buildAudience(csv,$('name-column').value,$('email-column').value,$('event-column').value,$('location-column').value);$('consent').checked=false;renderAudience();persist();}
function renderTemplates(){
 $('templates-list').innerHTML=templates.length?templates.map((t,i)=>`<article class="template-tile"><span class="template-symbol">▤</span><h3>${esc(t.name)}</h3><p>${esc(t.format==='html'?'HTML email template · use to preview':t.body)}</p><div class="action-group"><button class="button secondary" data-use="${i}">Use template</button><button class="text-button" data-delete="${i}">Delete</button></div></article>`).join(''):'<div class="empty-state">Write a message in the template editor, then choose “Save template”.</div>';
}
async function connectGmail(){
 if(backend)return connectServer('gmail');
 const clientId=$('client-id').value.trim();
 if(!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)){toast('Paste a Google Web application OAuth client ID to connect.');return;}
 if(!window.google?.accounts?.oauth2){toast('Google sign-in has not loaded. Check your connection and allow accounts.google.com, then try again.');return;}
 save('letterly-client-id',clientId);
 try{
 const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email',error_callback:()=>toast('Sign-in was closed or blocked. Allow pop-ups and try again.'),callback:async response=>{
 if(response.error){toast('Google connection failed: '+response.error);return;}
 try{
 if(!google.accounts.oauth2.hasGrantedAllScopes(response,'https://www.googleapis.com/auth/gmail.send','https://www.googleapis.com/auth/userinfo.email'))throw Error('Please allow Gmail sending and email address access to continue.');
 const res=await fetch('https://www.googleapis.com/oauth2/v2/userinfo',{headers:{Authorization:'Bearer '+response.access_token}});
 const profile=await res.json();if(!res.ok||!profile.email)throw Error('Could not identify the connected Gmail account. Please reconnect.');
 sessions.gmail={accessToken:response.access_token,tokenExpiry:Date.now()+Number(response.expires_in)*1000-30000,sender:profile.email};activeProvider='gmail';$('consent').checked=false;
 updateConnection();persist();toast('Gmail connected as '+profile.email+'. Choose your sender in Review & send.');
 }catch(e){sessions.gmail=null;updateConnection();toast(e.message);}
 }});client.requestAccessToken({prompt:'consent'});
 }catch(e){toast('Could not start Google sign-in. Check your client ID and authorized origin.');}
}
async function connectMicrosoftAccount(){
 if(backend)return connectServer('microsoft');
 if(connecting||sending)return;
 connecting=true;$('connect-microsoft').disabled=true;
 const clientId=$('microsoft-client-id').value.trim(),tenant=$('microsoft-tenant').value.trim()||'organizations';
 try{
 const session=await connectMicrosoft(clientId,tenant,location.origin);
 sessions.microsoft=session;activeProvider='microsoft';$('consent').checked=false;
 save('letterly-microsoft-client-id',clientId);save('letterly-microsoft-tenant',tenant);
 updateConnection();persist();toast('Microsoft 365 connected as '+session.sender+'. Choose your sender in Review & send.');
 }catch(e){toast('Microsoft sign-in failed: '+(e.errorMessage||e.message||'Check your app registration and organization consent.'));}
 finally{connecting=false;$('connect-microsoft').disabled=false;}
}
async function sendCampaign(){
 if(!globalThis.navigator?.locks){toast('This browser cannot lock campaigns safely. Use a current browser with Web Locks support.');return;}
 return navigator.locks.request('letterly-send',{ifAvailable:true},async lock=>{
 if(!lock){toast('A campaign is being sent in another tab. Wait for it to finish.');return;}
 try{return await sendLockedCampaign();}catch(e){toast(e.message||'Sending paused. Check your saved report.');sending=false;document.body.classList.remove('sending');$('sender-provider').disabled=false;$('stop-send').hidden=true;updateConnection();}
 });
}
async function sendLockedCampaign(){
 if(!await persist())throw Error(storageError||'Could not save campaign.');
 // Merge attempts saved by another tab before starting; never overwrite or replay them.
 const latest=await store.read();const related=latest?.campaigns?.filter(c=>(c.deliveryCampaignId||c.id)===(campaign.deliveryCampaignId||campaign.id))||[];
 for(const previous of related)for(const [key,value] of previous.deliveries||[])if(!deliveries.has(key)||deliveries.get(key).status==='Unconfirmed')deliveries.set(key,value);
 if(activeProvider==='microsoft'&&!backend){try{sessions.microsoft=await restoreMicrosoft($('microsoft-client-id').value,$('microsoft-tenant').value,location.origin);}catch{sessions.microsoft=null;}}
 if(backend){const status=await api('status');Object.assign(sessions,status.sessions);}
 const warning=personalizationIssues(), session=activeSession(), provider=activeProvider;
 if(sending||sample||warning||!$('consent').checked||!session||(!session.server&&Date.now()>=session.tokenExpiry)){toast(warning||'Connect an email account, upload your audience, and review your campaign first.');updateConnection();return;}
 if(backend){const history=await api('history',provider,{campaign:campaign.deliveryCampaignId||campaign.id});for(const row of history)deliveries.set(row.recipient,{status:row.result.accepted?'Sent':row.result.uncertain?'Unconfirmed':'Failed',detail:row.result.detail||'Provider accepted the message.',provider:providerNames[provider],sender:session.sender});await persist();}
 const recipients=readyPeople().filter(p=>!deliveries.has(p.email.toLowerCase()));
 if(!recipients.length){toast('Every recipient already has a delivery result. Export the report before starting another campaign.');return;}
 const t=currentTemplate();sending=true;stop=false;document.body.classList.add('sending');for(const el of document.querySelectorAll('#panel-0,#panel-1,#campaign-view > .studio-card'))el.inert=true;$('sender-provider').disabled=true;$('send-status').hidden=false;$('stop-send').hidden=false;$('stop-send').textContent='Stop after current email';$('send-progress').max=recipients.length;$('send-progress').value=0;renderReview();
 try{
 for(let i=0;i<recipients.length;i++){
 if(stop)break;
 const p=recipients[i],key=p.email.toLowerCase();
 if(!session.server&&Date.now()>=session.tokenExpiry){if(provider==='microsoft'){try{Object.assign(session,await restoreMicrosoft($('microsoft-client-id').value,$('microsoft-tenant').value,location.origin));}catch{stop=true;toast('Microsoft requires another sign-in.');break;}}else{stop=true;toast('Your Google session expired. Reconnect to continue.');break;}}
 $('send-progress-label').textContent=`Sending ${i+1} of ${recipients.length}`;$('send-detail').textContent='Personalizing for '+p.name+'…';
 // Build before recording an attempt. Never automatically replay a network request.
 const data=mergedData(p),body=renderMessage(t,data);
 const message={to:p.email,subject:mergeTemplate(t.subject,data),body,format:t.format,attachments:t.format==='html'?referencedAssets(body,assets):[]};
 deliveries.set(key,{status:'Unconfirmed',detail:'Request started; check Sent before retrying.',provider:providerNames[provider],sender:session.sender});
 const record=deliveries.get(key);
 record.name=p.name;record.attemptedAt=new Date().toISOString();if(!await persist()){stop=true;throw Error('Could not persist delivery attempt. No email was sent.');}
 try{
 const result=session.server?await api('send',provider,{campaign:campaign.deliveryCampaignId||campaign.id,message}):await sendEmail(provider,session.accessToken,message);
 if(result.accepted){Object.assign(record,{status:'Sent',detail:providerNames[provider]+' accepted this message; inbox delivery is not confirmed.',messageId:result.messageId});}
 else{
 stop=true;
 Object.assign(record,{status:result.uncertain?'Unconfirmed':'Failed',detail:result.detail+(result.retryAfter?' Retry-After: '+result.retryAfter+' seconds.':'')});
 toast(providerNames[provider]+' paused this campaign: '+record.detail);
 if(result.status===401)sessions[provider]=null;
 }
 }catch(e){stop=true;toast('Delivery is unconfirmed. Check your Sent folder and export the report before retrying.');}
 if(!await persist())stop=true;
 $('send-progress').value=i+1;
 if(!stop&&i<recipients.length-1)await new Promise(r=>setTimeout(r,provider==='microsoft'?2200:1000));
 }
 }finally{
 sending=false;document.body.classList.remove('sending');for(const el of document.querySelectorAll('#panel-0,#panel-1,#campaign-view > .studio-card'))el.inert=false;$('sender-provider').disabled=false;$('stop-send').hidden=true;
 $('send-progress-label').textContent=stop?'Campaign paused':'Campaign finished';
 const totalSent=[...deliveries.values()].filter(d=>d.status==='Sent').length;
 $('send-detail').textContent=`${totalSent} accepted by your email provider. ${readyPeople().filter(p=>!deliveries.has(p.email.toLowerCase())).length} not attempted. Export the delivery report for details.`;
 $('consent').checked=false;renderAudience();updateConnection();
 }
}
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.nav)));
document.querySelectorAll('[data-step]').forEach(b=>b.addEventListener('click',()=>goStep(Number(b.dataset.step))));
$('to-template').onclick=()=>goStep(1);
$('to-review').onclick=()=>{const issue=personalizationIssues();if(issue){toast(issue);return;}goStep(2);};
$('download-sample').onclick=()=>download('volunteer-sample.csv','Volunteer Name,Location of the event happend,Event name,gmail\nPriya Sharma,Chennai,Beach Cleanup,priya@example.com\nArun Kumar,Coimbatore,Tree Planting,arun@example.com\n');
$('drop-zone').onclick=()=>$('csv-file').click();
$('drop-zone').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('csv-file').click();}};
$('csv-file').onchange=e=>importCSV(e.target.files[0]);
for(const event of ['dragenter','dragover'])$('drop-zone').addEventListener(event,e=>{e.preventDefault();$('drop-zone').classList.add('dragging');});
for(const event of ['dragleave','drop'])$('drop-zone').addEventListener(event,e=>{e.preventDefault();$('drop-zone').classList.remove('dragging');if(event==='drop')importCSV(e.dataTransfer.files[0]);});
for(const id of ['name-column','email-column','event-column','location-column'])$(id).onchange=remap;
$('clear-audience').onclick=()=>{audience=[];csv=null;sample=false;fileName='';$('mapping').hidden=true;$('consent').checked=false;renderAudience();persist();};
$('preview-recipient').onchange=()=>{renderPreview();persist();};
for(const id of ['subject','body'])$(id).oninput=()=>{$('consent').checked=false;renderPreview();};
for(const id of ['subject','body'])$(id).addEventListener('focus',()=>{insertionTarget=id;});
$('merge-fields').onclick=e=>{
 const button=e.target.closest('[data-insert]');if(!button)return;
 if(editorMode==='visual'&&insertionTarget!=='subject'){studio.insert(button.dataset.insert);return;}
 const field=$(insertionTarget);field.setRangeText('{{'+button.dataset.insert+'}}',field.selectionStart,field.selectionEnd,'end');field.focus();$('consent').checked=false;renderPreview();
 persist();
};
$('upload-template-label').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('template-file').click();}};
$('template-format').onchange=()=>{editorMode='source';studio.render();$('consent').checked=false;renderPreview();persist();};
$('template-file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
 if(file.size>3000000)throw Error('Choose a template smaller than 3 MB.');
 if(!/\.(html?|txt)$/i.test(file.name))throw Error('Upload an .html, .htm, or .txt template.');
 const text=await file.text();
 const html=/\.html?$/i.test(file.name);
 $('body').value=html?importEmbeddedImages(text,assets):text;$('template-format').value=html?'html':'text';
 editorMode='source';blocks=[];delete campaign.originalTemplate;studio?.render();
 $('consent').checked=false;renderPreview();await persist();toast(file.name+' imported. Add a subject and check every personalized preview.');
 }catch(error){toast(error.message);}finally{e.target.value='';}
};
$('save-template').onclick=()=>{const t=currentTemplate();if(!t.subject.trim()||!t.body.trim()){toast('Add a subject and message first.');return;}const existing=templates.findIndex(v=>v.subject===t.subject);const record={name:t.subject, ...t};if(existing>=0)templates[existing]=record;else templates.push(record);save('letterly-templates',templates);toast('Template saved to this browser.');};
$('templates-list').onclick=e=>{const use=e.target.closest('[data-use]'),del=e.target.closest('[data-delete]');if(use){const t=templates[Number(use.dataset.use)];$('subject').value=t.subject;$('body').value=t.body;$('template-format').value=t.format||'text';editorMode='source';blocks=[];studio.render();$('consent').checked=false;goStep(1);}if(del){templates.splice(Number(del.dataset.delete),1);save('letterly-templates',templates);renderTemplates();toast('Template deleted.');}};
$('connect-top').onclick=()=>showView('settings');$('review-connect').onclick=()=>showView('settings');$('connect-gmail').onclick=connectGmail;
$('connect-microsoft').onclick=connectMicrosoftAccount;
$('disconnect-gmail').onclick=async()=>{if(backend){try{await api('disconnect','gmail',{});}catch(e){toast(e.message);return;}}const oldToken=sessions.gmail?.accessToken;sessions.gmail=null;$('consent').checked=false;updateConnection();if(oldToken&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(oldToken,()=>{});toast('Gmail disconnected.');};
$('disconnect-microsoft').onclick=async()=>{if(backend){try{await api('disconnect','microsoft',{});}catch(e){toast(e.message);return;}}sessions.microsoft=null;$('consent').checked=false;updateConnection();try{await clearMicrosoftSession();}catch{}toast('Microsoft disconnected from Letterly. Your Microsoft browser sign-in is unchanged.');};
$('sender-provider').onchange=()=>{activeProvider=$('sender-provider').value;$('consent').checked=false;updateConnection();};
$('copy-microsoft-redirect').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/auth.html');toast('Microsoft redirect URI copied.');}catch{toast('Copy the redirect URI shown above.');}};
$('copy-origin').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin);toast('Site URL copied.');}catch{toast('Copy the URL shown above into Google Cloud Console.');}};
$('consent').onchange=renderReview;
$('send-campaign').onclick=()=>{const count=readyPeople().filter(p=>!deliveries.has(p.email.toLowerCase())).length;if(!count){toast('No new recipients to send to. Export your delivery report.');return;}$('confirm-description').textContent=`Send ${count} personalized emails from ${activeSession()?.sender} using ${providerNames[activeProvider]}?`;$('send-dialog').showModal();};
$('send-dialog').addEventListener('close',()=>{if($('send-dialog').returnValue==='send')sendCampaign();});
$('stop-send').onclick=()=>{stop=true;$('stop-send').textContent='Stopping after current email…';};
$('download-report').onclick=()=>{const cell=v=>{let text=String(v??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const rows=audience.map(p=>{const d=p.status==='Ready'?deliveries.get(p.email.toLowerCase()):null;return[p.name,p.email,d?.status||(p.status==='Ready'?'Not attempted':p.status),d?.detail||'',d?.provider||'',d?.sender||'',d?.attemptedAt||'',d?.messageId||''];});for(const [email,d] of deliveries)if(!audience.some(p=>p.email.toLowerCase()===email))rows.push([d.name||'',email,d.status,d.detail,d.provider,d.sender,d.attemptedAt,d.messageId]);const lines=[['name','email','status','details','provider','sender','attempted_at','message_id'],...rows];download('letterly-delivery-report.csv',lines.map(row=>row.map(cell).join(',')).join('\r\n'));};
window.addEventListener('beforeunload',e=>{if(sending){e.preventDefault();e.returnValue='';}});
async function api(action,provider='gmail',body){
 const res=await fetch('/api/mail?action='+action+'&provider='+provider,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await res.json();}catch{throw Object.assign(Error('Letterly API is unavailable. Check the server setup.'),{status:res.status});}if(!res.ok)throw Object.assign(Error(data.error||'Server request failed.'),{status:res.status});return data;
}
async function connectServer(provider){
 if(sending)return;
 activeProvider=provider;
 if(!await persist()){toast(storageError);return;}
 try{const result=await api('connect',provider,{});location.assign(result.url);}catch(e){toast(e.message);}
}
studio=mountStudio({
 get:()=>({campaign,campaigns,assets,blocks,fields,editorMode}),toast,
 change:change=>{if(sending)return;if(change.editorMode==='visual'&&editorMode!=='visual'&&!campaign.originalTemplate)campaign.originalTemplate=currentTemplate();if(change.blocks)blocks=change.blocks;if(change.editorMode)editorMode=change.editorMode;if(change.body!==undefined)$('body').value=change.body;if(change.format)$('template-format').value=change.format;$('consent').checked=false;renderFieldButtons();renderPreview();persist();},
 restoreSource:()=>{if(campaign.originalTemplate){$('body').value=campaign.originalTemplate.body;$('template-format').value=campaign.originalTemplate.format;editorMode='source';$('consent').checked=false;renderPreview();persist();studio.render();}},
 rename:name=>{campaign.name=name.trim()||'Untitled campaign';persist();const option=$('campaign-select').selectedOptions[0];if(option)option.textContent=campaign.name;},
 switch:async id=>{if(sending)return;if(!await persist()){toast(storageError);return;}loadCampaign(campaigns.find(c=>c.id===id));await persist();},
 create:async copy=>{if(sending)return;if(!await persist()){toast(storageError);return;}const c=copy?duplicateCampaign(campaign):freshCampaign('Campaign '+(campaigns.length+1));campaigns.push(c);loadCampaign(c);await persist();},
 save:async()=>{if(await persist())toast('Campaign saved in this browser.');else toast(storageError);},
 backup:async()=>{if(await persist())download('letterly-workspace.json',JSON.stringify({version:1,campaigns,assets,activeId:campaign.id}), 'application/json');},
 restore:async file=>{
  if(sending)return;
  try{if(file.size>50000000)throw Error('Backup is too large.');const data=JSON.parse(await file.text());if(data.version!==1||!Array.isArray(data.campaigns)||!Array.isArray(data.assets)||!data.campaigns.length)throw Error('Invalid workspace backup.');
   for(const c of data.campaigns){if(!/^[\w-]{1,80}$/.test(c.id)||typeof c.name!=='string'||!c.template||typeof c.template.body!=='string'||typeof c.template.subject!=='string'||!Array.isArray(c.audience)||!Array.isArray(c.deliveries)||!Array.isArray(c.blocks))throw Error('Invalid campaign backup.');for(const b of c.blocks)if(!/^[\w-]+$/.test(b.id)||!['text','heading','button','link','image','spacer'].includes(b.type)||typeof b.text!=='string'||!/^#[a-f0-9]{6}$/i.test(b.color)||!/^#[a-f0-9]{6}$/i.test(b.background)||!['left','right','center'].includes(b.align)||[b.size,b.width,b.padding].some(v=>!/^\d+(\.\d+)?$/.test(String(v))))throw Error('Invalid editor block in backup.');}
   for(const a of data.assets)if(!/^[\w.-]+$/.test(a.id)||!/^image\/(png|jpeg|gif|webp)$/.test(a.type)||!/^[A-Za-z0-9+/=]+$/.test(a.base64))throw Error('Invalid image in backup.');
   for(const c of data.campaigns){const existing=campaigns.find(v=>v.id===c.id);if(existing){const history=new Map([...c.deliveries,...existing.deliveries]);Object.assign(existing,c,{deliveries:[...history]});}else campaigns.push(c);}
   for(const a of data.assets)if(!assets.some(v=>v.id===a.id))assets.push(a);
   loadCampaign(campaigns.find(c=>c.id===data.activeId)||campaigns[0]);await persist();toast('Backup merged; existing delivery attempts retained.');
  }catch(e){toast(e.message);}
 },
 exportTemplate:()=>{const t=currentTemplate();download('letterly-template.'+(t.format==='html'?'html':'txt'),t.format==='html'?previewAssets(t.body,assets):t.body,t.format==='html'?'text/html':'text/plain');}
});
document.addEventListener('focusin',e=>{if(e.target.closest('#visual-editor'))insertionTarget='body';});
document.addEventListener('input',e=>{if(sending)return;if(['subject','body','template-format'].includes(e.target.id)){if(e.target.id==='body'){editorMode='source';blocks=[];}persist();}});
document.addEventListener('change',e=>{if(!sending&&['template-file','template-format','sender-provider'].includes(e.target.id))persist();});
window.addEventListener('pagehide',()=>{if(store)persist();});
setInterval(async()=>{
 if(sending)return;
 if(backend){try{Object.assign(sessions,(await api('status')).sessions);updateConnection();}catch{}}
 else if(sessions.microsoft&&Date.now()>sessions.microsoft.tokenExpiry-60000){try{sessions.microsoft=await restoreMicrosoft($('microsoft-client-id').value,$('microsoft-tenant').value,location.origin);}catch{sessions.microsoft=null;}updateConnection();}
 else updateConnection();
},60000);
renderAudience();updateConnection();
$('campaign-view').inert=true;
export const initialized=(async()=>{
 try{store=await openWorkspace();const saved=await store.read();if(saved?.campaigns?.length){campaigns=saved.campaigns;assets=saved.assets||[];loadCampaign(campaigns.find(c=>c.id===saved.activeId)||campaigns[0]);}else{campaign=freshCampaign('My first campaign');campaigns=[campaign];snapshot();loadCampaign(campaign);}await persist();}
 catch(e){storageError=e.message;$('storage-status').textContent=storageError;toast(storageError);$('campaign-view').querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=true);}
 try{const status=await api('status');backend=status.configured;if(backend){Object.assign(sessions,status.sessions);$('connection-help').textContent='Secure server sessions enabled. Account credentials are encrypted on the server. Reconnect when your provider requires consent, MFA or renewed authorization.';}}
 catch(e){if(e.status!==404){backend=true;$('connection-help').textContent='Could not reach the account server. Check your connection and server configuration before connecting.';}}
 if(!backend&&$('microsoft-client-id').value){try{sessions.microsoft=await restoreMicrosoft($('microsoft-client-id').value,$('microsoft-tenant').value,location.origin);}catch{toast('Microsoft requires another sign-in; use Connect Microsoft.');}}
 updateConnection();
 if(!storageError)$('campaign-view').inert=false;
})();
