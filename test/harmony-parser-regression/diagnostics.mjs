// node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/diagnostics.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { DiagnosticLog, logReport, LOG_LIMIT, logFormat } from '../../apps/harmony/entry/src/main/ets/state/Diagnostics.ts';

const dir = new URL('../../apps/harmony/entry/src/main/ets/state/', import.meta.url);
const source = readFileSync(new URL('FileStore.ets',dir),'utf8')
  .replace(/^import .*$/gm,'').replace(/^export /gm,'');
const fake = {
  OpenMode:{}, accessSync:()=>true, openSync:()=>({fd:1}), closeSync(){},
  statSync:()=>({size:1}), readSync:(_,buf)=>{new Uint8Array(buf)[0]=123;return 1;},
  writeSync:()=>0, renameSync(){throw new Error('private-file-name')}
};
const {FileStore,StoreResult}=Function('fileIo','util',stripTypeScriptTypes(source)+';return {FileStore,StoreResult}')(fake,{
  TextDecoder:{create:()=>({decodeWithStream:a=>new TextDecoder().decode(a)})},
  TextEncoder:class {encodeInto(s){return new TextEncoder().encode(s)}}
});
const clock = Date.now;
let time = clock();
Date.now=()=>time;
let files=['',''], blocked=false, rotations=0;
const disk={
  async read(i){return files[i]},
  async replace(i,body){files[i]=body},
  async append(body){if(blocked)throw new Error('synthetic-private');files[0]+=body;assert.ok(files[0].length<=LOG_LIMIT)},
  async rotate(){rotations++;files=[ '',files[0] ]}
};
const logs = new DiagnosticLog();
logs.init(disk,'v0.9.62-harmony');
const a=logs.begin('AI 请求'), b=logs.begin('导入题库');
time+=120;
logs.end(b,'解码失败',2);
logs.end(a,'超时');
const state=new StoreResult();
assert.equal(FileStore.readJson('','',state),null);
assert.equal(state.result,'解析失败');
logs.record('读取存档',state.result);
assert.equal(FileStore.writeTextAtomic('','','{}',state),false);
assert.equal(state.result,'写入不足');
fake.writeSync=()=>2;
assert.equal(FileStore.writeTextAtomic('','','{}',state),false);
assert.equal(state.result,'替换失败');
fake.accessSync=()=>false;
assert.equal(FileStore.readJson('','',state),null);
assert.equal(state.result,'无存档');
logs.record('读取存档',state.result);
logs.record('synthetic-private','失败');
logs.record('AI 请求','完成','synthetic-private');
// 执行页面中的真实入口，用选择器和解码替身检查取消与解码失败。
const importer=readFileSync(new URL('../pages/ImportPage.ets',dir),'utf8');
const methods=importer.slice(importer.indexOf('  private async importFromBytes('),importer.indexOf('  private runParse('));
const ImportPage=Function('diagnostics','logFormat','decodeImportFile',
  stripTypeScriptTypes('class Page {context(){} '+methods+'}')+';return Page')(logs,logFormat,
    async()=>({ok:false,content:null,userMessage:'synthetic-private',technicalMessage:'synthetic-private'}));
const page=new ImportPage();
await page.importFromBytes(new ArrayBuffer(1),'synthetic-private.xlsx');
page.sharedMode=true;
await page.importFromBytes(new ArrayBuffer(1),'synthetic-private.txt');
const manager=readFileSync(new URL('../pages/DataManagerPage.ets',dir),'utf8');
const save=manager.slice(manager.indexOf('  private async saveZipBytes('),manager.indexOf('  private async exportFull('));
const Manager=Function('diagnostics','picker',stripTypeScriptTypes('class Page {context(){} '+save+'}')+';return Page')(
  logs,{DocumentViewPicker:class {async save(){return []}},DocumentSaveOptions:class {}});
await new Manager().saveZipBytes(new ArrayBuffer(8),'synthetic-private.zip',logs.begin('导出备份'));
const first=await logs.view();
assert.match(logReport(first),/导入题库 解码失败 xlsx/);
assert.match(logReport(first),/分享导入 解码失败 txt/);
assert.match(logReport(first),/导出备份 取消/);
assert.equal(first.errors,6);
assert.equal(first.rows.find(r=>r[4]===a.id&&r[7])[7],120);
assert.notEqual(a.id,b.id);
assert.equal(first.lost,2);
files[0]+='["synthetic-private"]\n[3,4';
const damaged=await logs.view();
assert.equal(damaged.damaged,2);
const report=logReport(damaged);
for(const s of ['读取存档 解析失败','AI 请求 超时','导入题库 解码失败','读取存档 无存档']) assert.ok(report.includes(s));
assert.doesNotMatch(files.join('')+report,/synthetic-private/);
time+=8*86400000;
assert.equal((await logs.view()).rows.length,0);
blocked=true;
logs.record('本机保存','写入失败');
await logs.flush();
await assert.rejects(logs.view());
for(let i=0;i<350;i++) logs.record('进入前台');
blocked=false;
time+=6000;
const recovered=await logs.view();
assert.ok(recovered.lost>=95);
assert.match(logReport(recovered),/本机保存 写入失败/);
for(let i=0;i<100;i++){
  for(let j=0;j<200;j++)logs.record('本机保存','完成',1,2);
  await logs.flush();
  await logs.tail;
}
assert.ok(rotations>=2);
assert.ok((await logs.view()).bytes<=LOG_LIMIT*2);
let unblock;
const pause=new Promise(resolve=>{unblock=resolve});
const append=disk.append;
disk.append=async body=>{await pause;await append(body)};
logs.record('AI 请求','超时');
await Promise.resolve();
const clear=logs.clear();
logs.record('进入前台');
unblock();
await clear;
const final=await logs.view();
assert.equal(final.rows.length,1);
assert.match(logReport(final),/进入前台/);
Date.now=clock;
console.log('diagnostics OK: schema, stage failures, rotation, retry, queue, clear, privacy');
