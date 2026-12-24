// MIT: ccch1mneyyy/dsh-Go v2.2.0-run.2 canvas_server.dart
// Test fixture only. Production nonce is injected privately by the App.
(function(W,D){
"use strict";
var NONCE="canvas-test-nonce",CH="DshGoCanvas",SEQ=0,REQ=0,Q=false;
var pending={},listeners={init:[],patch:[],theme:[],quiet:[]},lastInit=null,lastTheme=null;

function memStore(){
  var m=Object.create(null);
  return Object.freeze({
    get length(){return Object.keys(m).length},
    key:function(i){return Object.keys(m)[i]||null},
    getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},
    setItem:function(k,v){m[String(k)]=String(v)},
    removeItem:function(k){delete m[String(k)]},
    clear:function(){for(var k in m)delete m[k]}
  });
}
var _ls=memStore(),_ss=memStore();
var _wp=typeof Window==="function"?Window.prototype:null;
var _dp=typeof Document==="function"?Document.prototype:null;
var _hdp=typeof HTMLDocument==="function"?HTMLDocument.prototype:null;
function _lock(o,k,desc){if(!o)return;try{Object.defineProperty(o,k,desc)}catch(_){}}
var _lsD={configurable:false,get:function(){return _ls}};
var _ssD={configurable:false,get:function(){return _ss}};
var _unD={configurable:false,get:function(){return undefined}};
var _ckD={configurable:false,get:function(){return ""},set:function(){}};
_lock(_wp,"localStorage",_lsD);_lock(W,"localStorage",_lsD);
_lock(_wp,"sessionStorage",_ssD);_lock(W,"sessionStorage",_ssD);
_lock(_wp,"indexedDB",_unD);_lock(W,"indexedDB",_unD);
_lock(_wp,"caches",_unD);_lock(W,"caches",_unD);
_lock(_dp,"cookie",_ckD);_lock(_hdp,"cookie",_ckD);_lock(D,"cookie",_ckD);

var N=1,T={},F={},M=[],sT=W.setTimeout,cT=W.clearTimeout,sI=W.setInterval,cI=W.clearInterval;
var rA=W.requestAnimationFrame,cA=W.cancelAnimationFrame;
var P=Object.getOwnPropertyDescriptor(Document.prototype,"hidden");
function realHid(){try{return!!(P&&P.get&&P.get.call(D))}catch(_){return false}}
function isHid(){return Q||realHid()}
function rest(a){return Array.prototype.slice.call(a,2)}
function fire(id,t){if(T[id]!==t)return;if(Q){t.d=1;return}t.d=0;if(t.i)t.at=Date.now();else delete T[id];t.f.apply(W,t.a)}
function later(id,t){sT.call(W,function(){fire(id,t)},0)}
function arm(id,t){t.n=sI.call(W,function(){fire(id,t)},t.ms)}
W.setTimeout=function(f,ms){if(typeof f!=="function")return 0;var id=N++,t={f:f,a:rest(arguments)};T[id]=t;t.n=sT.call(W,function(){fire(id,t)},ms);return id};
W.setInterval=function(f,ms){if(typeof f!=="function")return 0;var id=N++,t={f:f,a:rest(arguments),ms:Math.max(+ms||0,0),i:1,at:Date.now()};T[id]=t;if(!Q)arm(id,t);return id};
W.clearTimeout=W.clearInterval=function(id){var t=T[id];if(!t)return;delete T[id];if(t.n!=null)(t.i?cI:cT).call(W,t.n)};
function frame(id,f){f.n=rA.call(W,function(ts){if(F[id]!==f)return;if(Q){f.n=null;return}delete F[id];f.cb(ts)})}
W.requestAnimationFrame=function(cb){if(typeof cb!=="function")return 0;var id=N++,f={cb:cb};F[id]=f;if(!Q)frame(id,f);return id};
W.cancelAnimationFrame=function(id){var f=F[id];if(!f)return;delete F[id];if(f.n!=null)cA.call(W,f.n)};
try{
  Object.defineProperty(D,"hidden",{configurable:true,get:isHid});
  Object.defineProperty(D,"visibilityState",{configurable:true,get:function(){return isHid()?"hidden":"visible"}});
}catch(_){}
function emitVis(){
  var e;
  try{e=new Event("visibilitychange",{bubbles:true})}catch(_){e=D.createEvent("Event");e.initEvent("visibilitychange",true,false)}
  D.dispatchEvent(e);
}
function media(q){
  var i,m;
  if(q){M=[];m=D.querySelectorAll("audio,video");for(i=0;i<m.length;i++)if(!m[i].paused){m[i].pause();M.push(m[i])}}
  else{for(i=0;i<M.length;i++){try{var p=M[i].play();if(p&&p.catch)p.catch(function(){})}catch(_){}}M=[]}
}
function setQuiet(q){
  q=!!q;if(q===Q)return;
  var was=isHid(),now=Date.now(),id,t;Q=q;
  for(id in T){t=T[id];if(t.i){if(q){if(t.n!=null)cI.call(W,t.n);t.n=null}else{arm(id,t);if(now-t.at>=t.ms)later(id,t)}}else if(!q&&t.d)later(id,t)}
  if(!q)for(id in F)if(F[id].n==null)frame(id,F[id]);
  try{media(q)}catch(_){}
  if(isHid()!==was)emitVis();
  notify("quiet",{hidden:q});
}

function post(obj){
  var ch=W[CH];
  if(!ch||typeof ch.postMessage!=="function")return false;
  var payload=Object.assign({},obj,{nonce:NONCE,seq:++SEQ});
  try{ch.postMessage(JSON.stringify(payload));return true}catch(_){return false}
}
function notify(kind,payload){
  var list=listeners[kind]||[];
  for(var i=0;i<list.length;i++){try{list[i](payload)}catch(_){}}
}
function sub(kind,fn,replay){
  if(typeof fn!=="function")return function(){};
  listeners[kind].push(fn);
  if(replay!==null&&replay!==undefined){try{fn(replay)}catch(_){}}
  return function(){var i=listeners[kind].indexOf(fn);if(i>=0)listeners[kind].splice(i,1)};
}
function applyTheme(t){
  if(!t||typeof t!=="object")return;
  lastTheme=t;
  var root=D.documentElement;
  if(root){
    root.dataset.dshTheme=t.dark?"dark":"light";
    var tokens=t.tokens||{};
    for(var k in tokens){if(k.indexOf("--dsh-")===0)root.style.setProperty(k,String(tokens[k]))}
  }
  notify("theme",t);
}
function deliver(msg){
  if(!msg||typeof msg!=="object")return;
  var t=msg.t,p=msg.p;
  if(t==="ping"){post({t:"pong",id:(p&&typeof p.id==="number")?p.id:0});return}
  if(t==="quiet"){setQuiet(!!(p&&p.hidden));return}
  if(t==="theme.tokens"){applyTheme(p);return}
  if(t==="init"){lastInit=p;if(p&&p.theme)applyTheme(p.theme);notify("init",p);return}
  if(t==="state.patch"){notify("patch",p);return}
  if(t==="invoke.result"&&p&&typeof p.reqId==="string"){
    var entry=pending[p.reqId];
    if(entry){delete pending[p.reqId];if(p.ok)entry.resolve(p);else entry.reject(new Error(p.error||"invoke-failed"))}
  }
}

W.addEventListener("error",function(e){post({t:"error",message:String((e&&e.message)||"script error")})});
W.addEventListener("unhandledrejection",function(e){post({t:"error",message:String((e&&e.reason)||"unhandled rejection")})});

Object.defineProperty(W,"__dshGoCanvas",{configurable:false,enumerable:false,value:Object.freeze({_deliver:deliver})});
Object.defineProperty(W,"dshCanvas",{configurable:false,enumerable:true,value:Object.freeze({
  ready:function(height){post(height!=null?{t:"ready",height:height}:{t:"ready"})},
  resize:function(height){post({t:"resize",height:height})},
  invoke:function(actionId,payload){
    var reqId="r"+(++REQ);
    return new Promise(function(resolve,reject){
      pending[reqId]={resolve:resolve,reject:reject};
      if(!post({t:"invoke",reqId:reqId,actionId:String(actionId||""),payload:payload})){
        delete pending[reqId];
        reject(new Error("channel-unavailable"));
      }
    });
  },
  openLink:function(url){post({t:"openLink",url:String(url||"")})},
  onInit:function(fn){return sub("init",fn,lastInit)},
  onPatch:function(fn){return sub("patch",fn,null)},
  onTheme:function(fn){return sub("theme",fn,lastTheme)},
  onQuiet:function(fn){return sub("quiet",fn,{hidden:Q})}
})});
})(window,document);
