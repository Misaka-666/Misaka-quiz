import { diagnostics, logReport } from '../../apps/harmony/entry/src/main/ets/state/Diagnostics.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { CloudQueue, resumeAccount } from '../../apps/harmony/entry/src/main/ets/state/CloudQueue.ts';
import { Batch, CloudAuthError, Journal, project, track, mergePage, chooseConflict, beginBatch, staleBatch } from '../../apps/harmony/entry/src/main/ets/state/CloudCodec.ts';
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
  const dependencies={diagnostics,CloudAuthError,FileStore,CloudQueue,CloudTransport,Journal,resumeAccount,project};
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
  const Transport=Function('diagnostics','http','Batch',stripTypeScriptTypes(src)+'\nreturn CloudTransport;')(diagnostics,http,Batch);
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
    fail:'', writes:[], q:null, next:null, protect:false,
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
      protectActive(){return d.protect},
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
assert.equal(b.data.practiceSession.sessionId,p.sessionId);
assert.equal(b.data.savedPractices.length,0);
p.toggleAnswer('B',false);p.submitQuestion();save();
a.next=()=>{p.nextQuestion();save()};
await a.run();
assert.equal(a.meta.pending.length,0);
assert.ok(!a.writes.slice(3).some(batch=>batch.Changes.some(c=>/^(bank|sheet):/.test(c.Key))));
await b.run();
let resumed=new PracticeSessionCore(host);
assert.ok(resumed.restoreSnapshot(b.data.practiceSession));
assert.equal(resumed.index,1);assert.equal(resumed.answerResults.size,1);
p.previousQuestion();
assert.equal(p.beginAnswerEdit(),'');
p.toggleAnswer('A',false);
save();await a.run();await b.run();
assert.ok(resumed.restoreSnapshot(b.data.practiceSession));
assert.ok(resumed.isEditingAnswer());
assert.deepEqual(resumed.selectedAnswer,['A']);
assert.equal(resumed.resultCorrectAt(0),false);
const editing = b.data;
assert.ok(p.submitQuestion().correct);
save();await a.run();await b.run();
assert.equal(b.data.wrongBook.length,0);
{
  // 本机改对并撤销错题，云端恰好又错一次。不得静默删除另一端的记录。
  const updated = b.data;
  const old = project(editing), docs = project(updated);
  const journal = new Journal();
  journal.pending = track(old,docs,[]);
  beginBatch(journal,docs);
  staleBatch(journal);
  const key = 'wrong:abc:q0';
  const newer = {...editing.wrongBook[0],wrongCount:2};
  const merged = mergePage(updated,journal,[{Key:key,Value:newer}],1);
  assert.equal(journal.conflicts[0].Key,key);
  assert.equal(chooseConflict(merged,journal,true).wrongBook[0].wrongCount,2);
  assert.ok(!journal.pending.some(row=>row.key===key));
}
assert.ok(resumed.restoreSnapshot(b.data.practiceSession));
assert.equal(resumed.lastResult.correct,true);
assert.equal(p.beginAnswerEdit(),'');
p.toggleAnswer('B',false);p.submitQuestion();p.nextQuestion();save();
for(let i=1;i<100;i++){
  p.toggleAnswer('A',false);p.submitQuestion();p.nextQuestion();save();
}
a.restart();await a.run();await b.run();
assert.ok(resumed.restoreSnapshot(b.data.practiceSession));
assert.equal(resumed.answerResults.size,100);
assert.equal(b.data.wrongBook.length,1);
a.update(s=>{s.wrongBook[0].wrongCount++;s.favoriteQuestions.push({bankId:'abc',question:{id:'q2'}})});
b.update(s=>{s.wrongBook[0].wrongCount++;s.slashedQuestions.push({bankId:'abc',questionKey:'q3'})});
await a.run();await b.run();await a.run();
assert.equal(a.data.wrongBook[0].wrongCount,3);assert.equal(b.data.wrongBook[0].wrongCount,3);
assert.equal(a.data.slashedQuestions.length,1);assert.equal(b.data.favoriteQuestions.length,1);
let logBody='',logBlocked=false;
diagnostics.init({read:async i=>i?'':logBody,append:async s=>{if(logBlocked)throw Error('full');logBody+=s},
  rotate:async()=>{logBody=''},replace:async(i,s)=>{if(!i)logBody=s}},'v0.9.62-harmony');
a.update(s=>{s.banks[0].name='手机'});
b.update(s=>{s.banks[0].name='平板'});
await a.run();const last=b.meta.last;
await assert.rejects(b.run(),/冲突/);
assert.equal(b.meta.last,last);assert.equal(b.data.banks[0].name,'平板');
b.restart();assert.equal(b.meta.conflicts.length,1);
const conflictsLog=logReport(await diagnostics.view());
assert.match(conflictsLog,/收到回执[\s\S]*冲突重算[\s\S]*等待处理冲突/);
assert.doesNotMatch(conflictsLog,/手机|平板/);
logBlocked=true;
diagnostics.record('日志丢弃','记录缺失',1);
await diagnostics.flush();
b.q.resolve(true);await b.run();assert.equal(b.data.banks[0].name,'手机');
logBlocked=false;
assert.match(logReport(await diagnostics.view()),/日志丢弃/);
const baseActiveTs = a.data.practiceSession.lastActiveAt + 1000;
a.update(s=>{s.practiceSession.index=8;s.practiceSession.revision='a';s.practiceSession.lastActiveAt=baseActiveTs;s.practiceSession.isCurrent=true});
b.update(s=>{s.practiceSession.index=9;s.practiceSession.revision='b';s.practiceSession.lastActiveAt=baseActiveTs+1000;s.practiceSession.isCurrent=true});
await a.run();await b.run();await a.run();await b.run();
assert.equal(a.data.practiceSession.index,9);assert.equal(b.data.practiceSession.index,9);
assert.equal(a.data.savedPractices[0].index,8);assert.equal(b.data.savedPractices[0].index,8);
assert.equal(a.data.practiceSession.sessionId,b.data.practiceSession.sessionId);
a.update(s=>{s.favoriteQuestions=[];s.practiceSequentialProgress['GROUP:分组']=8});
await a.run();await b.run();assert.equal(b.data.favoriteQuestions.length,0);
assert.equal(b.data.practiceSequentialProgress['GROUP:分组'],8);
const prev=b.meta.last;b.fail='pull';await assert.rejects(b.run(),/server down/);
assert.equal(b.meta.last,prev);b.fail='';
assert.deepEqual(project(a.data),project(b.data));
// 另一台继续同一场练习且本机正在答题页查看：本机未改的旧进度只保留在本机现场，不强制切走。
a.protect = true;
const shared = a.data.practiceSession.sessionId;
b.update(s=>{s.practiceSession.index=19;s.practiceSession.revision='peer-new';s.practiceSession.lastActiveAt=baseActiveTs+5000});
await b.run();
const count=a.writes.length;
await a.run();
assert.equal(a.data.practiceSession.index,9);
assert.equal(a.data.deferredPracticeSession.sessionId,shared);
assert.equal(a.data.deferredPracticeSession.index,19);
a.restart();
a.update(s=>{s.practiceSession.elapsedMs+=100});
assert.equal(await a.run(),false);
assert.equal(a.writes.length,count,'未改的现场不再上传');
a.protect = false;
a.update(s=>{s.practiceSession.index=12;s.practiceSession.revision='forked';s.practiceSession.lastActiveAt=baseActiveTs+9000;s.practiceSession.isCurrent=true;s.savedPractices.unshift({...s.deferredPracticeSession,isCurrent:false});s.deferredPracticeSession={}});
await a.run();await b.run();await a.run();
assert.equal(b.data.practiceSession.index,12);
assert.notEqual(b.data.practiceSession.sessionId,shared);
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

// ---------- 最近 5 场练习云同步与自动清理回归（C01-C20） ----------
if (!endpoint) {
  const { MAX_SAVED_PRACTICES, computeSavedRetention } = await import('../../apps/harmony/entry/src/main/ets/state/PracticeRetention.ts');

  function createCloudEnv() {
    const serverRows = new Map();
    const serverReceipts = new Map();
    let ver = 0;
    const net = {
      async push(batch) {
        if (serverReceipts.has(batch.ID)) return serverReceipts.get(batch.ID);
        if (batch.Base !== ver) return -1;
        for (const row of batch.Changes) serverRows.set(row.Key, { v: ++ver, row: copy(row) });
        serverReceipts.set(batch.ID, ver);
        return ver;
      },
      async pull(since) {
        return { Head: ver, Next: ver, Changes: [...serverRows.values()].filter(r => r.v > since).map(r => copy(r.row)) };
      }
    };
    const makeDevice = () => {
      let disk = { data: blank(), journal: new Journal() };
      const dev = {
        fail: '', writes: [], q: null, protect: false, hookPush: null,
        get data() { return copy(disk.data); },
        get meta() { return copy(disk.journal); },
        update(fn) { const s = dev.data; fn(s); dev.q.capture(s); },
        run() { return dev.q.run(); },
        restart() {
          dev.q?.stop();
          dev.q = new CloudQueue(copy(disk.data), copy(disk.journal), {
            save(data, journal, apply) {
              if (dev.fail === 'save' && apply) return false;
              disk = copy({ data, journal });
              return true;
            },
            flush() { return true; },
            protectActive() { return dev.protect; },
            async push(batch) {
              dev.writes.push(copy(batch));
              if (dev.hookPush) {
                const matched = await dev.hookPush(batch);
                if (matched) dev.hookPush = null;
              }
              if (dev.fail === 'down') throw Error('offline');
              const ack = await net.push(batch);
              if (dev.fail === 'ack') throw Error('lost receipt');
              return ack;
            },
            async pull(cursor) {
              if (dev.fail === 'pull') throw Error('server down');
              return net.pull(cursor);
            }
          });
        }
      };
      dev.restart();
      return dev;
    };
    const liveServerMap = () => {
      const m = new Map();
      for (const [k, entry] of serverRows.entries()) {
        if (entry.row.Value !== null) m.set(k, entry.row.Value);
      }
      return m;
    };
    const assertServerInvariants = async (devices, label) => {
      const live = liveServerMap();
      const sessionIds = new Set();
      let currentCount = 0;
      let savedCount = 0;
      for (const [k, v] of live.entries()) {
        if (k.startsWith('session:')) {
          const sid = decodeURIComponent(k.substring(8));
          assert.ok(!sessionIds.has(sid), `${label}: 不存在重复 sessionId (${sid})`);
          sessionIds.add(sid);
          assert.ok(live.has('sheet:' + k.substring(8)), `${label}: session 必须存在对应 sheet (${sid})`);
          if (v.isCurrent === true) currentCount++;
          else savedCount++;
        }
      }
      for (const k of live.keys()) {
        if (k.startsWith('sheet:')) {
          const sid = decodeURIComponent(k.substring(6));
          assert.ok(sessionIds.has(sid), `${label}: 不存在孤立 sheet (${k})`);
        } else if (k.startsWith('answer:')) {
          const rest = k.substring(7);
          const sid = decodeURIComponent(rest.substring(0, rest.indexOf(':')));
          assert.ok(sessionIds.has(sid), `${label}: 不存在孤立 answer (${k})`);
        }
      }
      assert.ok(currentCount <= 1, `${label}: 当前练习候选唯一，实际 ${currentCount}`);
      assert.ok(savedCount <= MAX_SAVED_PRACTICES, `${label}: 历史练习不超过 5，实际 ${savedCount}`);
      for (const d of devices) {
        assert.equal(d.meta.pending.length, 0, `${label}: pending 已清空`);
        assert.equal(d.meta.flight, null, `${label}: flight 已完成`);
        assert.ok(d.data.savedPractices.length <= MAX_SAVED_PRACTICES, `${label}: 客户端历史不超过 5`);
        const beforeWrites = d.writes.length;
        assert.equal(await d.run(), false, `${label}: 重复同步无新变更`);
        assert.equal(d.writes.length, beforeWrites, `${label}: 重复同步不产生新写入`);
      }
    };
    return { serverRows, liveServerMap, makeDevice, assertServerInvariants };
  }

  function makeBankFixture(id = 'cb1', count = 5) {
    const b = new QuizBank(id, '云同步题库');
    for (let i = 0; i < count; i++) {
      const q = new Question('q' + i, QuestionType.SINGLE, '云题 ' + i);
      q.options = [new Option('A', '甲'), new Option('B', '乙')];
      q.answer = ['A'];
      b.questions.push(q);
    }
    return b;
  }

  function makePracticeSnap(bankObj, sid, ts, { answeredCount = 1, isCurrent = true, index = 0 } = {}) {
    const h = new PracticeHost();
    h.banks = () => [bankObj];
    h.now = () => ts;
    const core = new PracticeSessionCore(h);
    core.start(bankPoolSources(bankObj, () => false), [QuestionType.SINGLE], false, PRACTICE_MODE_INSTANT, 10, 'BANK', bankObj.name);
    for (let i = 0; i < answeredCount; i++) {
      core.goToQuestion(i);
      core.toggleAnswer('A', false);
      core.submitQuestion();
    }
    if (index > 0) core.goToQuestion(index);
    const snap = core.snapshot();
    snap.sessionId = sid;
    snap.lastActiveAt = ts;
    snap.isCurrent = isCurrent;
    return snap;
  }

  function startOnDevice(dev, snap) {
    dev.update(s => {
      const cands = s.savedPractices.slice();
      if (s.practiceSession && s.practiceSession.sessionId) {
        cands.push({ ...s.practiceSession, isCurrent: false });
      }
      const ret = computeSavedRetention(cands, snap.sessionId, s.completedPracticeIds, MAX_SAVED_PRACTICES);
      s.practiceSession = snap;
      s.savedPractices = ret.saved;
    });
  }

  // C01, C02, C15, C16, C17: 手机连续 7 场有效练习（每场含多道作答），云端自动清理至 1+5，无孤立 sheet/answer，平板拉取一致，改题号不重传试卷
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb1', 6);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    await phone.run();
    for (let i = 1; i <= 7; i++) {
      startOnDevice(phone, makePracticeSnap(cb, 'p' + i, 1000 * i, { answeredCount: 3 }));
      await phone.run();
    }
    await tablet.run();
    assert.equal(phone.data.practiceSession.sessionId, 'p7', 'C01: 当前练习为 p7');
    assert.deepEqual(phone.data.savedPractices.map(s => s.sessionId), ['p6', 'p5', 'p4', 'p3', 'p2'], 'C01: 保留最近 5 场');
    assert.equal(tablet.data.practiceSession.sessionId, 'p7', 'C02: 平板当前练习一致');
    assert.deepEqual(tablet.data.savedPractices.map(s => s.sessionId), ['p6', 'p5', 'p4', 'p3', 'p2'], 'C02: 平板排序一致');
    const live = env.liveServerMap();
    assert.ok(!live.has('session:p1') && !live.has('sheet:p1') && ![...live.keys()].some(k => k.startsWith('answer:p1:')),
      'C15: 淘汰练习头部、试卷和全部作答记录均被移除');
    // C16: 仅更新题号不重复上传完整试卷
    const beforeW = phone.writes.length;
    phone.update(s => { s.practiceSession.index = 2; s.practiceSession.revision = 'idx-2'; s.practiceSession.lastActiveAt = 9000; });
    await phone.run();
    assert.ok(!phone.writes.slice(beforeW).some(b => b.Changes.some(c => c.Key.startsWith('sheet:'))), 'C16: 仅更新题号不重传试卷');
    await tablet.run();
    await env.assertServerInvariants([phone, tablet], 'C01/C02/C15/C16/C17');
  }

  // C03, C04, C07: 两端离线各自产生多场练习（含相同时间戳），合并后收敛到 1+5 且排序完全一致
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb3', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    await phone.run(); await tablet.run();
    // 手机离线创建 4 场，平板离线创建 4 场，含相同时间戳 5000
    for (const [sid, ts] of [['m1', 1000], ['m2', 3000], ['m3', 5000], ['m4', 7000]]) {
      startOnDevice(phone, makePracticeSnap(cb, sid, ts));
    }
    for (const [sid, ts] of [['t1', 2000], ['t2', 4000], ['t3', 5000], ['t4', 6000]]) {
      startOnDevice(tablet, makePracticeSnap(cb, sid, ts));
    }
    await phone.run(); await tablet.run(); await phone.run(); await tablet.run();
    assert.equal(phone.data.practiceSession.sessionId, 'm4');
    assert.equal(tablet.data.practiceSession.sessionId, 'm4');
    // 5000 同时间按 sessionId 升序：m3 在 t3 前
    assert.deepEqual(phone.data.savedPractices.map(s => s.sessionId), ['t4', 'm3', 't3', 't2', 'm2'], 'C03/C07: 同时间稳定排序');
    assert.deepEqual(tablet.data.savedPractices.map(s => s.sessionId), ['t4', 'm3', 't3', 't2', 'm2'], 'C03/C07: 双端排序一致');
    await env.assertServerInvariants([phone, tablet], 'C03/C04/C07');
  }

  // C05, C06: 新账号当前练习（含远端空练习）到达时不强制替换答题现场；远端空练习不作为历史占位
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb5', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    startOnDevice(phone, makePracticeSnap(cb, 'liveA', 1000, { answeredCount: 1, index: 2 }));
    await phone.run(); await tablet.run();
    phone.protect = true; // 手机正在答题页查看 liveA
    // 平板新建空练习 emptyB（无提交答案，t=2000）
    startOnDevice(tablet, makePracticeSnap(cb, 'emptyB', 2000, { answeredCount: 0, index: 0 }));
    await tablet.run();
    await phone.run();
    assert.equal(phone.data.practiceSession.index, 2, 'C05: 手机仍留在 liveA 原题不跳走');
    assert.equal(phone.data.deferredPracticeSession.sessionId, 'emptyB', 'C05: 新账号当前练习暂存于 deferred');
    // 平板再开一场新练习 realC（t=3000），emptyB 落选后不能占历史名额
    startOnDevice(tablet, makePracticeSnap(cb, 'realC', 3000, { answeredCount: 1 }));
    await tablet.run();
    phone.protect = false;
    await phone.run(); await tablet.run();
    assert.equal(phone.data.practiceSession.sessionId, 'realC', 'C05/C06: 退出保护后收敛到 realC');
    assert.ok(!phone.data.savedPractices.some(s => s.sessionId === 'emptyB'), 'C06: 空练习不占历史名额');
    assert.ok(!env.liveServerMap().has('session:emptyB'), 'C06: 云端也不残留空历史练习');
    await env.assertServerInvariants([phone, tablet], 'C05/C06');
  }

  // C08: 同一会话被两台设备并发修改 -> 正确分支无覆盖
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb8', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    startOnDevice(phone, makePracticeSnap(cb, 'shared8', 1000));
    await phone.run(); await tablet.run();
    phone.update(s => { s.practiceSession.index = 1; s.practiceSession.revision = 'p-rev'; s.practiceSession.lastActiveAt = 2000; });
    tablet.update(s => { s.practiceSession.index = 3; s.practiceSession.revision = 't-rev'; s.practiceSession.lastActiveAt = 3000; });
    await phone.run(); await tablet.run(); await phone.run(); await tablet.run();
    assert.equal(phone.data.practiceSession.index, 3);
    assert.equal(phone.data.savedPractices[0].index, 1);
    assert.equal(tablet.data.practiceSession.index, 3);
    assert.equal(tablet.data.savedPractices[0].index, 1);
    await env.assertServerInvariants([phone, tablet], 'C08');
  }

  // C09: 自动清理发生版本冲突（409）-> 撤销旧淘汰决定，拉取对方对最旧练习的新作答并重新计算淘汰对象！
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb9', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    for (let i = 1; i <= 6; i++) {
      startOnDevice(phone, makePracticeSnap(cb, 's' + i, 1000 * i));
      await phone.run();
    }
    await tablet.run();
    // 手机新开 s7（t=7000），准备在正常上传后自动清理最旧的 s1
    startOnDevice(phone, makePracticeSnap(cb, 's7', 7000));
    // 当手机准备发送删除 s1 的清理批次时，平板抢先恢复并更新了 s1（t=9000）并提交到服务器！
    phone.hookPush = async (batch) => {
      if (batch.Changes.some(c => c.Key === 'session:s1' && c.Value === null)) {
        tablet.update(s => {
          const s1 = s.savedPractices.find(x => x.sessionId === 's1');
          const oldCur = { ...s.practiceSession, isCurrent: false };
          s.savedPractices = [oldCur, ...s.savedPractices.filter(x => x.sessionId !== 's1')];
          s.practiceSession = { ...s1, index: 3, revision: 'tablet-saved-s1', lastActiveAt: 9000, isCurrent: true };
        });
        await tablet.run();
        return true;
      }
      return false;
    };
    await phone.run();
    await tablet.run();
    await phone.run();
    assert.equal(phone.data.practiceSession.sessionId, 's1', 'C09: 平板对 s1 的新作答得到完整保护，成为最新当前练习');
    assert.equal(phone.data.practiceSession.index, 3, 'C09: s1 新进度保留');
    assert.ok(!env.liveServerMap().has('session:s2'), 'C09: 重新计算后改淘汰真正最旧的 s2');
    await env.assertServerInvariants([phone, tablet], 'C09');
  }

  // C10, C11, C12: 清理回执丢失（同 ID 重试）、清理中断重启可恢复、合并写盘失败不推进游标
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb10', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    for (let i = 1; i <= 6; i++) {
      startOnDevice(phone, makePracticeSnap(cb, 'k' + i, 1000 * i));
      await phone.run();
    }
    await tablet.run();
    // 手机开 k7 -> 先正常上传 k7，再在清理批次上模拟网络断开（C11）与回执丢失（C10）
    startOnDevice(phone, makePracticeSnap(cb, 'k7', 7000));
    phone.hookPush = async (batch) => {
      if (batch.Changes.some(c => c.Key === 'session:k1' && c.Value === null)) {
        phone.fail = 'down';
        return true;
      }
      return false;
    };
    await assert.rejects(phone.run(), /offline/);
    assert.equal(phone.meta.flightIsCleanup, true, 'C11: 中断时清理批次已持久化');
    const cleanupBatchId = phone.meta.flight.ID;
    phone.restart();
    phone.fail = 'ack'; // C10: 服务器已提交但回执丢失
    await assert.rejects(phone.run(), /lost receipt/);
    assert.equal(phone.meta.flight.ID, cleanupBatchId, 'C10: 回执丢失保留原操作编号');
    phone.restart();
    phone.fail = '';
    await phone.run();
    assert.equal(phone.writes.at(-1).ID, cleanupBatchId, 'C10: 重试使用同一操作编号取回回执');
    assert.ok(!env.liveServerMap().has('session:k1'));
    // C12: 平板合并写盘失败不推进游标
    const cursorBefore = tablet.meta.cursor;
    tablet.fail = 'save';
    await assert.rejects(tablet.run(), /本机保存/);
    assert.equal(tablet.meta.cursor, cursorBefore, 'C12: 保存失败游标不推进');
    tablet.fail = '';
    await tablet.run();
    await env.assertServerInvariants([phone, tablet], 'C10/C11/C12');
  }

  // C13, C14: 老设备重新上线（未改不复活 / 离线继续作答则保护并分支）
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), oldIdle = env.makeDevice(), oldEdited = env.makeDevice();
    const cb = makeBankFixture('cb13', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    for (let i = 1; i <= 6; i++) {
      startOnDevice(phone, makePracticeSnap(cb, 'o' + i, 1000 * i));
      await phone.run();
    }
    await oldIdle.run();
    await oldEdited.run();
    // 手机继续开 o7，淘汰 o1
    startOnDevice(phone, makePracticeSnap(cb, 'o7', 7000));
    await phone.run();
    assert.ok(!env.liveServerMap().has('session:o1'));
    // C13: oldIdle 未改 o1，上线拉取 -> 不重传、不复活 o1
    const idleWritesBefore = oldIdle.writes.length;
    await oldIdle.run();
    assert.equal(oldIdle.writes.length, idleWritesBefore, 'C13: 老设备未改不上传');
    assert.ok(!oldIdle.data.savedPractices.some(s => s.sessionId === 'o1'), 'C13: o1 不复活');
    // C14: oldEdited 离线期间确实继续作答了 o1 -> 分支保护并成为最新练习
    oldEdited.update(s => {
      const target = s.savedPractices.find(x => x.sessionId === 'o1');
      const oldCur = { ...s.practiceSession, isCurrent: false };
      s.savedPractices = [oldCur, ...s.savedPractices.filter(x => x.sessionId !== 'o1')];
      s.practiceSession = { ...target, index: 3, revision: 'offline-edit-o1', lastActiveAt: 9500, isCurrent: true };
    });
    await oldEdited.run();
    await phone.run();
    await oldIdle.run();
    await oldEdited.run();
    assert.equal(phone.data.practiceSession.index, 3, 'C14: 离线继续作答的 o1 分支得到保护');
    assert.notEqual(phone.data.practiceSession.sessionId, 'o1', 'C14: 新分支使用独立 sessionId');
    await env.assertServerInvariants([phone, oldIdle, oldEdited], 'C13/C14');
  }

  // C18: 主动结束一场练习不被另一设备恢复成历史练习，且无其他当前候选时不自动提升历史
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb18', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    startOnDevice(phone, makePracticeSnap(cb, 'fin1', 1000));
    startOnDevice(phone, makePracticeSnap(cb, 'fin2', 2000));
    await phone.run(); await tablet.run();
    // 手机主动结束 fin2
    phone.update(s => {
      s.completedPracticeIds.push('fin2');
      s.practiceSession = {};
    });
    await phone.run(); await tablet.run();
    assert.ok(!tablet.data.practiceSession.sessionId, 'C18: 主动结束后不自动提升历史练习');
    assert.deepEqual(tablet.data.savedPractices.map(s => s.sessionId), ['fin1'], 'C18: fin2 不进入历史，fin1 保留');
    await env.assertServerInvariants([phone, tablet], 'C18');
  }

  // C19: 账号退出再登录（resumeAccount）保留待发清理批次与候选状态
  {
    const env = createCloudEnv();
    const phone = env.makeDevice();
    const cb = makeBankFixture('cb19', 4);
    phone.update(s => { s.banks.push(bankToJson(cb)); });
    for (let i = 1; i <= 6; i++) {
      startOnDevice(phone, makePracticeSnap(cb, 'l' + i, 1000 * i));
      await phone.run();
    }
    startOnDevice(phone, makePracticeSnap(cb, 'l7', 7000));
    phone.hookPush = async (batch) => {
      if (batch.Changes.some(c => c.Key === 'session:l1' && c.Value === null)) {
        phone.fail = 'down';
        return true;
      }
      return false;
    };
    await assert.rejects(phone.run(), /offline/);
    const prevJournal = phone.meta;
    prevJournal.url = 'https://example.test';
    prevJournal.userId = 'u1';
    prevJournal.device = '';
    const login = new Journal();
    login.url = 'https://example.test';
    login.userId = 'u1';
    login.username = 'alice';
    login.device = 'dev2';
    const resumedJ = resumeAccount(prevJournal, login, false);
    assert.equal(resumedJ.flightIsCleanup, true, 'C19: 重新登录保留清理批次标记');
    assert.equal(resumedJ.flight.ID, prevJournal.flight.ID, 'C19: 保留原清理批次编号');
    assert.equal(resumedJ.evictCandidates.length, prevJournal.evictCandidates.length, 'C19: 保留待清理候选');
  }

  // C20: 旧快照缺少 lastActiveAt 和 isCurrent 正常合并并按 startedAt 稳定排序
  {
    const env = createCloudEnv();
    const phone = env.makeDevice(), tablet = env.makeDevice();
    const cb = makeBankFixture('cb20', 4);
    const legacy1 = makePracticeSnap(cb, 'leg1', 1000);
    delete legacy1.lastActiveAt; delete legacy1.isCurrent; legacy1.startedAt = 1700001000000;
    const legacy2 = makePracticeSnap(cb, 'leg2', 2000);
    delete legacy2.lastActiveAt; delete legacy2.isCurrent; legacy2.startedAt = 1700002000000;
    const legacyCur = makePracticeSnap(cb, 'legCur', 3000);
    delete legacyCur.lastActiveAt; delete legacyCur.isCurrent; legacyCur.startedAt = 1700003000000;
    phone.update(s => {
      s.banks.push(bankToJson(cb));
      s.savedPractices = [legacy1, legacy2];
      s.practiceSession = legacyCur;
    });
    await phone.run(); await tablet.run();
    assert.equal(tablet.data.practiceSession.sessionId, 'legCur', 'C20: 旧活动练习默认当前候选');
    assert.deepEqual(tablet.data.savedPractices.map(s => s.sessionId), ['leg2', 'leg1'], 'C20: 旧暂存按 startedAt 降序');
    await env.assertServerInvariants([phone, tablet], 'C20');
  }

  console.log('cloud-sync C01-C20 练习保留与自动清理回归：ALL PASS');
}
console.log('cloud-sync OK',endpoint?'Go + SQLite':'memory');
