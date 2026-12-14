import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { CloudQueue, resumeAccount } from '../../apps/harmony/entry/src/main/ets/state/CloudQueue.ts';
import { Batch, CloudAuthError, Journal, project } from '../../apps/harmony/entry/src/main/ets/state/CloudCodec.ts';
import { PracticeHost, PracticeSessionCore, PRACTICE_MODE_INSTANT, bankPoolSources } from '../../apps/harmony/entry/src/main/ets/state/PracticeSessionCore.ts';
import { QuizBank, Question, QuestionType, Option, bankToJson, wrongEntryToJson } from '../../apps/harmony/entry/src/main/ets/domain/Models.ts';

const copy = structuredClone;
const blank = () => ({banks: [], wrongBook: [], favoriteQuestions: [], slashedQuestions: [], studyRecords: [],
  practiceSequentialProgress: {}, savedPractices: [], practiceSession: {}, completedPracticeIds: []});
// Exercise the actual platform controller with an in-memory store and transport.
async function accountLifecycle() {
  const local=blank();
  local.banks=[{id:'local',name:'local'}];
  let disk=copy(local), calls=0, version=0, fail=false, revoked=0;
  const writes=[];
  const FileStore={readJson:()=>copy(disk),writeTextAtomic:()=>true};
  class CloudTransport {
    async login(j,name){j.userId=name;j.username=name;j.device='session'+(++calls);return false}
    async logout(){revoked++;return true}
    stop(){}
    async push(batch){
      writes.push(copy(batch));
      if(fail) throw new CloudAuthError();
      return version+=batch.Changes.length;
    }
    async pull(){return {Head:version,Next:version,Changes:[]}}
  }
  const dependencies={CloudAuthError,FileStore,CloudQueue,CloudTransport,Journal,resumeAccount,project};
  const src=fs.readFileSync(new URL('../../apps/harmony/entry/src/main/ets/state/CloudSync.ets',import.meta.url),'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'');
  const CloudSync=Function(...Object.keys(dependencies),stripTypeScriptTypes(src)+'\nreturn CloudSync;')(...Object.values(dependencies));
  const sync=new CloudSync();
  sync.saveLocal=()=>sync.capture(copy(local));
  sync.saveState=data=>{disk=copy(data);return true};
  sync.init('temp',disk);
  const login=(name,accept=true)=>sync.login('https://example.test',name,'dummy',async()=>accept);
  assert.equal(await login('a',false),false);
  assert.equal(revoked,1);assert.equal(writes.length,0);assert.ok(!disk.cloud);
  assert.equal(await login('a'),true);await sync.task;
  assert.equal(writes.length,1);assert.equal(disk.cloud.userId,'a');
  assert.ok(await sync.disconnect());
  local.banks[0].name='offline';
  sync.saveLocal();sync.init('temp',copy(disk));
  const flight=copy(disk.cloud.flight);
  assert.ok(flight);assert.equal(sync.signedIn(),false);
  await assert.rejects(login('b'),/其他账号/);
  await assert.rejects(sync.login('https://example.org','a','dummy',async()=>true),/其他服务器/);
  assert.equal(writes.length,1);assert.deepEqual(disk.cloud.flight,flight);
  fail=true;await login('a');await sync.task;
  assert.ok(!sync.signedIn());assert.deepEqual(disk.cloud.flight,flight);
  sync.sync(true);assert.equal(writes.length,2);
  fail=false;await login('a');await sync.task;
  assert.ok(sync.signedIn());assert.equal(sync.pending(),0);
  assert.equal(writes[2].ID,flight.ID);assert.equal(writes[2].Base,flight.Base);
  assert.equal(disk.cloud.cursor,2);
  const legacy={...disk.cloud,userId:undefined,username:undefined};
  assert.throws(()=>resumeAccount(legacy,disk.cloud,false),/其他账号/);
  assert.equal(resumeAccount(legacy,disk.cloud,true).cursor,2);
}
await accountLifecycle();

// 平台 HTTP 替身模拟旧服务拒绝新记录。整批留在本地，重启使用原批次重试。
{
  const src=fs.readFileSync(new URL('../../apps/harmony/entry/src/main/ets/state/CloudTransport.ets',import.meta.url),'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'');
  const http={RequestMethod:{POST:'POST'},HttpDataType:{STRING:'STRING'},createHttp:()=>({
    request:async()=>({responseCode:400}),destroy(){}
  })};
  const Transport=Function('http','Batch',stripTypeScriptTypes(src)+'\nreturn CloudTransport;')(http,Batch);
  const transport=new Transport('test',{url:'https://example.test',device:'fixture'});
  const request=transport.request.bind(transport);
  transport.request=(method,path,body,_,hasNotes)=>request(method,path,body,'fixture',hasNotes);
  transport.images=async rows=>rows;
  let stored;
  const io={save(data,journal){stored=copy({data,journal});return true},flush:()=>true,
    push:batch=>transport.push(batch),pull:async()=>{throw Error('unexpected pull')}};
  const q=new CloudQueue(blank(),new Journal(),io);
  q.capture({...blank(),pendingNotes:[{bankId:'abc',questionId:'q1',addedAt:1}]});
  const original=copy(stored.journal.flight);
  await assert.rejects(q.run(),/升级同步服务/);
  assert.deepEqual(stored.journal.flight,original);
  const restarted=new CloudQueue(stored.data,stored.journal,io);
  await assert.rejects(restarted.run(),/升级同步服务/);
  assert.deepEqual(stored.journal.flight,original);
}
const rows = new Map(), receipts = new Map();
let version = 0;
const endpoint = process.env.MISAKA_TEST_URL;
async function connect(code) {
  if (!endpoint) return {
    async push(batch) {
      if (receipts.has(batch.ID)) return receipts.get(batch.ID);
      if (batch.Base !== version) return -1;
      for (const row of batch.Changes) rows.set(row.Key, {v: ++version, row: copy(row)});
      receipts.set(batch.ID, version);
      return version;
    },
    async pull(since) {
      return {Head: version, Next: version, Changes: [...rows.values()].filter(r => r.v > since).map(r => copy(r.row))};
    }
  };
  assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
  const res = await fetch(endpoint + '/v1/login', {method:'POST', body:JSON.stringify({Username:'test',Password:code})});
  assert.equal(res.status, 200);
  const headers = {Authorization:'Bearer ' + (await res.json()).Token};
  return {
    async push(batch) {
      const r = await fetch(endpoint+'/v1/commit',{method:'POST', headers, body:JSON.stringify(batch)});
      if (r.status === 409) return -1;
      assert.equal(r.status, 200);
      const data = await r.json();
      assert.equal(data.ID, batch.ID);
      return data.Version;
    },
    async pull(cursor) {
      const r = await fetch(endpoint+'/v1/pull?since='+cursor,{headers});
      assert.equal(r.status,200);
      return r.json();
    }
  };
}
async function device(code) {
  const net = await connect(code);
  let disk = {data:blank(), journal:new Journal()};
  const d = {
    fail:'', writes:[], q:null, next:null,
    get data(){return copy(disk.data)},
    get meta(){return copy(disk.journal)},
    update(fn){const s=d.data;fn(s);d.q.capture(s)},
    run(){return d.q.run()},
    restart(){d.q?.stop(); d.q=new CloudQueue(copy(disk.data),copy(disk.journal),{
      save(data,journal,apply){
        if (d.fail==='save' && apply) return false;
        disk=copy({data,journal});return true;
      },
      flush(){return true},
      async push(batch){
        d.writes.push(copy(batch));
        if (d.fail==='down') throw Error('offline');
        const ack = await net.push(batch);
        if (d.next) {const fn=d.next;d.next=null;fn()}
        if (d.fail==='ack') throw Error('lost receipt');
        return ack;
      },
      async pull(cursor){if(d.fail==='pull') throw Error('server down');return net.pull(cursor)}
    })}
  };
  d.restart();return d;
}
const a=await device(process.env.MISAKA_TEST_A), b=await device(process.env.MISAKA_TEST_B);
const bank = new QuizBank('abc','同步题库','分组');
for(let i=0;i<100;i++){
  const q=new Question('q'+i,QuestionType.SINGLE,'测试'+i);
  q.options=[new Option('A','甲'), new Option('B','乙')];q.answer=['A'];bank.questions.push(q);
}
const host=new PracticeHost();
host.banks=()=>[bank];
const wrong=[];
host.wrongBook=()=>wrong;
const p=new PracticeSessionCore(host);
assert.ok(p.start(bankPoolSources(bank,host.isSlashed),[QuestionType.SINGLE],false,PRACTICE_MODE_INSTANT,10,'BANK',bank.name));
const save = () => a.update(s=>{s.practiceSession=p.snapshot();s.wrongBook=wrong.map(w=>wrongEntryToJson(w))});
a.update(s=>{s.banks.push(bankToJson(bank));s.apiKey='do-not-send';s.practiceSession=p.snapshot()});
a.fail='down';await assert.rejects(a.run(),/offline/);
assert.equal(a.meta.last,0);
a.restart();a.fail='ack';await assert.rejects(a.run(),/lost receipt/);
assert.ok(a.meta.flight);
a.restart();a.fail='';
const one=a.run();assert.equal(one,a.run());assert.equal(await one,true);
assert.equal(a.writes[0].ID,a.writes[2].ID);
assert.ok(!JSON.stringify(a.writes).includes('do-not-send'));
assert.equal(await a.run(),false);
b.fail='save';await assert.rejects(b.run(),/本机保存/);
assert.equal(b.meta.cursor,0);assert.equal(b.data.banks.length,0);
b.fail='';await b.run();assert.equal(b.data.banks[0].groupName,'分组');
assert.equal(b.data.savedPractices.length,1);
p.toggleAnswer('B',false);p.submitQuestion();save();
a.next=()=>{p.nextQuestion();save()};
await a.run();
assert.equal(a.meta.pending.length,0);
assert.ok(!a.writes.slice(3).some(batch=>batch.Changes.some(c=>/^(bank|sheet):/.test(c.Key))));
await b.run();
let resumed=new PracticeSessionCore(host);
assert.ok(resumed.restoreSnapshot(b.data.savedPractices[0]));
assert.equal(resumed.index,1);assert.equal(resumed.answerResults.size,1);
for(let i=1;i<100;i++){
  p.toggleAnswer('A',false);p.submitQuestion();p.nextQuestion();save();
}
a.restart();await a.run();await b.run();
assert.ok(resumed.restoreSnapshot(b.data.savedPractices[0]));
assert.equal(resumed.answerResults.size,100);
assert.equal(b.data.wrongBook.length,1);
a.update(s=>{s.wrongBook[0].wrongCount++;s.favoriteQuestions.push({bankId:'abc',question:{id:'q2'}})});
b.update(s=>{s.wrongBook[0].wrongCount++;s.slashedQuestions.push({bankId:'abc',questionKey:'q3'})});
await a.run();await b.run();await a.run();
assert.equal(a.data.wrongBook[0].wrongCount,3);assert.equal(b.data.wrongBook[0].wrongCount,3);
assert.equal(a.data.slashedQuestions.length,1);assert.equal(b.data.favoriteQuestions.length,1);
a.update(s=>{s.banks[0].name='手机'});
b.update(s=>{s.banks[0].name='平板'});
await a.run();const last=b.meta.last;
await assert.rejects(b.run(),/冲突/);
assert.equal(b.meta.last,last);assert.equal(b.data.banks[0].name,'平板');
b.restart();assert.equal(b.meta.conflicts.length,1);
b.q.resolve(true);await b.run();assert.equal(b.data.banks[0].name,'手机');
a.update(s=>{s.practiceSession.index=8;s.practiceSession.revision='a'});
b.update(s=>{s.practiceSession=s.savedPractices.pop();s.practiceSession.index=9;s.practiceSession.revision='b'});
await a.run();await b.run();await a.run();
assert.equal(b.data.practiceSession.index,9);assert.equal(b.data.savedPractices[0].index,8);
assert.equal(a.data.savedPractices[0].index,9);
assert.notEqual(a.data.practiceSession.sessionId,b.data.practiceSession.sessionId);
a.update(s=>{s.favoriteQuestions=[];s.practiceSequentialProgress['GROUP:分组']=8});
await a.run();await b.run();assert.equal(b.data.favoriteQuestions.length,0);
assert.equal(b.data.practiceSequentialProgress['GROUP:分组'],8);
const prev=b.meta.last;b.fail='pull';await assert.rejects(b.run(),/server down/);
assert.equal(b.meta.last,prev);b.fail='';
assert.deepEqual(project(a.data),project(b.data));
// 另一台继续同一场练习，本机未改的旧进度只保留在本机。
const shared = a.data.practiceSession.sessionId;
b.update(s=>{const v=s.savedPractices.find(x=>x.sessionId===shared);v.index=19;v.revision='peer-new'});
await b.run();
const count=a.writes.length;
await a.run();
assert.equal(a.data.practiceSession.index,8);
assert.ok(a.data.savedPractices.some(s=>s.sessionId===shared && s.index===19));
a.restart();
a.update(s=>{s.practiceSession.elapsedMs+=100});
assert.equal(await a.run(),false);
assert.equal(a.writes.length,count,'未改的现场不再上传');
a.update(s=>{s.practiceSession.index=12;s.practiceSession.revision='forked'});
await a.run();await b.run();
assert.ok(b.data.savedPractices.some(s=>s.index===12 && s.sessionId!==shared));
// 同题并发加入、离线重启、回执丢失和双向移出冲突。旧存档没有 pendingNotes。
const note = addedAt => ({bankId:'abc',questionId:'q1',addedAt});
a.update(s=>{s.pendingNotes=[note(20)]});
b.update(s=>{s.pendingNotes=[note(10)]});
a.fail='down';await assert.rejects(a.run(),/offline/);
a.restart();a.fail='ack';await assert.rejects(a.run(),/lost receipt/);
a.restart();a.fail='';await a.run();await b.run();await a.run();
assert.deepEqual(a.data.pendingNotes,[note(10)]);
assert.deepEqual(b.data.pendingNotes,[note(10)]);
assert.deepEqual(a.writes.at(-1).Changes.map(c=>c.Key),['note:abc:q1']);
a.update(s=>{s.pendingNotes=[]});
b.update(s=>{s.pendingNotes=[note(30)]});
await a.run();await assert.rejects(b.run(),/冲突/);
b.restart();assert.equal(b.meta.conflicts[0].Key,'note:abc:q1');
b.q.resolve(false);await b.run();await a.run();
assert.deepEqual(a.data.pendingNotes,[note(30)]);
a.update(s=>{s.pendingNotes=[]});
b.update(s=>{s.pendingNotes=[note(40)]});
await b.run();await assert.rejects(a.run(),/冲突/);
a.q.resolve(true);await a.run();assert.deepEqual(a.data.pendingNotes,[note(40)]);
b.update(s=>{s.pendingNotes=[]});await b.run();await a.run();
assert.deepEqual(a.data.pendingNotes,[]);
assert.equal(await b.run(),false);
// 未收到移出记录的另一设备离线加题，同时原题库被删除。
a.update(s=>{s.banks.push({...s.banks[0],id:'temp'})});
await a.run();await b.run();
a.update(s=>{s.banks=s.banks.filter(row=>row.id!=='temp')});
b.update(s=>{s.pendingNotes=[{...note(50),bankId:'temp'}]});
await a.run();await b.run();await a.run();
assert.deepEqual(a.data.pendingNotes,[]);
assert.deepEqual(b.data.pendingNotes,[]);
assert.equal(b.writes.at(-1).Changes.find(c=>c.Key==='note:temp:q1').Value,null);
console.log('cloud-sync OK',endpoint?'Go + SQLite':'memory');
