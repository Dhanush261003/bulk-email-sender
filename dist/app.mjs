import {parseCSV, buildAudience, inferColumns, mergeTemplate, missingFields} from './core.mjs';
import {renderMessage,previewDocument} from './template.mjs';
import {connectMicrosoft,clearMicrosoftSession,sendEmail,providerNames} from './providers.mjs';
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
 if(html){$(textId).textContent='';$(iframeId).srcdoc=previewDocument(body);}
 else{$(iframeId).srcdoc='';$(textId).textContent=body;}
}
function personalizationIssues() {
 const t = currentTemplate(); const combined=t.subject+'\n'+t.body;
 if (!t.subject.trim() || !t.body.trim()) return 'Add an email subject and message before continuing.';
 if (/[\r\n]/.test(t.subject)) return 'The subject must fit on one line.';
 for(const p of readyPeople()) { const missing=missingFields(combined,p.data); if(missing.length) return 'Missing values for '+missing.map(k=>'{{'+k+'}}').join(', ')+' in '+p.name+'’s row. Update the template or CSV.'; }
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
 renderFieldButtons();renderPreview();
}
function renderFieldButtons(){
 const common=[['volunteer_name','Volunteer name'],['event_name','Event name'],['event_location','Event location'],['email','Email']];
 const known=new Set(common.map(([key])=>key));
 const extra=(csv?.headers||[]).filter(key=>!known.has(key)&&key!=='name'&&key!=='gmail').map(key=>[key,key.replace(/_/g,' ')]);
 $('merge-fields').innerHTML=[...common,...extra].map(([key,label])=>`<button class="chip" data-insert="${esc(key)}" title="{{${esc(key)}}}">+ ${esc(label)}</button>`).join('');
}
function renderPreview() {
 const person=readyPeople().find(p=>String(p.id)===$('preview-recipient').value)||readyPeople()[0];
 const t=currentTemplate(), data=person?.data||{name:'Your recipient',email:'recipient@example.com'};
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
}
function updateConnection() {
 for(const provider of ['gmail','microsoft'])if(sessions[provider]&&Date.now()>=sessions[provider].tokenExpiry)sessions[provider]=null;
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
 const people=readyPeople(), t=currentTemplate(), first=people[0];
 $('review-count').textContent=people.length+' recipients'+(sample?' (sample)':'');
 $('review-subject').textContent=t.subject;
 $('review-to').textContent=first?first.name+' · '+first.email:'No recipients yet';
 renderEmailPreview('review-body','review-html',t,first?.data||{name:'Your recipient',email:'recipient@example.com'});
 const warning=sample?'You’re viewing sample data. Upload your own CSV before sending.':!people.length?'Upload a CSV with at least one valid name and email address.':personalizationIssues();
 $('review-warning').textContent=warning; $('review-warning').hidden=!warning;
 $('send-campaign').disabled=!!warning||!activeSession()||Date.now()>=activeSession()?.tokenExpiry||!$('consent').checked||sending;
}
function download(name,text,type='text/csv;charset=utf-8') {
 const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importCSV(file) {
 if(!file)return;
 try{
 if(file.size>2*1024*1024)throw Error('Choose a CSV smaller than 2 MB.');
 const parsed=parseCSV(await file.text());
 csv=parsed; fileName=file.name;sample=false;deliveries.clear();$('consent').checked=false;
 const detected=inferColumns(csv.headers),nameKey=detected.name,emailKey=detected.email;
 for(const id of ['name-column','email-column','event-column','location-column'])$(id).innerHTML=(id==='event-column'||id==='location-column'?'<option value="">Not included</option>':'')+csv.headers.map(h=>`<option value="${esc(h)}">${esc(h)}</option>`).join('');
 $('event-column').value=detected.event;$('location-column').value=detected.location;
 $('name-column').value=nameKey;$('email-column').value=emailKey;$('mapping').hidden=false;
 remap();toast(`${csv.rows.length} rows imported. Review the column mapping and excluded recipients.`);
 }catch(e){toast(e.message);}finally{$('csv-file').value='';}
}
function remap(){audience=buildAudience(csv,$('name-column').value,$('email-column').value,$('event-column').value,$('location-column').value);$('consent').checked=false;renderAudience();}
function renderTemplates(){
 $('templates-list').innerHTML=templates.length?templates.map((t,i)=>`<article class="template-tile"><span class="template-symbol">▤</span><h3>${esc(t.name)}</h3><p>${esc(t.format==='html'?'HTML email template · use to preview':t.body)}</p><div class="action-group"><button class="button secondary" data-use="${i}">Use template</button><button class="text-button" data-delete="${i}">Delete</button></div></article>`).join(''):'<div class="empty-state">Write a message in the template editor, then choose “Save template”.</div>';
}
async function connectGmail(){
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
 updateConnection();toast('Gmail connected as '+profile.email+'. Choose your sender in Review & send.');
 }catch(e){sessions.gmail=null;updateConnection();toast(e.message);}
 }});client.requestAccessToken({prompt:'consent'});
 }catch(e){toast('Could not start Google sign-in. Check your client ID and authorized origin.');}
}
async function connectMicrosoftAccount(){
 if(connecting||sending)return;
 connecting=true;$('connect-microsoft').disabled=true;
 const clientId=$('microsoft-client-id').value.trim(),tenant=$('microsoft-tenant').value.trim()||'organizations';
 try{
 const session=await connectMicrosoft(clientId,tenant,location.origin);
 sessions.microsoft=session;activeProvider='microsoft';$('consent').checked=false;
 save('letterly-microsoft-client-id',clientId);save('letterly-microsoft-tenant',tenant);
 updateConnection();toast('Microsoft 365 connected as '+session.sender+'. Choose your sender in Review & send.');
 }catch(e){toast('Microsoft sign-in failed: '+(e.errorMessage||e.message||'Check your app registration and organization consent.'));}
 finally{connecting=false;$('connect-microsoft').disabled=false;}
}
async function sendCampaign(){
 const warning=personalizationIssues(), session=activeSession(), provider=activeProvider;
 if(sending||sample||warning||!$('consent').checked||!session||Date.now()>=session.tokenExpiry){toast(warning||'Connect an email account, upload your audience, and review your campaign first.');updateConnection();return;}
 const recipients=readyPeople().filter(p=>!deliveries.has(p.email.toLowerCase()));
 if(!recipients.length){toast('Every recipient already has a delivery result. Export the report before starting another campaign.');return;}
 const t=currentTemplate();sending=true;stop=false;document.body.classList.add('sending');$('sender-provider').disabled=true;$('send-status').hidden=false;$('stop-send').hidden=false;$('stop-send').textContent='Stop after current email';$('send-progress').max=recipients.length;$('send-progress').value=0;renderReview();
 try{
 for(let i=0;i<recipients.length;i++){
 if(stop)break;
 const p=recipients[i],key=p.email.toLowerCase();
 if(Date.now()>=session.tokenExpiry){stop=true;toast('Your email session expired. Reconnect to send to the remaining recipients.');break;}
 $('send-progress-label').textContent=`Sending ${i+1} of ${recipients.length}`;$('send-detail').textContent='Personalizing for '+p.name+'…';
 // Build before recording an attempt. Never automatically replay a network request.
 const message={to:p.email,subject:mergeTemplate(t.subject,p.data),body:renderMessage(t,p.data),format:t.format};
 deliveries.set(key,{status:'Unconfirmed',detail:'Request started; check Sent before retrying.',provider:providerNames[provider],sender:session.sender});
 const record=deliveries.get(key);
 try{
 const result=await sendEmail(provider,session.accessToken,message);
 if(result.accepted){Object.assign(record,{status:'Sent',detail:providerNames[provider]+' accepted this message; inbox delivery is not confirmed.',messageId:result.messageId});}
 else{
 stop=true;
 Object.assign(record,{status:result.uncertain?'Unconfirmed':'Failed',detail:result.detail+(result.retryAfter?' Retry-After: '+result.retryAfter+' seconds.':'')});
 toast(providerNames[provider]+' paused this campaign: '+record.detail);
 if(result.status===401)sessions[provider]=null;
 }
 }catch(e){stop=true;toast('Delivery is unconfirmed. Check your Sent folder and export the report before retrying.');}
 $('send-progress').value=i+1;
 if(!stop&&i<recipients.length-1)await new Promise(r=>setTimeout(r,provider==='microsoft'?2200:1000));
 }
 }finally{
 sending=false;document.body.classList.remove('sending');$('sender-provider').disabled=false;$('stop-send').hidden=true;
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
$('clear-audience').onclick=()=>{audience=[];csv=null;sample=false;fileName='';deliveries.clear();$('mapping').hidden=true;$('consent').checked=false;renderAudience();};
$('preview-recipient').onchange=renderPreview;
for(const id of ['subject','body'])$(id).oninput=()=>{$('consent').checked=false;renderPreview();};
for(const id of ['subject','body'])$(id).addEventListener('focus',()=>{insertionTarget=id;});
$('merge-fields').onclick=e=>{
 const button=e.target.closest('[data-insert]');if(!button)return;
 const field=$(insertionTarget);field.setRangeText('{{'+button.dataset.insert+'}}',field.selectionStart,field.selectionEnd,'end');field.focus();$('consent').checked=false;renderPreview();
};
$('upload-template-label').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('template-file').click();}};
$('template-format').onchange=()=>{$('consent').checked=false;renderPreview();};
$('template-file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
 if(file.size>500000)throw Error('Choose a template smaller than 500 KB.');
 if(!/\.(html?|txt)$/i.test(file.name))throw Error('Upload an .html, .htm, or .txt template.');
 const text=await file.text();
 $('body').value=text;$('template-format').value=/\.html?$/i.test(file.name)?'html':'text';
 $('consent').checked=false;renderPreview();toast(file.name+' imported. Add a subject and check every personalized preview.');
 }catch(error){toast(error.message);}finally{e.target.value='';}
};
$('save-template').onclick=()=>{const t=currentTemplate();if(!t.subject.trim()||!t.body.trim()){toast('Add a subject and message first.');return;}const existing=templates.findIndex(v=>v.subject===t.subject);const record={name:t.subject, ...t};if(existing>=0)templates[existing]=record;else templates.push(record);save('letterly-templates',templates);toast('Template saved to this browser.');};
$('templates-list').onclick=e=>{const use=e.target.closest('[data-use]'),del=e.target.closest('[data-delete]');if(use){const t=templates[Number(use.dataset.use)];$('subject').value=t.subject;$('body').value=t.body;$('template-format').value=t.format||'text';$('consent').checked=false;goStep(1);}if(del){templates.splice(Number(del.dataset.delete),1);save('letterly-templates',templates);renderTemplates();toast('Template deleted.');}};
$('connect-top').onclick=()=>showView('settings');$('review-connect').onclick=()=>showView('settings');$('connect-gmail').onclick=connectGmail;
$('connect-microsoft').onclick=connectMicrosoftAccount;
$('disconnect-gmail').onclick=()=>{const oldToken=sessions.gmail?.accessToken;sessions.gmail=null;$('consent').checked=false;updateConnection();if(oldToken&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(oldToken,()=>{});toast('Gmail disconnected.');};
$('disconnect-microsoft').onclick=async()=>{sessions.microsoft=null;$('consent').checked=false;updateConnection();try{await clearMicrosoftSession();}catch{}toast('Microsoft disconnected from Letterly. Your Microsoft browser sign-in is unchanged.');};
$('sender-provider').onchange=()=>{activeProvider=$('sender-provider').value;$('consent').checked=false;updateConnection();};
$('copy-microsoft-redirect').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/auth.html');toast('Microsoft redirect URI copied.');}catch{toast('Copy the redirect URI shown above.');}};
$('copy-origin').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin);toast('Site URL copied.');}catch{toast('Copy the URL shown above into Google Cloud Console.');}};
$('consent').onchange=renderReview;
$('send-campaign').onclick=()=>{const count=readyPeople().filter(p=>!deliveries.has(p.email.toLowerCase())).length;if(!count){toast('No new recipients to send to. Export your delivery report.');return;}$('confirm-description').textContent=`Send ${count} personalized emails from ${activeSession()?.sender} using ${providerNames[activeProvider]}?`;$('send-dialog').showModal();};
$('send-dialog').addEventListener('close',()=>{if($('send-dialog').returnValue==='send')sendCampaign();});
$('stop-send').onclick=()=>{stop=true;$('stop-send').textContent='Stopping after current email…';};
$('download-report').onclick=()=>{const cell=v=>{let text=String(v);if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const lines=[['name','email','status','details','provider','sender'],...audience.map(p=>{const d=p.status==='Ready'?deliveries.get(p.email.toLowerCase()):null;return[p.name,p.email,d?.status||(p.status==='Ready'?'Not attempted':p.status),d?.detail||'',d?.provider||'',d?.sender||''];})];download('letterly-delivery-report.csv',lines.map(row=>row.map(cell).join(',')).join('\r\n'));};
window.addEventListener('beforeunload',e=>{if(sending){e.preventDefault();e.returnValue='';}});
setInterval(()=>{if(Object.values(sessions).some(s=>s&&Date.now()>=s.tokenExpiry))updateConnection();},15000);
renderAudience();updateConnection();
