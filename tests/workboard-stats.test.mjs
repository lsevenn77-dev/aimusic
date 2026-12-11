import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/index.js';
import {fixture} from './fixture.mjs';

test('WorkBoard returns only aggregate dashboard metrics and uses independent Bearer authentication',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-12-11T00:00:00+09:00'));
 const f=await fixture(t,{ADMIN_USER_IDS:'owner'});
 const url='https://aifect.test/api/integrations/workboard/stats?days=30';
 const token='fixture-token';
 const request=(authorization,method='GET',secret=token)=>worker.fetch(new Request(url,{method,
  headers:{Cookie:'aifect_session=owner',Authorization:authorization}}),{DB:f.DB,WORKBOARD_STATS_TOKEN:secret},{});
 for(const [auth,method,secret,status] of [['','GET',token,401],['Bearer unknown-token','GET',token,401],['Bearer fixture-token','GET','',401],['Bearer fixture-token','POST',token,405]]){
  const response=await request(auth,method,secret);
  assert.equal(response.status,status);
  assert.equal(response.headers.get('cache-control'),'no-store');
 }
 const response=await request('Bearer '+token);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');
 const data=await response.json(),admin=(await f.call('/api/admin/dashboard?days=30')).body;
 const {web,android,ios}=admin.visitors.today;
 const summary={};
 for(const k of ['users','active_subscribers','qualified_plays','published_tracks','creators','new_users','today_users'])summary[k]=admin.summary[k];
 assert.deepEqual(data,{timezone:'Asia/Seoul',generated_at:admin.generated_at,days:30,summary,
  visitors:{today:{web,android,ios,total:web+android+ios}},
  revenue:{...admin.revenue,total_krw:admin.revenue.subscription_krw+admin.revenue.gold_gross_krw}});
});
