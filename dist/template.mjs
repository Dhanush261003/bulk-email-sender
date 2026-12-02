import {DOMPurify} from './vendor.mjs';
import {mergeTemplate} from './core.mjs';
export function escapeHTML(value) {
 return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function sanitizeHTML(html) {
 return DOMPurify.sanitize(html,{
  USE_PROFILES:{html:true},FORCE_BODY:true,
  FORBID_TAGS:['script','iframe','object','embed','form','input','button','textarea','select','video','audio','link','meta','base'],
  FORBID_ATTR:['srcset','action','formaction','autofocus','contenteditable'],
  ALLOW_DATA_ATTR:false
 });
}
export function renderMessage(template,data) {
 if(template.format!=='html')return mergeTemplate(template.body,data);
 const safeData=Object.fromEntries(Object.entries(data).map(([key,value])=>[key,escapeHTML(value)]));
 return sanitizeHTML(mergeTemplate(template.body,safeData));
}
export function previewDocument(html) {
 return '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:; font-src \'none\'; form-action \'none\'; base-uri \'none\'"><meta name="referrer" content="no-referrer"><style>body{margin:0;padding:16px;font:14px/1.7 Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>'+html+'</body></html>';
}
