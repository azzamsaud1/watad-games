/* ===== النسخة المستقلة: مزامنة عبر MQTT عام، بدون حسابات =====
 الغرف الجديدة (رمز من ٨ خانات) آمنة:
 - كل الرسائل مشفّرة AES-GCM بمفتاح مشتق من رمز الغرفة (PBKDF2)، واسم القناة مشتق منه بعد،
   فاللي يتجسس على الوسيط العام ما يشوف الغرف ولا محتواها.
 - المقدم عنده مفتاح توقيع (ECDSA)، ورمز الغرفة نفسه بصمة مفتاحه العام. حالة اللعبة والبيانات
   لازم تكون موقّعة منه، فاللاعب ما يقدر يصير مقدم بتعديل الرابط.
 الغرف القديمة (رمز من ٥ خانات) تشتغل بالطريقة القديمة عشان ما تضيع بياناتها. */
(function(){
 if(window.claude&&window.claude.use)return;
 window.addEventListener("hashchange",function(){location.reload();});
 try{if("serviceWorker" in navigator&&(location.protocol==="https:"||location.hostname==="127.0.0.1"))navigator.serviceWorker.register("sw.js").catch(function(){});}catch(e){}
 var BROKERS=["wss://broker.hivemq.com:8884/mqtt","wss://broker.emqx.io:8084/mqtt","wss://test.mosquitto.org:8081/mqtt"];
 try{var qb=new URLSearchParams(location.search).get("broker");if(qb)BROKERS=qb.split(",");}catch(e){}
 function hp(){var o={};location.hash.replace(/^#/,"").split("&").forEach(function(kv){var p=kv.split("=");if(p[0])o[p[0]]=decodeURIComponent(p[1]||"");});return o;}
 var H=hp();if("solo" in H){window.WSOLO=true;return;}
 var ROOMC=(H.r||"").toUpperCase().replace(/[^A-Z0-9]/g,""),KEY=H.k||"";
 var enc=new TextEncoder(),dec=new TextDecoder(),SUB=(window.crypto&&crypto.subtle)||null,AL="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
 /* --- أدوات التشفير --- */
 function b64u(b){var s="";for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
 function ub64(s){s=String(s).replace(/-/g,"+").replace(/_/g,"/");while(s.length%4)s+="=";var t=atob(s),b=new Uint8Array(t.length);for(var i=0;i<t.length;i++)b[i]=t.charCodeAt(i);return b;}
 function hex(b){return Array.from(b).map(function(x){return (x<16?"0":"")+x.toString(16);}).join("");}
 function codeOf(raw){return SUB.digest("SHA-256",raw).then(function(h){h=new Uint8Array(h);var s="";for(var i=0;i<8;i++)s+=AL.charAt(h[i]%AL.length);return s;});}
 function kdf(code,kind){return SUB.importKey("raw",enc.encode(code),"PBKDF2",false,["deriveBits"]).then(function(k){
   return SUB.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(BR.topic+kind),iterations:120000},k,384);}).then(function(bits){var b=new Uint8Array(bits);
   return SUB.importKey("raw",b.slice(0,32),"AES-GCM",false,["encrypt","decrypt"]).then(function(aes){return {aes:aes,tid:hex(b.slice(32,48))};});});}
 function seal(aes,txt){var iv=crypto.getRandomValues(new Uint8Array(12));return SUB.encrypt({name:"AES-GCM",iv:iv},aes,enc.encode(txt)).then(function(ct){ct=new Uint8Array(ct);var o=new Uint8Array(12+ct.length);o.set(iv);o.set(ct,12);return "E1"+b64u(o);});}
 function unseal(aes,txt){if(txt.slice(0,2)!=="E1")return Promise.reject("plain");var b=ub64(txt.slice(2));return SUB.decrypt({name:"AES-GCM",iv:b.slice(0,12)},aes,b.slice(12)).then(function(p){return dec.decode(p);});}
 var ECDSA={name:"ECDSA",namedCurve:"P-256"},SIGN={name:"ECDSA",hash:"SHA-256"};
 function pubRawOf(priv){return SUB.exportKey("jwk",priv).then(function(j){var x=ub64(j.x),y=ub64(j.y),r=new Uint8Array(65);r[0]=4;r.set(x,1);r.set(y,33);return r;});}
 window.WSHIM={room:ROOMC,key:KEY,online:true,status:"off",links:function(){var u=location.href.split("#")[0];return {player:u+"#r="+ROOMC,host:u+"#r="+ROOMC+"&k="+encodeURIComponent(KEY)};},
  /* غرفة جديدة آمنة: يرجع نص الرابط بعد # */
  newRoom:function(){if(!SUB)return Promise.reject("nocrypto");var kp;return SUB.generateKey(ECDSA,true,["sign","verify"]).then(function(k){kp=k;return Promise.all([SUB.exportKey("raw",k.publicKey),SUB.exportKey("pkcs8",k.privateKey)]);})
   .then(function(a){return codeOf(new Uint8Array(a[0])).then(function(code){return "r="+code+"&k="+b64u(new Uint8Array(a[1]));});});}};
 if(!ROOMC){window.WSHIM.landing=true;return;}
 var SEC=ROOMC.length>=8;
 if(SEC&&!SUB){window.WSHIM.status="err";window.WSHIM.nocrypto=true;}
 var BASE=SEC?null:BR.topic+ROOMC+"/",ROOMK=null,CAN=SEC?false:!!KEY,PRIV=null,PUBRAW=null;
 var HOSTPUB=null,hostRes,HOSTP=new Promise(function(r){hostRes=r;});
 var READY=!SEC?Promise.resolve():(!SUB?new Promise(function(){}):kdf(ROOMC,"room").then(function(r){ROOMK=r.aes;BASE=BR.topic+"r/"+r.tid+"/";
   if(!KEY)return;return SUB.importKey("pkcs8",ub64(KEY),ECDSA,true,["sign"]).then(function(pk){return pubRawOf(pk).then(function(raw){return codeOf(raw).then(function(c){if(c===ROOMC){PRIV=pk;PUBRAW=raw;CAN=true;}});});}).catch(function(){});}));
 /* المفاتيح حسب بداية القناة (الغرفة أو باقات الأسئلة) */
 var KEYS=[];function keyFor(topic){for(var i=0;i<KEYS.length;i++)if(topic.indexOf(KEYS[i].pre)===0)return KEYS[i].aes;return null;}
 function hostTopic(topic){return SEC&&BASE&&(topic===BASE+"live"||topic.indexOf(BASE+"col/")===0);}
 READY.then(function(){if(SEC){KEYS.push({pre:BASE,aes:ROOMK});
   sub(BASE+"key",function(_,v){if(HOSTPUB||!v||!v.k)return;var raw;try{raw=ub64(v.k);}catch(e){return;}
    codeOf(raw).then(function(c){if(c!==ROOMC||HOSTPUB)return;return SUB.importKey("raw",raw,ECDSA,false,["verify"]).then(function(k){HOSTPUB=k;hostRes(k);});}).catch(function(){});});
   if(CAN)pub(BASE+"key",{k:b64u(PUBRAW)},true).catch(function(){});}});
 /* --- عميل MQTT 3.1.1 مختصر فوق WebSocket --- */
 function vlen(n){var b=[];do{var d=n%128;n=Math.floor(n/128);if(n>0)d|=128;b.push(d);}while(n>0);return b;}
 function str(s){var u=enc.encode(s);return [u.length>>8,u.length&255].concat(Array.from(u));}
 function pkt(h,body){return new Uint8Array([h].concat(vlen(body.length),body));}
 /* اتصال متعدد: نتصل بكل الوسطاء معاً وننشر في الكل، عشان ما يصير المقدم في وسيط واللاعب في وسيط ثاني */
 var CID="c"+Math.random().toString(36).slice(2,12),subs={},handlers=[],queue=[],pid=1,CONNS=[],RET={},SEENM={},SEENQ=[],LASTT={},CHAIN={};
 function setStatus(){if(window.WSHIM.nocrypto)return;var on=CONNS.some(function(c){return c.alive;});var s=on?"on":(CONNS.some(function(c){return c.ws&&c.ws.readyState===0;})?"loading":"err");if(window.WSHIM.status!==s){window.WSHIM.status=s;(window.WSHIM.onstatus||function(){})(s);}}
 function Conn(url){var c={url:url,ws:null,alive:false,backoff:800,pingT:null,retryT:null};
  c.connect=function(){try{c.ws=new WebSocket(url,"mqtt");}catch(e){return c.retry();}
   var ws=c.ws;ws.binaryType="arraybuffer";setStatus();
   ws.onopen=function(){var vh=str("MQTT").concat([4,2,0,45]);ws.send(pkt(0x10,vh.concat(str(CID))));};
   var buf=new Uint8Array(0);
   ws.onmessage=function(ev){var d=new Uint8Array(ev.data),n=new Uint8Array(buf.length+d.length);n.set(buf);n.set(d,buf.length);buf=n;
    while(buf.length>=2){var mul=1,len=0,i=1,ch;do{if(i>=buf.length)return;ch=buf[i++];len+=(ch&127)*mul;mul*=128;}while(ch&128);
     if(buf.length<i+len)return;var p=buf.slice(i,i+len),t=buf[0];buf=buf.slice(i+len);onPkt(c,t,p);}};
   ws.onclose=function(){if(c.ws!==ws)return;c.alive=false;clearInterval(c.pingT);setStatus();c.retry();};
   ws.onerror=function(){try{ws.close();}catch(e){}};};
  c.retry=function(){clearTimeout(c.retryT);c.retryT=setTimeout(c.connect,c.backoff);c.backoff=Math.min(c.backoff*1.6,8000);};
  c.kick=function(){if(!c.alive){clearTimeout(c.retryT);c.backoff=800;try{if(c.ws&&c.ws.readyState<2)c.ws.close();}catch(e){}c.connect();}};
  c.force=function(){clearTimeout(c.retryT);c.backoff=800;c.alive=false;clearInterval(c.pingT);var o=c.ws;c.ws=null;try{if(o)o.close();}catch(e){}c.connect();};
  return c;}
 function deliver(topic,txt){var val=null;
  if(txt.length){try{val=JSON.parse(txt);}catch(e){return;}}
  if(val&&typeof val==="object"&&val._m){if(SEENM[val._m])return;SEENM[val._m]=1;SEENQ.push(val._m);if(SEENQ.length>600)delete SEENM[SEENQ.shift()];
   if(val._r){if(LASTT[topic]&&val._t<LASTT[topic])return;LASTT[topic]=val._t;}val=val.d===undefined?null:val.d;}
  handlers.forEach(function(h){if(topic===h.t||(h.t.slice(-1)==="#"&&topic.indexOf(h.t.slice(0,-1))===0))h.f(topic,val);});}
 function onPkt(c,t,p){var type=t>>4;
  if(type===2){if(p[1]!==0){try{c.ws.close();}catch(e){}return;}c.alive=true;c.backoff=800;setStatus();
   Object.keys(subs).forEach(function(tf){rawSub(c,tf);});clearInterval(c.pingT);c.pingT=setInterval(function(){if(c.alive)try{c.ws.send(new Uint8Array([0xC0,0]));}catch(e){}},20000);
   Object.keys(RET).forEach(function(tp){try{c.ws.send(RET[tp]);}catch(e){}});
   var q=queue;queue=[];q.forEach(function(f){f();});}
  else if(type===3){var tl=(p[0]<<8)|p[1],topic=dec.decode(p.slice(2,2+tl)),off=2+tl;if((t>>1)&3)off+=2;var txt=dec.decode(p.slice(off));
   var aes=keyFor(topic);
   if(!aes){if(SEC&&BASE&&topic.indexOf(BASE)===0)return;deliver(topic,txt);return;}
   /* مشفّرة: فك بالترتيب لكل قناة، وقنوات المقدم لازم توقيعه */
   if(!txt.length)return;
   CHAIN[topic]=(CHAIN[topic]||Promise.resolve()).then(function(){return unseal(aes,txt).then(function(plain){
     if(!hostTopic(topic))return deliver(topic,plain);
     var env;try{env=JSON.parse(plain);}catch(e){return;}if(!env||typeof env.b!=="string"||!env.s)return;
     return HOSTP.then(function(k){return SUB.verify(SIGN,k,ub64(env.s),enc.encode(env.b));}).then(function(ok){if(ok)deliver(topic,env.b);});});}).catch(function(){});}
 }
 function rawSub(c,tf){var id=pid++;try{c.ws.send(pkt(0x82,[id>>8,id&255].concat(str(tf),[0])));}catch(e){}}
 function sub(tf,f){handlers.push({t:tf,f:f});if(!subs[tf]){subs[tf]=1;CONNS.forEach(function(c){if(c.alive)rawSub(c,tf);});}}
 function send(topic,body,retain){var bytes=pkt(0x30|(retain?1:0),str(topic).concat(Array.from(enc.encode(body))));
  if(retain)RET[topic]=bytes;
  return new Promise(function(res,rej){var ok=false;CONNS.forEach(function(c){if(c.alive){try{c.ws.send(bytes);ok=true;}catch(e){}}});
   if(ok)res();else queue.push(function(){var k=false;CONNS.forEach(function(c){if(c.alive){try{c.ws.send(bytes);k=true;}catch(e){}}});k?res():rej({code:"unavailable"});});});}
 var MSEQ=0;
 function pub(topic,val,retain){var m=CID+"."+(++MSEQ),aes=keyFor(topic);
  var w=(val===null&&!aes)?(retain?"":JSON.stringify({_m:m,d:null})):JSON.stringify({_m:m,_t:Date.now()*1000+(MSEQ%1000),_r:retain?1:0,d:val});
  if(!aes)return send(topic,w,retain);
  var body=hostTopic(topic)?(PRIV?SUB.sign(SIGN,PRIV,enc.encode(w)).then(function(s){return JSON.stringify({b:w,s:b64u(new Uint8Array(s))});}):Promise.reject({code:"invalid_argument"})):Promise.resolve(w);
  return body.then(function(b){return seal(aes,b);}).then(function(c){return send(topic,c,retain);});}
 window.WSHIM.reconnect=function(){CONNS.forEach(function(c){c.kick();});};
 var HIDAT=0;document.addEventListener("visibilitychange",function(){if(document.hidden){HIDAT=Date.now();return;}if(HIDAT&&Date.now()-HIDAT>8000)CONNS.forEach(function(c){c.force();});else window.WSHIM.reconnect();});
 window.addEventListener("online",function(){window.WSHIM.reconnect();});
 window.addEventListener("pageshow",function(e){if(e.persisted)window.WSHIM.reconnect();});
 /* --- قاعدة بيانات مبسطة --- */
 var cols={};
 function snapDoc(id,v){return {id:id,exists:v!=null,data:function(){return v==null?undefined:JSON.parse(JSON.stringify(v));},metadata:{fromCache:false,hasPendingWrites:false}};}
 function col(name){if(cols[name])return cols[name];var c={map:{},got:false,ls:[]};cols[name]=c;
  var LK=BR.sp+ROOMC+"_"+name;
  function backup(){try{localStorage.setItem(LK,JSON.stringify(c.map));}catch(e){}}
  function restore(){var m=null;try{m=JSON.parse(localStorage.getItem(LK)||"null");}catch(e){}if(CAN&&m&&Object.keys(m).length&&!Object.keys(c.map).length){c.map=m;pub(BASE+"col/"+name,{docs:m},true).catch(function(){});}}
  READY.then(function(){sub(BASE+"col/"+name,function(_,v){c.map=(v&&v.docs)||{};if(!c.got){c.got=true;restore();}if(Object.keys(c.map).length)backup();c.ls.forEach(fire);});
   setTimeout(function(){if(!c.got){c.got=true;restore();c.ls.forEach(fire);}},2500);});
  c.backup=backup;
  function fire(f){var ids=Object.keys(c.map);f({docs:ids.map(function(id){return snapDoc(id,c.map[id]);}),size:ids.length,empty:!ids.length,metadata:{fromCache:false}});}
  c.fire=fire;return c;}
 function colWrite(name,mut){return READY.then(function(){if(!CAN)return Promise.reject({code:"invalid_argument"});var c=col(name);mut(c.map);c.backup();var m=JSON.parse(JSON.stringify(c.map));c.ls.forEach(c.fire);return pub(BASE+"col/"+name,{docs:m},true);});}
 var liveL=[],liveV=null,liveGot=false;
 READY.then(function(){sub(BASE+"live",function(_,v){liveV=v;liveGot=true;liveL.forEach(function(f){f(snapDoc("state",v));});});
  setTimeout(function(){if(!liveGot){liveGot=true;liveL.forEach(function(f){f(snapDoc("state",null));});}},2500);});
 var db={
  doc:function(path){
   if(path==="live/state")return {set:function(v){return READY.then(function(){if(!CAN)return Promise.reject({code:"invalid_argument"});return pub(BASE+"live",v,true);});},
    onSnapshot:function(n){liveL.push(n);if(liveGot)setTimeout(function(){n(snapDoc("state",liveV));},0);return function(){};}};
   return {set:function(){return Promise.reject({code:"invalid_argument"});},onSnapshot:function(){return function(){};}};},
  collection:function(name){var c=col(name);return {
   add:function(v){var id=Math.random().toString(36).slice(2,12);return colWrite(name,function(m){m[id]=v;}).then(function(){return {id:id};});},
   doc:function(id){return {delete:function(){return colWrite(name,function(m){delete m[id];});},set:function(v){return colWrite(name,function(m){m[id]=v;});}};},
   onSnapshot:function(n){c.ls.push(n);if(c.got)setTimeout(function(){c.fire(n);},0);return function(){};}};}
 };
 /* --- الحضور والجرس --- */
 var ME={peer:CID,presence:{},updatedAt:Date.now()},peers={},peerL=[];
 function allPeers(){var now=Date.now(),a=[{peer:CID,presence:ME.presence,updatedAt:ME.updatedAt,isMe:true,sameTab:true,kind:"viewer",guest:false,by:null}];
  Object.keys(peers).forEach(function(k){if(now-peers[k].seen<14000)a.push(peers[k]);});return a;}
 function emitPeers(){var a=allPeers();peerL.forEach(function(f){try{f({peers:a,joined:[],left:[],updated:[]});}catch(e){}});}
 READY.then(function(){sub(BASE+"pres/#",function(topic,v){var id=topic.split("/").pop();if(id===CID||!v)return;var old=peers[id],ps=JSON.stringify(v.p||{});
  if(!old||old.ps!==ps){peers[id]={peer:id,presence:v.p||{},ps:ps,updatedAt:Date.now(),seen:Date.now(),isMe:false,sameTab:false,kind:"viewer",guest:true,by:null};emitPeers();}else old.seen=Date.now();});});
 function beat(){if(BASE&&Object.keys(ME.presence).length)pub(BASE+"pres/"+CID,{p:ME.presence},false).catch(function(){});}
 setInterval(function(){beat();var n=Date.now(),ch=false;Object.keys(peers).forEach(function(k){if(n-peers[k].seen>14000){delete peers[k];ch=true;}});if(ch)emitPeers();},4000);
 var room={peers:allPeers,onPeers:function(f){peerL.push(f);setTimeout(emitPeers,0);return function(){};},
  presence:function(patch){Object.keys(patch).forEach(function(k){if(patch[k]===null)delete ME.presence[k];else ME.presence[k]=patch[k];});ME.presence=JSON.parse(JSON.stringify(ME.presence));ME.updatedAt=Date.now();emitPeers();return READY.then(function(){return pub(BASE+"pres/"+CID,{p:ME.presence},false);});},
  connected:function(){return CONNS.some(function(c){return c.alive;});}};
 window.WSHIM.xpub=function(path,val,retain){return READY.then(function(){return pub(BASE+"x/"+path,val,!!retain);});};
 window.WSHIM.xsub=function(filt,cb){READY.then(function(){var pre=BASE+"x/";sub(pre+filt,function(topic,v){cb(topic.slice(pre.length),v);});});};
 /* باقات الأسئلة المشتركة: الجديدة مشفّرة برمزها، والقديمة تنقرأ للتوافق */
 function packChan(code){return kdf(code,"pack").then(function(r){var t=BR.topic+"p/"+r.tid;if(!keyFor(t))KEYS.push({pre:t,aes:r.aes});return t;});}
 window.WSHIM.packPut=function(code,arr){if(!SUB)return pub(BR.topic+"pack/"+code,{a:arr,at:Date.now()},true);return packChan(code).then(function(t){return pub(t,{a:arr,at:Date.now()},true);});};
 window.WSHIM.packGet=function(code,cb){var done=false;function got(_,v){if(done||!v||!v.a)return;done=true;cb(v.a);}
  sub(BR.topic+"pack/"+code,got);if(SUB)packChan(code).then(function(t){sub(t,got);});
  setTimeout(function(){if(!done){done=true;cb(null);}},7000);};
 var user={canEdit:function(){return READY.then(function(){return CAN;});},isOwner:function(){return READY.then(function(){return CAN;});}};
 window.claude={use:function(n){return Promise.resolve({db:db,room:room,user:user}[n]||null);}};
 BROKERS.forEach(function(u){var c=Conn(u);CONNS.push(c);c.connect();});
})();
