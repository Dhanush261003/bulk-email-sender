import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html>');globalThis.window=dom.window;
const {renderMessage,previewDocument}=await import('./dist/template.mjs');
test('HTML uploads keep email layout and escape recipient-controlled markup',()=>{
 const html=renderMessage({format:'html',body:'<table><tr><td style="color:purple">Dear {{name}}</td></tr></table>'},{name:'<img src=x onerror=alert(1)>'});
 assert.match(html,/<table>/);assert.match(html,/style="color:purple"/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
});
test('scripts, event handlers, forms, frames and javascript links are removed',()=>{
 const html=renderMessage({format:'html',body:'<script>alert(1)</script><p onclick="alert(1)">Hi {{name}}</p><iframe src="https://evil.test"></iframe><form><input></form><a href="{{url}}">Visit</a>'},{name:'Alex',url:'javascript:alert(1)'});
 assert.doesNotMatch(html,/<script|onclick|<iframe|<form|<input|href=/i);assert.match(html,/Hi Alex/);
});
test('plain-text uploads stay plain text and preview documents forbid scripts',()=>{
 assert.equal(renderMessage({format:'text',body:'Dear {{name}}'},{name:'<Alex>'}),'Dear <Alex>');
 const preview=previewDocument('<p>Hi</p>');assert.match(preview,/default-src 'none'/);assert.match(preview,/form-action 'none'/);
});
test('full HTML email documents preserve embedded styling and body content',()=>{
 const html=renderMessage({format:'html',body:'<!doctype html><html><head><style>.greeting{color:purple}</style></head><body><p class="greeting">Hello {{name}}</p></body></html>'},{name:'Priya'});
 assert.match(html,/<style>\.greeting\{color:purple\}<\/style>/);assert.match(html,/Hello Priya/);
});
test('full document body background, padding and class survive fragment rendering',()=>{
 const html=renderMessage({format:'html',body:'<!doctype html><html><body class="email" bgcolor="#ffeecc" style="padding:24px"><table><tr><td>Hi</td></tr></table></body></html>'},{});
 assert.match(html,/class="email"/);assert.match(html,/padding:24px/);assert.match(html,/background-color:#ffeecc/);assert.match(html,/<table>/);
});
