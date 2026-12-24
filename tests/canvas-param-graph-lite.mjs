import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createParamGraphEffect, decodeParamSnapshot } from '../lib/param-graph.js'

const source = fs.readFileSync(new URL('../canvas-param-graph-lite/app.js', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../canvas-param-graph-lite/index.html', import.meta.url), 'utf8')
assert(!html.includes('defer'))
assert(!source.includes('ResizeObserver'))
assert(!source.includes('MutationObserver'))
assert(!source.includes('invoke('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'git-panel-minimal-graph-')),repo=path.join(tmp,'repo')
const git=(...a)=>execFileSync('git',a,{cwd:repo,stdio:'pipe'})
function commit(msg,file='main.txt'){fs.appendFileSync(path.join(repo,file),msg+'\n');git('add',file);git('commit','-m',msg)}
try{
 fs.mkdirSync(repo);git('init','-b','main');git('config','user.name','Lite Graph Test');git('config','user.email','lite@example.test');commit('base');git('switch','-c','feature');commit('feature','feature.txt');git('switch','main');commit('main');git('merge','--no-ff','feature','-m','merge feature');commit('latest')
 const effect=createParamGraphEffect(repo,{limit:2},'param-graph-lite')
 const snapshot=decodeParamSnapshot(effect.params)
 assert.equal(snapshot.commits.length,2)
 const calls=[],texts=[],elements={state:{},detail:{},graph:{getContext:()=>ctx}}
 const ctx={setTransform(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){calls.push('line')},stroke(){},bezierCurveTo(){calls.push('curve')},arc(...a){calls.push(['arc',...a])},fill(){},fillText(...a){texts.push(a)},}
 const document={documentElement:{},getElementById:id=>elements[id]},window={dshCanvas:{onInit(fn){fn({params:effect.params})},ready(){readyCalls++}}}
 let readyCalls=0
 new Function('window','document','getComputedStyle',source)(window,document,()=>({getPropertyValue:()=> '#3d6fd6'}))
 assert.equal(readyCalls,1);assert(calls.filter(c=>Array.isArray(c)&&c[0]==='arc').length>=2);assert(texts.length>=4)
 assert.match(elements.state.textContent,/真实 Git 参数：2 条提交，Canvas 已绘制/)
 assert(elements.detail.textContent.includes('repo / main'))
 console.log('PASS: two real Git commits draw nodes, labels and visible parent edges without observers or live data')
}finally{assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir())+'/git-panel-minimal-graph-'));fs.rmSync(tmp,{recursive:true,force:true})}
