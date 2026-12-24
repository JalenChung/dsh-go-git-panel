import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createParamGraphEffect } from '../lib/param-graph.js'

class Element {
  constructor(tag='div') { this.tag=tag;this.children=[];this.dataset={};this.style={setProperty(){}};this.listeners={};this.hidden=false;this.clientHeight=280;this.scrollTop=0;const classes=new Set();this.classList={toggle(n,on){if(on)classes.add(n);else classes.delete(n)}} }
  set textContent(v){this.text=String(v)} get textContent(){return this.text||''}
  appendChild(n){this.children.push(n)} replaceChildren(f){this.children=f?.children||[]}
  setAttribute(k,v){this.attributes??={};this.attributes[k]=v}
  addEventListener(k,fn){this.listeners[k]=fn} getContext(){return ctx}
  querySelectorAll(cls){const out=[];if(('.'+this.className)===cls)out.push(this);for(const c of this.children)out.push(...c.querySelectorAll(cls));return out}
}
const elements=new Map()
for(const id of ['repo','branch','status','caption','scroll','board','graph','commits','detail'])elements.set(id,new Element())
const curves=[],arcs=[]
const ctx={setTransform(){},clearRect(){},fillRect(){},translate(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},bezierCurveTo(...a){curves.push(a)},arc(...a){arcs.push(a)}}
const colors={'--dsh-primary':'#3d6fd6','--dsh-success':'#258051','--dsh-ink-secondary':'#586372','--dsh-ink-tertiary':'#9aa0aa','--dsh-surface':'#f8fafe'}
const document={hidden:false,documentElement:{},getElementById:id=>elements.get(id),createElement:t=>new Element(t),createDocumentFragment:()=>new Element('fragment'),addEventListener(){}}
const frames=[]
const window={dshCanvas:{onInit(fn){fn({params})},ready(){readyCalls++}},ResizeObserver:class{observe(){}},MutationObserver:class{observe(){}}}
let readyCalls=0,params
const source=fs.readFileSync(new URL('../canvas-param-graph/app.js',import.meta.url),'utf8')
const html=fs.readFileSync(new URL('../canvas-param-graph/index.html',import.meta.url),'utf8')
assert(!html.includes('defer'));assert.match(html,/<body>[\s\S]*<script src="app\.js"><\/script>\s*<\/body>/)
assert(source.indexOf('host.onInit')<source.indexOf('host.ready()'));assert(!source.includes('invoke('))
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'git-panel-param-drawing-')),repo=path.join(tmp,'repo')
const git=(...a)=>execFileSync('git',a,{cwd:repo,stdio:'pipe'})
function commit(msg,file='main.txt'){fs.appendFileSync(path.join(repo,file),msg+'\n');git('add',file);git('commit','-m',msg)}
try{
 fs.mkdirSync(repo);git('init','-b','main');git('config','user.name','Param UI Test');git('config','user.email','param@example.test');commit('base');git('switch','-c','feature');commit('feature','feature.txt');git('switch','main');commit('main');git('merge','--no-ff','feature','-m','merge feature');commit('latest')
 params=createParamGraphEffect(repo,{offset:2,limit:3}).params
 new Function('window','document','getComputedStyle','devicePixelRatio','ResizeObserver','MutationObserver','requestAnimationFrame',source)(window,document,()=>({getPropertyValue:k=>colors[k]}),3.25,window.ResizeObserver,window.MutationObserver,fn=>{frames.push(fn);return frames.length})
 while(frames.length)frames.shift()()
 assert.equal(readyCalls,1);assert.equal(elements.get('commits').children.length,3);assert(arcs.length>=3);assert(curves.length>=2);assert.equal(elements.get('graph').height,910)
 assert.equal(elements.get('commits').children[0].children[0].style.gridColumn,'2')
 elements.get('commits').children[0].children[0].onclick();assert.equal(elements.get('detail').hidden,false)
 assert.match(elements.get('caption').textContent,/本批 3 条/)
 console.log('PASS: real Git init.params render, merge curves, bounded Canvas, separate text and commit detail')
}finally{assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir())+'/git-panel-param-drawing-'));fs.rmSync(tmp,{recursive:true,force:true})}
