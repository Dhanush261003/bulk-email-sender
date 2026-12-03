import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {openWorkspace,freshCampaign,duplicateCampaign,personalize,mergeWorkspace} from './dist/workspace.mjs';
import {missingFields} from './dist/core.mjs';
test('IndexedDB reopening preserves audience, template, CMS fields, images, progress and attempts',async()=>{
 const factory=new IDBFactory(),store=await openWorkspace(factory),c=freshCampaign('Outreach');
 c.audience=[{email:'a@example.com',data:{volunteer_name:'A'}}];c.fields.content1='Hello';c.step=2;c.deliveries=[['a@example.com',{status:'Unconfirmed'}]];
 const value={campaigns:[c],assets:[{id:'logo',base64:'YWJj'}],activeId:c.id};await store.write(value);
 const reopened=await openWorkspace(factory);assert.deepEqual(await reopened.read(),value);
 c.fields.content1='unsaved';assert.equal((await reopened.read()).campaigns[0].fields.content1,'Hello');
});
test('duplicates isolate audience, editor, fields and history while retaining delivery lineage',()=>{
 const a=freshCampaign('A');a.blocks=[{type:'image',assetId:'original'}];a.audience=[{data:{email:'a@example.com'}}];a.deliveries=[['a@example.com',{status:'Sent'}]];
 const b=duplicateCampaign(a);b.fields.content1='B';b.blocks[0].assetId='replacement';b.audience[0].data.email='b@example.com';b.deliveries[0][1].detail='copy';
 assert.notEqual(a.id,b.id);assert.equal(b.deliveryCampaignId,a.id);assert.equal(duplicateCampaign(b).deliveryCampaignId,a.id);
 assert.equal(a.blocks[0].assetId,'original');assert.equal(a.fields.content1,'');assert.equal(a.audience[0].data.email,'a@example.com');assert.equal(a.deliveries[0][1].detail,undefined);
});
test('concurrent stale saves never erase attempts or another campaign',async()=>{
 const store=await openWorkspace(new IDBFactory()),a=freshCampaign('A'),b=freshCampaign('B');
 await store.write({campaigns:[a,b],assets:[],activeId:a.id});const stale=await store.read();
 a.deliveries=[['a@example.com',{status:'Sent'}]];await store.write({campaigns:[a,b],assets:[],activeId:a.id});
 await store.write(stale);const saved=await store.read();assert.equal(saved.campaigns[0].deliveries[0][1].status,'Sent');
 const merged=mergeWorkspace(saved,{campaigns:[{...a,deliveries:[['a@example.com',{status:'Unconfirmed'}]]}],assets:[],activeId:a.id});assert.equal(merged.campaigns.length,2);assert.equal(merged.campaigns[0].deliveries[0][1].status,'Sent');
});
test('nonblank CSV values override campaign defaults; missing referenced values block sending',()=>{
 const values=personalize({content1:'Default',content2:'Fallback',event_name:'Event'},{content1:'Recipient',content2:' ',volunteer_name:'Priya'});
 assert.equal(values.content1,'Recipient');assert.equal(values.content2,'Fallback');assert.equal(values.event_name,'Event');
 assert.deepEqual(missingFields('{{content1}} {{content2}} {{custom_required}}',values),['custom_required']);
});
test('storage unavailable fails explicitly',async()=>{await assert.rejects(openWorkspace(null),/storage/);});
