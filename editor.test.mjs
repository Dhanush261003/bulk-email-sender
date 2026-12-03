import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
globalThis.window=new JSDOM('<!doctype html>').window;
const {newBlock,blocksHTML,referencedAssets,previewAssets,importEmbeddedImages}=await import('./dist/editor.mjs');
const {renderMessage,previewDocument}=await import('./dist/template.mjs');
const {sendRequest}=await import('./dist/mail-payload.mjs');
const asset={id:'logo-1',name:'Logo.png',type:'image/png',base64:'iVBORw0KGgo='};
test('visual editor generates table layout, styles, buttons, images and escaped text',()=>{
 const heading={...newBlock('heading'),text:'Hello {{volunteer_name}}',align:'center',color:'#7353dd',bold:true};
 const button={...newBlock('button'),url:'https://example.com',text:'Join'};
 const image={...newBlock('image'),assetId:asset.id,width:180,align:'right',alt:'Logo'};
 const html=blocksHTML([heading,button,image,newBlock('spacer')]);assert.match(html,/<table role="presentation"/);assert.match(html,/width="180"/);assert.match(html,/src="cid:logo-1"/);assert.match(html,/align="right"/);assert.match(html,/href="https:\/\/example.com"/);
 const rendered=renderMessage({format:'html',body:html},{volunteer_name:'<Alex>'});assert.match(rendered,/&lt;Alex&gt;/);assert.match(rendered,/color:#7353dd/);
});
test('image CID is resolved for preview and sent as binary inline attachment in both providers',()=>{
 const body=blocksHTML([{...newBlock('image'),assetId:asset.id}]);const attachments=referencedAssets(body,[asset]);
 assert.equal(attachments[0].contentBytes,asset.base64);assert.match(previewAssets(body,[asset]),/src="data:image\/png;base64,iVBORw0KGgo="/);
 const msg={to:'a@example.com',subject:'Logo',body,format:'html',attachments};
 const gmail=sendRequest('gmail','fake',msg);const mime=Buffer.from(JSON.parse(gmail.options.body).raw,'base64url').toString();assert.match(mime,/multipart\/related/);assert.match(mime,/Content-ID: <logo-1>/);assert.match(mime,/iVBORw0KGgo=/);
 const graph=JSON.parse(sendRequest('microsoft','fake',msg).options.body);assert.equal(graph.message.attachments[0].isInline,true);assert.equal(graph.message.attachments[0].contentId,asset.id);assert.equal(graph.message.attachments[0].contentBytes,asset.base64);
 assert.throws(()=>referencedAssets(body,[]),/Missing image/);
});
test('preview isolation blocks scripts, local URLs and CSS fetches while preserving embedded styles',()=>{
 const body=renderMessage({format:'html',body:'<style>.x{color:red;background:url(https://tracker.test)}</style><p class="x">Hi</p><img src="file:///private"><img src="blob:local"><a href="javascript:alert(1)">Bad</a><script>alert(1)</script>'},{});
 assert.doesNotMatch(body,/file:|blob:|javascript:|<script|url\(/);assert.match(body,/color:red/);
 const preview=previewDocument(body);assert.match(preview,/default-src 'none'/);assert.match(preview,/form-action 'none'/);assert.match(preview,/base-uri 'none'/);
});
test('self-contained HTML export/import restores inline attachment bytes under new immutable IDs',()=>{
 const body=blocksHTML([{...newBlock('image'),assetId:asset.id}]),exported=previewAssets(body,[asset]),library=[];
 const imported=importEmbeddedImages(exported,library);assert.match(imported,/src="cid:/);assert.doesNotMatch(imported,/data:image/);assert.notEqual(library[0].id,asset.id);assert.equal(referencedAssets(imported,library)[0].contentBytes,asset.base64);
});
