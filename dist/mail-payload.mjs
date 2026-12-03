import {buildRawMessage,validEmail} from './core.mjs';
const providerNames={gmail:'Gmail',microsoft:'Microsoft 365'};
export function sendRequest(provider,token,message) {
 if(!validEmail(message.to)||/[\r\n]/.test(message.subject))throw Error('Invalid recipient or subject.');
 const options={method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}};
 if(provider==='gmail')return {url:'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',options:{...options,body:JSON.stringify({raw:buildRawMessage(message.to,message.subject,message.body,message.format,message.attachments)})}};
 if(provider==='microsoft')return {url:'https://graph.microsoft.com/v1.0/me/sendMail',options:{...options,body:JSON.stringify({message:{subject:message.subject,body:{contentType:message.format==='html'?'HTML':'Text',content:message.body},toRecipients:[{emailAddress:{address:message.to}}],attachments:(message.attachments||[]).map(a=>({'@odata.type':'#microsoft.graph.fileAttachment',name:a.name,contentType:a.contentType,contentBytes:a.contentBytes,contentId:a.contentId,isInline:true}))},saveToSentItems:true})}};
 throw Error('Choose Gmail or Microsoft 365.');
}
export async function sendEmail(provider,token,message,fetcher=fetch) {
 const {url,options}=sendRequest(provider,token,message);
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);
 try {
  const response=await fetcher(url,{...options,signal:controller.signal});
  // Microsoft Graph accepts mail asynchronously and returns 202 with no response body.
  if(provider==='microsoft'&&response.status===202)return {accepted:true};
  let result;try{result=await response.json();}catch{return {accepted:false,uncertain:true,detail:'The provider returned an unreadable result. Check Sent before retrying.'};}
  if(!response.ok)return {accepted:false,status:response.status,detail:result.error?.message||providerNames[provider]+' rejected the request.',retryAfter:response.headers.get('Retry-After')};
  if(provider==='gmail'&&result.id)return {accepted:true,messageId:result.id};
  return {accepted:false,uncertain:true,detail:'The provider did not confirm acceptance. Check Sent before retrying.'};
 }finally{clearTimeout(timer);}
}

