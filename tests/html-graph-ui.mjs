import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHtmlGraph } from '../lib/html-graph.js'

class Element {
  constructor(tag='div') {
    this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.style={setProperty(){}};this.hidden=false;this.clientHeight=280;this.scrollTop=0
    const classes=new Set();this.classes=classes
    this.classList={toggle(name,on){if(on)classes.add(name);else classes.delete(name)},contains(name){return classes.has(name)}}
  }
  set className(v){this.name=v}
  get className(){return this.name||''}
  set textContent(v){this.text=String(v)}
  get textContent(){return this.text||''}
  appendChild(n){this.children.push(n)}
  replaceChildren(f){this.children=f?.children||[]}
  setAttribute(k,v){this.attributes[k]=v}
  addEventListener(k,fn){this.listeners[k]=fn}
  getBoundingClientRect(){return {width:180}}
  getContext(){return ctx}
  querySelectorAll(cls){const out=[];if(('.'+this.className)===cls)out.push(this);for(const c of this.children)out.push(...c.querySelectorAll(cls));return out}
}
const elements=new Map()
const htmlIds=['graph-data','repo','branch-name','all','branch','count','scroll','board','graph','commits','empty','detail','more','status']
for(const id of htmlIds)elements.set(id,new Element())
const curves=[],arcs=[]
const ctx={setTransform(){},clearRect(){},fillRect(){},translate(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},setLineDash(){},bezierCurveTo(...args){curves.push(args)},arc(...args){arcs.push(args)}}
const colors={'--dsh-accent':'#3d6fd6','--dsh-success':'#258051','--dsh-text-2':'#586372','--dsh-text-3':'#9aa0aa','--dsh-surface':'#f8fafe'}
const document={hidden:false,documentElement:{style:{}},getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),createDocumentFragment:()=>new Element('fragment'),querySelector:()=>null,addEventListener(){}}
const frames=[]
const window={ResizeObserver:class{observe(){}},MutationObserver:class{observe(){}}}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'git-panel-html-ui-'))
const repo=path.join(tmp,'repo'),git=(...args)=>execFileSync('git',args,{cwd:repo,stdio:'pipe'})
function commit(msg,file='main.txt'){fs.appendFileSync(path.join(repo,file),msg+'\n');git('add',file);git('commit','-m',msg)}
try{
 fs.mkdirSync(repo);git('init','-b','main');git('config','user.name','UI Test');git('config','user.email','ui@example.test');commit('base');git('switch','-c','feature');commit('feature','feature.txt');git('switch','main');commit('main');git('merge','--no-ff','feature','-m','merge feature');for(let i=0;i<12;i++)commit('commit '+i)
 const html=createHtmlGraph(repo)
 elements.get('graph-data').textContent=html.match(/<script id="graph-data" type="application\/json">([\s\S]*?)<\/script>/)[1]
 const source=html.match(/<script>([\s\S]*?)<\/script>/)[1]
 new Function('window','document','getComputedStyle','devicePixelRatio','ResizeObserver','MutationObserver','requestAnimationFrame',source)(window,document,()=>({getPropertyValue:k=>colors[k]}),3.25,window.ResizeObserver,window.MutationObserver,fn=>{frames.push(fn);return frames.length})
 const flush=()=>{while(frames.length)frames.shift()()}
 flush();assert.equal(elements.get('commits').children.length,10);assert(arcs.length>=10);assert(elements.get('graph').height<=981)
 assert.equal(elements.get('commits').children[0].children[0].style.gridColumn,'2')
 assert.match(elements.get('board').style.width,/^max\(100%,/)
 elements.get('more').onclick();elements.get('more').onclick();flush();assert.equal(elements.get('commits').children.length,16);assert(curves.length>=2)
 const first=elements.get('commits').children[0],info=first.children[0];info.onclick();assert.equal(elements.get('detail').hidden,false);assert(elements.get('detail').children[2].textContent.length===40);assert(first.classList.contains('selected'))
 elements.get('branch').onclick();flush();assert.equal(elements.get('commits').children.length,10);assert.equal(elements.get('branch').attributes['aria-pressed'],'true');assert.equal(elements.get('all').attributes['aria-pressed'],'false');assert.equal(elements.get('detail').hidden,true)
 console.log('PASS: Canvas nodes/curves, bounded viewport, more, commit detail and branch scope')
 const reply=fs.readFileSync(new URL('./fixtures/html-graph-reply.html',import.meta.url),'utf8')
 elements.clear();for(const id of htmlIds)elements.set(id,new Element());curves.length=0;arcs.length=0;frames.length=0
 const replySource=reply.match(/<script>([\s\S]*?)<\/script>/)[1]
 new Function('window','document','getComputedStyle','devicePixelRatio','ResizeObserver','MutationObserver','requestAnimationFrame',replySource)(window,document,()=>({getPropertyValue:k=>colors[k]}),3.25,window.ResizeObserver,window.MutationObserver,fn=>{frames.push(fn);return frames.length})
 flush();assert.equal(elements.get('commits').children.length,6);assert(arcs.length>=6);assert.equal(elements.get('graph').height,910)
 assert.equal(elements.get('commits').children[0].children[0].style.gridColumn,'2')
 assert.match(elements.get('board').style.width,/^max\(100%,/)
 elements.get('commits').children[0].children[0].onclick();assert.equal(elements.get('detail').children[2].textContent.length,40)
 elements.get('branch').onclick();flush();assert.equal(elements.get('commits').children.length,6);assert.equal(elements.get('detail').hidden,true)
 assert(!reply.includes('data:image/png'));assert(!reply.includes('https://'))
 console.log('PASS: exact delivered six-commit HTML renders Canvas and supports scope and detail')
}finally{assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir())+'/git-panel-html-ui-'));fs.rmSync(tmp,{recursive:true,force:true})}
