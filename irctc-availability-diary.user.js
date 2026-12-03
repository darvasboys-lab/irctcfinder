// ==UserScript==
// @name         IRCTC Availability Diary
// @namespace    irctc-smart-monitor
// @version      8.37
// @description  Train-wise history, centred manual click guidance, permanent Curr AVL log, bounded guidance retries, manual coach guidance verified date rotation and coach rotation
// @match        https://www.irctc.co.in/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  const STORE='irctc.availability.diary.v4';
  const EX='irctc.diary.excluded.trains.v1';
  const SIZE='irctc.diary.panel.size.v1';
  const AUTO='irctc.diary.auto.scroll.v1';
  const ARROW='irctc.diary.arrow.v1';
  const CARD='app-train-avl-enq', CLASSES=['SL','3E','3A'];
  const SKIP=/RAJDHANI|RAJDHNI|RAJDH|SHATABDI|SHTBDI|DURONTO|DURANTO|DRNT|VANDE\s*(BHARAT|BHRT)|TEJAS|GATIMAAN|GATIMAN/i;
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toUpperCase();
  const text=e=>e?.innerText||'';
  const visible=e=>e?.isConnected&&e.getClientRects().length&&getComputedStyle(e).visibility==='visible';
  const id=s=>String(s||'').match(/\((\d{5})\)/)?.[1]||norm(s);
  const tk=(j,t)=>JSON.stringify([j,id(t)]);
  const ck=(j,t,c)=>JSON.stringify([j,id(t),c]);
  const time=h=>Date.parse(h?.clickTime||h?.time||'')||0;
  const stamp=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',hour12:false});
  const clock=t=>new Date(t).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour12:false});
  const dates=s=>[...new Set([...norm(s).matchAll(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g)].map(m=>Number(m[1])+' '+m[2]))];
  const codes=s=>[...new Set([...norm(s).matchAll(/\((SL|3A|3AC|3E|1A|2A|2S|CC|EC|EA|FC|EV|VC)\)/g)].map(m=>m[1]==='3AC'?'3A':m[1]))];
  let routeCache='',routeAt=-Infinity;
  const route=()=>{const now=performance.now();if(now-routeAt<300)return routeCache;routeAt=now;routeCache=norm(document.body.innerText.split(/\n+/).find(s=>/\b\d+\s+RESULTS?\s+FOR\b/i.test(s))).replace(/^\d+\s+RESULTS?\s+FOR\s*/,'');return routeCache;};
  const name=c=>norm(text(c.querySelector('.train-heading strong,.train-heading,.train-name'))).split('RUNS ON')[0].trim();
  const currentToken=s=>/\bCURR(?:ENT)?[\s_-]*(?:AVBL|AVL|AVAIL(?:ABLE|ABILITY)?)[\s_:/-]*\d+\b/i.test(s||'');
  const currentSeats=s=>{const m=String(s||'').match(/\bCURR(?:ENT)?[\s_-]*(?:AVBL|AVL|AVAIL(?:ABLE|ABILITY)?)[\s_:/-]*(\d+)\b/i);return m?Number(m[1]):0;};
  const chartPattern=/\b(?:CHART(?:ING| PREPARATION)?[\s:–—_-]+(?:(?:IS|HAS BEEN|WAS|ALREADY)[\s:–—_-]+)*(?:PREPARED|DONE|COMPLETE[D]?)|CHART(?:ING)?[\s:–—_-]+(?:HAS BEEN|IS|WAS)[\s:–—_-]+FINALIZED)\b(?![\s:–—_-]*(?:NOT|PENDING|YET)\b)/g;
  const chartText=s=>norm(s).replace(/\u200b/g,'');
  const hasChart=s=>states(chartText(s)).includes('CHART PREPARED');
  function states(s){
    let t=chartText(s).replace(/[–—]/g,'-'), out=[];
    t=t.replace(chartPattern,()=>{out.push('CHART PREPARED');return ' ';});
    t=t.replace(/\b(?:TRAIN\s+(?:(?:HAS|IS|ALREADY)\s+)*(?:DEPARTED|CANCELLED|CANCELED)|NOT AVAILABLE|UNAVAILABLE|REGRET|CANCELLED|CANCELED|NOT BOOKABLE|CHART PREPARED)\b/g,m=>{out.push(/DEPARTED/.test(m)?'TRAIN DEPARTED':/CANCELL?ED/.test(m)?'TRAIN CANCELLED':m);return ' ';});
    t=t.replace(/\bCURR(?:ENT)?[\s_-]*(?:AVBL|AVL|AVAIL(?:ABLE|ABILITY)?)[\s_:/-]*(\d+)\b/g,(_,n)=>{out.push('AVAILABLE '+Number(n));return ' ';});
    t=t.replace(/\bAVBL(?=[\s_:/-]*\d)/g,'AVAILABLE');
    t=t.replace(/\b(GNWL|RLWL|PQWL|TQWL|RSWL|RQWL|WL)\s*[-:]?\s*(\d+)\s*\/\s*WL\s*[-:]?\s*(\d+)\b/g,'$1 $2/$3');
    for(const m of t.matchAll(/\b(AVAILABLE|AVL|RAC|GNWL|RLWL|PQWL|TQWL|RSWL|RQWL|WL)\s*[-:/_]?\s*(\d+)(?:\s*\/\s*(\d+))?\b/g))out.push((m[1]==='AVL'?'AVAILABLE':m[1])+' '+Number(m[2])+(m[3]?'/'+Number(m[3]):''));
    return [...new Set(out)];
  }
  const confirmed=s=>/^AVAILABLE [1-9]\d*$/.test(s);
  function read(k,d){try{return JSON.parse(localStorage.getItem(k))??d;}catch{return d;}}
  let storageError=false;
  function put(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{storageError=true;}}
  function setting(k){try{return localStorage.getItem(k)!=='off';}catch{return true;}}
  function setSetting(k,v){try{localStorage.setItem(k,v?'on':'off');}catch{storageError=true;}}
  if(document.querySelector('[id^=irctc-diary]'))return;
  let history=read(STORE,[]);if(!Array.isArray(history))history=[];
  history=history.filter(h=>h?.journey&&h.train&&CLASSES.includes(h.coach));
  for(const h of history)if(h.status==='Awaiting result')h.status='No result verified';
  const istFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
  const istDay=(now=new Date())=>istFormatter.format(now);
  function dailyExclusions(saved,day=istDay()){
    return new Map((Array.isArray(saved)?saved:[])
      .filter(x=>Array.isArray(x)&&x[1]?.journey&&x[1]?.train&&x[1].excludedDay===day)
      .map(([,r])=>[tk(r.journey,r.train),r]));
  }
  const saved=read(EX,[]);
  let excluded=dailyExclusions(saved);
  if(Array.isArray(saved)&&saved.length!==excluded.size)put(EX,[...excluded]);
  // Legacy exclusions did not distinguish explicit skips from failed guidance.
  // Recover only untagged records for the current route; back them up first.
  const LEGACY_SKIP_BACKUP='irctc.diary.legacy.skip.backup.v83';
  let recoveryNote='';
  function recoverLegacySkips(j){
    if(!j)return 0;
    const old=[...excluded].filter(([,r])=>r.journey===j&&r.source!=='explicit-manual');
    if(!old.length)return 0;
    try{
      const prior=read(LEGACY_SKIP_BACKUP,[]);
      localStorage.setItem(LEGACY_SKIP_BACKUP,JSON.stringify([...(Array.isArray(prior)?prior:[]),...old]));
      const kept=new Map(excluded);for(const [k] of old)kept.delete(k);
      localStorage.setItem(EX,JSON.stringify([...kept]));excluded=kept;
      return old.length;
    }catch{storageError=true;return 0;}
  }
  function expireExclusions(day=istDay()){
    let changed=false;
    for(const [k,r] of excluded){
      if(r.excludedDay!==day){excluded.delete(k);changed=true;}
    }
    if(changed)put(EX,[...excluded]);
    return changed;
  }
  const AUTO_EX='irctc.diary.auto.exclusions.v1';
  const autoReason=s=>/^(?:TRAIN (?:DEPARTED|CANCELLED))$/.test(norm(s))?'train':/^(?:NOT AVAILABLE|UNAVAILABLE)$/.test(norm(s))?'class':null;
  const autoSaved=read(AUTO_EX,[]);
  let autoExcluded=new Map((Array.isArray(autoSaved)?autoSaved:[]).filter(x=>Array.isArray(x)&&x[1]?.journey&&x[1]?.train&&x[1]?.excludedDay===istDay()));
  function expireAuto(){let changed=false;for(const [k,r] of autoExcluded)if(r.excludedDay!==istDay()){autoExcluded.delete(k);changed=true;}if(changed)put(AUTO_EX,[...autoExcluded]);return changed;}
  function autoBlocked(c){return autoExcluded.get(tk(c.journey,c.train))||autoExcluded.get(c.key);}
  function recordAuto(h){const scope=autoReason(h.status);if(!scope||!h.resultTime)return;const k=scope==='train'?tk(h.journey,h.train):ck(h.journey,h.train,h.coach);autoExcluded.set(k,{journey:h.journey,train:h.train,coach:scope==='class'?h.coach:null,status:h.status,excludedDay:istDay()});put(AUTO_EX,[...autoExcluded]);}
  const MASTER_PAUSE='irctc.diary.master.pause.v815';
  let masterPaused=read(MASTER_PAUSE,null);
  function restoredRunning(saved,master){return master===true?false:master===false?true:saved!==false;}
  let running=masterPaused!==true,historyMode=false,active=null,round=null,queue=[],next=null,journey='',hold=false,audio=null,timer=null,signature='';
  function save(){history=history.slice(0,5000);if(history.length)put(STORE,history);}
  let trail=[],review=-1,autoPending=false,autoAttempts=0,autoJourney='',scrollError='',scrollRetryAt=0;
  // 3-click stuck-train detector state
  let stuckKey='',stuckClicks=0,stuckScrollY=0;
  function resetStuck(){stuckKey='';stuckClicks=0;stuckScrollY=window.scrollY;}
  const PREF='irctc.diary.preferences.v6', SNOOZE='irctc.diary.snooze.v6', SESSION='irctc.diary.session.v6';
  // Use the Indian calendar day, independent of the device's local timezone.
  const rotationToday=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  function rotationDates(today=rotationToday()){
    const base=Date.parse(today+'T00:00:00Z');
    if(!Number.isFinite(base))return [];
    return [0,1,2].map(offset=>new Date(base+offset*86400000).toISOString().slice(0,10));
  }
  const ROTATION_SETTING='irctc.diary.rotation.enabled.v84';
  let rotationEnabled=read(ROTATION_SETTING,true)!==false,rotationTask=null,rotationReady=false,rotationScheduled=false;
  const COACH_ROTATION_SETTING='irctc.diary.coach.rotation.v85', COACH_ROTATION=['SL','3E','3A'];
  const SCOPE_KEY='irctc.diary.rotation.scope.v825';
  const savedScope=read(SCOPE_KEY,{});
  function validScope(values,allowed){const chosen=allowed.filter(x=>Array.isArray(values)&&values.includes(x));return chosen.length?chosen:[...allowed];}
  function validCustomDate(iso){
    if(typeof iso!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(iso))return false;
    const t=Date.parse(iso+'T00:00:00Z');
    return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===iso;
  }
  function cleanCustomDates(values){return [...new Set((Array.isArray(values)?values:[]).filter(validCustomDate))].sort();}
  let selectedCoaches=validScope(savedScope?.coaches,COACH_ROTATION);
  let selectedDays=Array.isArray(savedScope?.days)?[0,1,2].filter(i=>savedScope.days.includes(i)):[0,1,2];
  let customDates=cleanCustomDates(savedScope?.customDates);
  // Migrate an existing mixed scope once: custom dates take precedence.
  const migratedCustomScope=savedScope?.dateMode!=='exclusive-v828';
  if(migratedCustomScope&&customDates.some(d=>d>=rotationToday())){
    selectedDays=[];rotationEnabled=true;
  }
  const saveScope=()=>put(SCOPE_KEY,{coaches:selectedCoaches,days:selectedDays,customDates,dateMode:'exclusive-v828'});
  function singleDateScope(iso,today){
    return validCustomDate(iso)&&iso>=today?{days:[],customDates:[iso]}:null;
  }
  function mergeSelectedDates(today,relative,custom){
    return [...new Set([...rotationDates(today).filter((_,i)=>relative.includes(i)),...cleanCustomDates(custom).filter(d=>d>=today)])].sort();
  }
  const chosenDates=(today=rotationToday())=>mergeSelectedDates(today,selectedDays,customDates);
  const dateInScope=j=>!!journeyISO(j)&&chosenDates().includes(journeyISO(j));
  const savedCoachRotation=read(COACH_ROTATION_SETTING,null);
  let coachRotationEnabled=savedCoachRotation!==false,rotationPlan=null,freshCoachJourney='';
  const defaults={coachFilter:"ALL",pageSweep:true,smart:true,oldestRepeat:true,order:'SL,3E,3A',seats:1,favorites:[],rac:true,improve:true,sound:true,notify:false,skipDeparted:false,compact:true,threeClickSkip:true};
  const COMPACT_LAYOUT='irctc.diary.compact.layout.v823';
  const firstCompactLayout=read(COMPACT_LAYOUT,false)!==true;
  const DEFAULT_MAIN_SIZE={width:280,height:340},DEFAULT_SIDE_SIZE={width:190,height:340};
  let prefs={...defaults,...read(PREF,{})};
  if(firstCompactLayout)prefs.compact=true;
  if(!["ALL",...CLASSES].includes(prefs.coachFilter))prefs.coachFilter="ALL";
  if(coachRotationEnabled&&(savedCoachRotation===null||!selectedCoaches.includes(prefs.coachFilter)))prefs.coachFilter=selectedCoaches[0];
  if(!coachRotationEnabled&&prefs.coachFilter!=="ALL"&&!selectedCoaches.includes(prefs.coachFilter))prefs.coachFilter="ALL";
  if(!Array.isArray(prefs.favorites))prefs.favorites=[];
  if(!['SL,3E,3A','SL,3A,3E','3E,SL,3A','3E,3A,SL','3A,SL,3E','3A,3E,SL'].includes(prefs.order))prefs.order=defaults.order;
  prefs.seats=Math.min(99,Math.max(1,Math.floor(Number(prefs.seats)||1)));
  let snoozes=new Map((()=>{const x=read(SNOOZE,[]);return Array.isArray(x)?x.filter(e=>Array.isArray(e)&&e.length===2):[];})());
  let cycle={number:1,start:Date.now(),done:new Set()},departures=[],departOverride=new Set(),trendTrain=null;
  let historyIndex=new Map(),indexedHistory=null,lockedKey='',heldKey='',heldMessage='';
  const CHART_WATCH='irctc.diary.chart.watch.v86', CHART_INTERVAL=300000, CHART_EXTRA_LIMIT=3;
  const chartSaved=read(CHART_WATCH,[]), chartWatch=new Map(Array.isArray(chartSaved)?chartSaved.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&Number.isFinite(x[1]?.at)):[]);
  const chartExtraByCycle=new WeakMap();let chartScanAt=0,chartScanJourney='',chartNotice='';
  function chartExtraSet(){if(!chartExtraByCycle.has(cycle))chartExtraByCycle.set(cycle,new Set());return chartExtraByCycle.get(cycle);}
  function chartMark(c){return chartWatch.get(tk(c.journey,c.train));}
  function chartDue(c,now=Date.now()){return !!chartMark(c)&&now-time(c.last)>=CHART_INTERVAL;}
  function chartPriorityPick(cs,now=Date.now()){return cs.filter(c=>chartDue(c,now)).sort((a,b)=>time(a.last)-time(b.last)||a.key.localeCompare(b.key))[0]||null;}
  function chartExtraPick(cs,now=Date.now()){
    const extra=chartExtraSet();if(extra.size>=CHART_EXTRA_LIMIT)return null;
    const c=chartPriorityPick(cs.filter(c=>cycle.done.has(c.key)&&!extra.has(c.key)&&!guidanceSkipped().has(c.key)),now);
    if(c){extra.add(c.key);cycle.done.delete(c.key);lockedKey=c.key;}
    return c;
  }
  let chartToast=null,chartToastTimer=null,chartToastMessage=null;
  function showChartNotice(message){
    // Separate non-interactive notice: never replace a green seat-availability alert.
    if(!chartToast){
      chartToast=document.createElement('div');chartToast.setAttribute('role','status');
      chartToast.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:min(280px,80vw);padding:5px 7px;background:#fff7ed;color:#9a3412;border:2px solid #f59e0b;border-radius:9px;font:bold 13px Arial,sans-serif;box-shadow:0 3px 12px #0003;pointer-events:none;white-space:pre-line';
      const cr=chartToast.attachShadow({mode:'open'});
      cr.innerHTML='<style>:host{font:bold 13px Arial,sans-serif}#chartText{white-space:pre-line;overflow-wrap:anywhere}#chartFontMount{text-align:right}</style><div id="chartFontMount"></div><div id="chartText"></div>';
      chartToastMessage=cr.getElementById('chartText');
      prepareFontRoot(cr);addFontControls('chart',chartToast,cr.getElementById('chartFontMount'));
      chartToast.style.removeProperty('font');document.documentElement.append(chartToast);
    }
    chartToastMessage.textContent=message;chartToast.hidden=false;
    clearTimeout(chartToastTimer);chartToastTimer=setTimeout(()=>{chartToast.hidden=true;},10000);
  }
  function rememberChart(h){
    if(h.status!=='CHART PREPARED'||!h.journey||!h.train||!h.resultTime)return false;
    if(h.resultDate&&h.resultDate!==dates(h.journey)[0])return false;
    const key=tk(h.journey,h.train),prior=chartWatch.get(key);
    const at=Date.parse(h.resultTime);if(!Number.isFinite(at))return false;
    if(prior?.alertRevision===816){
      if(h.resultDate&&!prior.resultDate){chartWatch.set(key,{...prior,resultDate:h.resultDate});put(CHART_WATCH,[...chartWatch]);}
      return false;
    }
    // Older saved watches did not prove that a notification was shown. Re-alert once
    // on a fresh visible observation under this corrected detector.
    chartWatch.set(key,{at:prior?.at||at,journey:h.journey,train:h.train,resultDate:h.resultDate||prior?.resultDate||'',source:h.source||'Displayed result',alertRevision:816});
    if(chartWatch.size>5000)chartWatch.delete(chartWatch.keys().next().value);
    put(CHART_WATCH,[...chartWatch]);
    const detail=h.resultDate?'Journey date matched: '+h.resultDate:'Chart shown on train card; exact chart date not verified';
    chartNotice='CHART PREPARED · '+h.train+' · '+stamp(at)+' IST'+(h.resultDate?'':' · date unverified');
    $('chartStatus').textContent=chartNotice+' · Priority rechecks; seats not confirmed';
    try{showChartNotice('CHART PREPARED — '+h.train+'\n'+detail+'\nPriority watch · seats not confirmed');}catch(e){console.warn('Chart notice failed',e);}
    try{beep('chart');}catch(e){console.warn('Chart sound failed',e);}
    try{sendDesktop('IRCTC chart prepared',h.train+' · '+detail+' · '+clock(at)+' IST. Watch for current availability.');}catch(e){console.warn('Chart desktop notification failed',e);}return true;
  }
  function chartEvidence(date,observations){
    if(!observations.length)return null;
    const verified=date&&observations.find(o=>o.date===date);
    if(verified)return verified;
    // Unattributed visible chart text warrants a notice, not a verified date.
    return observations.find(o=>!o.date)||null;
  }
  function chartDatesInSequence(raw){
    const value=chartText(raw);
    const datePattern=/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g;
    const dateHits=[...value.matchAll(datePattern)],chartHits=[...value.matchAll(new RegExp(chartPattern.source,'g'))];
    return chartHits.map(hit=>{
      const previous=dateHits.filter(d=>d.index<hit.index).at(-1);
      if(!previous)return {date:'',ambiguous:true};
      const between=value.slice(previous.index+previous[0].length,hit.index);
      // Never attach a chart status to an earlier date if a different result or
      // another train/coach heading intervenes. Normal date/status cells are adjacent.
      const unrelated=states(between).length||codes(between).length||/\b(?:TRAIN SCHEDULE|RUNS ON)\b/.test(between);
      return {date:unrelated?'':Number(previous[1])+' '+previous[2],ambiguous:!!unrelated};
    });
  }
  function chartCardEvidence(card,date){
    if(!visible(card)||!hasChart(text(card)))return null;
    const hits=[...card.querySelectorAll('td,th,div,span,strong,p,li,b,label,button,a,small')].filter(e=>{
      const raw=e.textContent||'';return raw.length<=480&&hasChart(raw)&&visible(e)&&hasChart(text(e));
    });
    const leaves=hits.filter(e=>!hits.some(x=>x!==e&&e.contains(x)));
    const observations=[];
    for(const el of leaves.length?leaves:[card]){
      let found=null;
      for(let p=el;p&&p!==card;p=p.parentElement){
        const raw=text(p),dd=dates(raw);
        if(!dd.length)continue;
        // Read ordered date/status pairs, including date and status in adjacent TDs.
        const pairs=chartDatesInSequence(raw);
        const known=pairs.filter(x=>x.date);
        if(known.length){observations.push(...known);found=true;break;}
        if(dd.length===1&&pairs.length===1&&!states(raw.slice(0,raw.toUpperCase().indexOf('CHART'))).length){
          // No reliable preceding date: do not guess from a later date cell.
          found=false;break;
        }
        if(dd.length>1)break;
      }
      if(!found)observations.push({date:'',ambiguous:true});
    }
    // When every occurrence is explicitly dated elsewhere, do not alert for this journey.
    return chartEvidence(date,observations);
  }
  function observeChartDisplayed(){
    if(!running||historyMode||rotationTask||!journey||route()!==journey)return;
    const now=Date.now();if(chartScanJourney===journey&&now-chartScanAt<1000)return;chartScanJourney=journey;chartScanAt=now;
    const date=dates(journey)[0]||'';
    // Chart status is train-level: scan all real train cards, even while a Refresh is in flight,
    // when no coach can be identified, or when a class was excluded from recommendations.
    for(const card of document.querySelectorAll(CARD)){
      const train=name(card);if(!train||SKIP.test(train)||!visible(card))continue;
      const key=tk(journey,train),prior=chartWatch.get(key);
      if(prior?.resultDate&&prior.alertRevision===816)continue;
      const evidence=chartCardEvidence(card,date);
      if(!evidence)continue;
      rememberChart({journey,train,status:'CHART PREPARED',resultDate:evidence.date,resultTime:new Date(now).toISOString(),source:'Visible train card / ordered date-status cells'});
    }
  }
  const skippedByCycle=new WeakMap();
  function guidanceSkipped(){if(!skippedByCycle.has(cycle))skippedByCycle.set(cycle,new Set());return skippedByCycle.get(cycle);}
  const order=()=>prefs.order.split(',');
  const acceptsCoach=c=>selectedCoaches.includes(c)&&(prefs.coachFilter==='ALL'||c===prefs.coachFilter);
  const visibleOrder=()=>order().filter(acceptsCoach);
  const filterLabel=()=>({ALL:'All classes',SL:'Sleeper only', '3A':'3AC only','3E':'3E only'})[prefs.coachFilter];
  const savePrefs=()=>put(PREF,prefs);
  function numericStatus(s){const m=norm(s).match(/^(AVAILABLE|RAC|GNWL|RLWL|PQWL|TQWL|RSWL|RQWL|WL) (\d+)(?:\/(\d+))?$/);return m?{type:m[1],n:Number(m[3]||m[2])}:null;}
  function enough(s){const n=numericStatus(s);return n?.type==='AVAILABLE'&&n.n>=prefs.seats;}
  function movement(a,b){const x=numericStatus(a),y=numericStatus(b);if(!x||!y||x.type!==y.type)return null;return (x.type==='AVAILABLE'?1:-1)*(x.n-y.n);}
  function indexHistory(){if(indexedHistory===history)return historyIndex;historyIndex=new Map();for(const h of history){if(!numericStatus(h.status)&&!h.resultTime)continue;const k=ck(h.journey,h.train,h.coach);if(!historyIndex.has(k))historyIndex.set(k,[]);historyIndex.get(k).push(h);}for(const g of historyIndex.values())g.sort((a,b)=>time(b)-time(a));indexedHistory=history;return historyIndex;}
  function priority(c,now=Date.now()){
    const g=indexHistory().get(c.key)||[],x=numericStatus(g[0]?.status),delta=movement(g[0]?.status,g[1]?.status);
    if(!time(c.last))return 1000;
    const ageMinutes=Math.max(0,(now-time(c.last))/60000);
    let p=Math.min(90,ageMinutes)*2;
    if(prefs.smart&&x){p+=x.type==='AVAILABLE'?(x.n>=prefs.seats?100:45):x.type==='RAC'?65:Math.max(0,55-x.n*2);p+=Math.max(-15,Math.min(20,(delta||0)*3));}
    return p;
  }
  function departureFromCardText(j,raw,resultDate){
    const iso=journeyISO(j),selected=dates(j)[0];
    if(!iso||!selected||resultDate!==selected)return null;
    const m=norm(raw).match(/TRAIN\s*SCHEDULE\s*([01]\d|2[0-3]):([0-5]\d)\s*\|\s*([^|]{1,100}?)\s*\|\s*(?:(?:MON|TUE|WED|THU|FRI|SAT|SUN)[A-Z]*\s*,?\s*)?(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?![A-Z])/);
    if(!m||Number(m[4])+' '+m[5]!==selected)return null;
    const [year,month,day]=iso.split('-').map(Number),utc=Date.UTC(year,month-1,day,+m[1],+m[2]),check=new Date(utc);
    if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return null;
    return {departureAt:utc-330*60000,departureStation:m[3].trim(),departureSource:'Displayed scheduled boarding departure'};
  }
  function currDeparture(j,card,resultDate){return card&&resultDate?departureFromCardText(j,text(card),resultDate):null;}
  function departureLead(at,departureAt){return Number.isFinite(at)&&Number.isFinite(departureAt)?Math.trunc((departureAt-at)/1000):null;}
  function leadLabel(seconds){
    if(!Number.isFinite(seconds))return 'Lead time unavailable';
    if(seconds===0)return 'At scheduled departure';
    const n=Math.abs(seconds),h=Math.floor(n/3600),m=Math.floor(n%3600/60),sec=n%60;
    return h+'h '+String(m).padStart(2,'0')+'m '+String(sec).padStart(2,'0')+'s'+(seconds>0?' before departure':' after scheduled departure');
  }
  function currentDateFromSequence(raw){
    const value=chartText(raw),dd=[...value.matchAll(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g)];
    const tokens=[...value.matchAll(/\bCURR(?:ENT)?[\s_-]*(?:AVBL|AVL|AVAIL(?:ABLE|ABILITY)?)[\s_:/-]*(\d+)\b/g)];
    if(tokens.length!==1)return '';
    const hit=tokens[0],prior=dd.filter(d=>d.index<hit.index).at(-1);
    if(!prior)return '';
    const between=value.slice(prior.index+prior[0].length,hit.index);
    if(states(between).length||codes(between).length||/\b(?:TRAIN SCHEDULE|RUNS ON)\b/.test(between))return '';
    return Number(prior[1])+' '+prior[2];
  }
  function scheduledDeparture(j,card){
    const m=norm(j).match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(20\d{2})\b/);
    if(!m)return null;
    const e=card.querySelector('[data-departure-time],.departure-time,.train-departure-time');
    const raw=e?(e.getAttribute('data-departure-time')||text(e)):'';
    const v=norm(raw).match(/^(?:DEPARTURE(?: TIME)?\s*:?\s*)?([01]\d|2[0-3]):([0-5]\d)$/);
    const t=v||norm(text(card)).match(/\b(?:SCHEDULED DEPARTURE|DEPARTURE TIME)\s*:?\s*([01]\d|2[0-3]):([0-5]\d)\b/);
    if(!t)return null;
    const mo='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(m[2]);
    const d=Date.UTC(+m[3],mo,+m[1],+t[1],+t[2]);
    if(new Date(d).getUTCDate()!==+m[1])return null;
    return d-330*60000;
  }
  function departureLabel(t,now=Date.now()){if(!Number.isFinite(t))return 'Departure time not verified';const n=Math.ceil((t-now)/60000);return n<=0?'Scheduled departure passed': 'Departs in '+Math.floor(n/60)+'h '+n%60+'m (scheduled)';}
  function persistSession(){if(!journey)return;try{const serialized=JSON.stringify({journey,coachFilter:prefs.coachFilter,pageSweep:prefs.pageSweep,trail,review,round:round?{key:round.key,remaining:[...round.remaining]}:null,cycle:{...cycle,done:[...cycle.done],guidanceSkipped:[...guidanceSkipped()]},hold,heldKey,heldMessage,lockedKey,departOverride:[...departOverride],running});sessionStorage.setItem(SESSION,serialized);if(journeyISO(journey))sessionStorage.setItem(SESSION+'.date.'+encodeURIComponent(journey),serialized);}catch{}}
  function restoreSession(j){heldKey='';heldMessage='';cycle={number:1,start:Date.now(),done:new Set()};departOverride=new Set();lockedKey='';try{const dated=journeyISO(j)?sessionStorage.getItem(SESSION+'.date.'+encodeURIComponent(j)):null;const r=JSON.parse(dated||sessionStorage.getItem(SESSION));if(r?.journey!==j)return;running=restoredRunning(r.running,masterPaused);if((r.coachFilter||'ALL')!==prefs.coachFilter||r.pageSweep!==prefs.pageSweep){hold=false;return;}trail=Array.isArray(r.trail)?r.trail.slice(-500):[];review=Number.isInteger(r.review)&&r.review>=0&&r.review<trail.length?r.review:-1;round=r.round&&Array.isArray(r.round.remaining)?{key:r.round.key,remaining:new Set(r.round.remaining)}:null;cycle={number:r.cycle?.number||1,start:r.cycle?.start||Date.now(),done:new Set(r.cycle?.done||[])};for(const key of (Array.isArray(r.cycle?.guidanceSkipped)?r.cycle.guidanceSkipped:[]))guidanceSkipped().add(key);hold=!!r.hold;heldKey=r.heldKey||'';heldMessage=r.heldMessage||'';lockedKey=r.lockedKey||'';departOverride=new Set(r.departOverride||[]);running=restoredRunning(r.running,masterPaused);}catch{}}
  function remember(key){
    if(trail.at(-1)!==key)trail.push(key);
    if(trail.length>500)trail.shift();
  }
  function earlierTrailIndex(entries,index,keys,current){
    let i=index>=0?index-1:entries.length-1;
    // Skip repeated occurrences of the same target, including a manual recheck.
    for(;i>=0;i--)if(entries[i]!==current&&keys.has(entries[i]))return i;
    return -1;
  }
  function previousIndex(keys,current){
    return earlierTrailIndex(trail,review,keys,review>=0?trail[review]:current);
  }
  const queueKeys=()=>new Set(queue.flatMap(t=>t.coaches.map(c=>c.key)));
  const reviewed=()=>review<0?null:queue.flatMap(t=>t.coaches).find(c=>c.key===trail[review]);
  function resetNavigation(){trail=[];review=-1;}
  function updateBack(){
    $('back').disabled=!running||!!active||historyMode||!!rotationTask||previousIndex(queueKeys(),next?.key)<0;
    $('back').textContent=review>=0?'← Back ('+(review+1)+'/'+trail.length+')':'← Back';
    $('next').textContent=review>=0?'Resume next ↓':'Next recommended ↓';
  }
  // Reject disabled controls and avoid layout reads on unrelated descendants.
  const usableControl=e=>!!e&&!e.closest('[disabled],[aria-disabled="true"],.p-disabled,[inert]')&&visible(e)&&getComputedStyle(e).pointerEvents!=='none';
  const refreshLabel=e=>/^REFRESH\s*[↻⟳]?$/.test(norm(e.textContent))||[e.title,e.getAttribute('aria-label')].some(x=>/^REFRESH(?: AVAILABILITY)?$/.test(norm(x)))||(e.matches('button,a,[role=button],.pre-avl,.avl-box,td,span,div')&&visible(e)&&/^REFRESH\s*[↻⟳]?$/.test(norm(text(e))));
  function control(tile){
    const candidates=[tile,...tile.querySelectorAll('*')].filter(e=>refreshLabel(e)&&usableControl(e));
    return candidates.find(e=>e.matches('button,a,[role=button]'))||candidates.find(e=>!candidates.some(x=>x!==e&&e.contains(x)))||null;
  }
  // A loaded availability table replaces the original Refresh tiles with
  // coach tabs. Recognise only the exact visible coach label, not a results
  // cell, fare, booking control, or arbitrary train-card descendant.
  function coachTabLabel(value,coach){
    const v=norm(value);
    const labels={SL:/^SLEEPER\s*\(SL\)$/, '3E':/^AC\s*3\s*ECONOMY\s*\(3E\)$/, '3A':/^AC\s*3\s*TIER\s*\(3A(?:C)?\)$/};
    return !!labels[coach]?.test(v);
  }
  function coachTabControl(tile,coach){
    if(!tile)return null;
    const options=[tile,...tile.querySelectorAll('button,a,[role=tab],[role=button],li,div,span,td,strong')].filter(e=>usableControl(e)&&coachTabLabel(text(e),coach));
    return options.find(e=>e.matches('button,a,[role=tab],[role=button]'))||options.find(e=>!options.some(x=>x!==e&&e.contains(x)))||null;
  }
  function tileOf(el,card,controls=new WeakMap(),classCache=new WeakMap()){
    let best=null;
    for(let p=el;p&&p!==card;p=p.parentElement){
      if(!classCache.has(p))classCache.set(p,codes(text(p)));
      const c=classCache.get(p);if(c.length>1)break;
      if(c.length!==1)continue;if(!CLASSES.includes(c[0]))return null;
      if(!best||p.matches('.pre-avl,.avl-box,td'))best={coach:c[0],el:p};
      if(!controls.has(p))controls.set(p,control(p));const btn=controls.get(p);if(btn)return {coach:c[0],el:p};
    }
    return best;
  }
  function live(j){
    const map=new Map();if(!j)return map;
    for(const card of document.querySelectorAll(CARD)){
      const train=name(card);if(!visible(card)||!train||SKIP.test(train))continue;
      const seenTiles=new Set(),controls=new WeakMap(),classCache=new WeakMap();
      for(const el of card.querySelectorAll('.pre-avl,.avl-box,td,span,div,strong,button')){
        // Restore rendered-text discovery: hidden text must not exclude a real coach.
        if(!visible(el))continue;
        const txt=text(el);if(txt.length>180)continue;const cs=codes(txt);if(cs.length!==1||!CLASSES.includes(cs[0]))continue;
        classCache.set(el,cs);
        const t=tileOf(el,card,controls,classCache);if(!t||seenTiles.has(t.el))continue;seenTiles.add(t.el);
        if(!controls.has(t.el))controls.set(t.el,control(t.el));
        const btn=controls.get(t.el),key=ck(j,train,t.coach),score=(btn?16:0)+(t.el.matches('.pre-avl,.avl-box,td')?4:0)+(t.el.children.length?1:0);
        if(!map.has(key)||map.get(key).score<score)map.set(key,{key,journey:j,train,coach:t.coach,el:t.el,card,btn,score});
      }
    }return map;
  }
  const host=document.createElement('div');host.id='irctc-diary78';host.style.cssText='position:fixed;bottom:12px;right:12px;z-index:2147483646';document.body.append(host);
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>
  *{box-sizing:border-box}[hidden]{display:none!important}section{height:100%;display:flex;flex-direction:column;background:white;color:#172033;border:1px solid #ccd3dc;border-radius:12px;padding:12px;font:13px Arial,sans-serif;box-shadow:0 6px 24px #0003;overflow:hidden}button{border:0;border-radius:6px;padding:7px;background:#edf1f5;color:#172033;cursor:pointer;font-weight:bold}button:disabled{opacity:.45;cursor:default}.bar{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:5px 0}h3{margin:4px 0}#body{min-height:0;flex:1;display:flex;flex-direction:column;overflow:auto}#scroll{min-height:90px;flex:1;overflow:auto}#guide{background:#fff7ed;color:#9a3412;padding:8px;border-radius:6px;font-weight:bold}#info{padding:5px 0}table{border-collapse:separate;border-spacing:0;width:100%;font-size:12px}td,th{padding:7px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}th{position:sticky;top:0;background:#eef2f6;z-index:2}small{display:block;color:#64748b;font-size:10px;margin-top:3px}.train{color:#174b83;background:none;text-decoration:underline;padding:0;text-align:left}.remove{font-size:10px;color:#9f1239;background:#fff1f2;margin-top:6px}.coach{display:flex;justify-content:space-between;gap:6px;padding:5px 0}.green{color:#15803d}.red{color:#b91c1c}.amber{color:#946200}.next{background:#fff7ed}.old{width:max-content;min-width:100%}.old td,.old th{min-width:135px;white-space:nowrap}.old td:first-child,.old th:first-child{position:sticky;left:0;background:white;z-index:3;max-width:210px;white-space:normal}.old th:first-child{background:#eef2f6;z-index:4}#grip{position:absolute;top:0;left:0;width:23px;height:23px;cursor:nwse-resize;touch-action:none;background:#eef2f6;border-radius:10px 0 6px 0;text-align:center;user-select:none}#debug{white-space:pre-wrap;font-size:11px;max-height:90px;overflow:auto}details{margin:4px 0}#classFilters{display:flex;gap:4px;flex-wrap:nowrap}#classFilters button{flex:1;min-width:0}#classFilters button[aria-pressed=true]{background:#174b83;color:white}#classFilters button:disabled{opacity:.6}.muted{color:#64748b}.v6controls{display:flex;flex-wrap:wrap;gap:5px;margin:5px 0}.v6controls button{font-size:11px}select,input[type=number]{max-width:100%;padding:4px;border:1px solid #cbd5e1;border-radius:5px;color:#172033;background:white}#progress{width:100%;height:7px;accent-color:#15803d}#compactCard{padding:8px;background:#f1f5f9;border-radius:8px;margin:5px 0}#compactClasses{display:flex;gap:6px;justify-content:space-between}#compactClasses>div{flex:1;background:white;padding:6px;border-radius:6px}#trendPanel{padding:8px;background:#f8fafc;border-radius:7px;margin:6px 0}#trendPanel svg{width:100%;height:auto}.settings label{display:inline-block;margin:4px}.settings small{font-size:11px}.compact #export,.compact #retry,.compact #scroll,.compact #exclusions,.compact #settings,.compact #progressWrap,.compact #info,.compact #diagnostics{display:none}.compact #compactCard{display:block}#compactCard[hidden]{display:none!important}</style>
  <section><div id="grip" title="Drag to resize">↖</div><div class="bar" style="justify-content:flex-end"><button id="skipTrainNow" title="Skip the whole recommended train for today">Skip train today</button><button id="skipCheck" disabled>Skip recommendation</button><button id="back" title="Go back one more step; repeat until the earliest available recommendation" disabled>← Back</button><button id="compactToggle">Compact</button><button id="history">Show history</button><button id="archive">Availability archive</button><button id="toggleCurr">Curr AVL</button><button id="recoverSaved" title="Read existing saved diary and archive records without deleting anything">Recover saved data</button><button id="enableAlerts">Enable notifications</button><button id="testAlerts">Test alerts</button><button id="expand">Expand</button><button id="reset">Reset size</button><button id="hide">Hide</button></div><h3 style="display:flex;align-items:center;gap:4px;justify-content:space-between"><span>IRCTC Smart Diary V8.37</span><span id="mainFontMount"></span></h3><div class="bar" style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:6px"><label style="font-weight:bold"><input id="rotateDates" type="checkbox"> Auto dates</label><div id="scopeFilters" style="flex-basis:100%;display:grid;gap:2px"><div style="display:flex;flex-wrap:wrap;gap:3px;align-items:center"><b>Coaches:</b><label><input type="checkbox" data-scope-coach="SL">Sleeper</label><label><input type="checkbox" data-scope-coach="3E">3E</label><label><input type="checkbox" data-scope-coach="3A">3AC</label></div><div style="display:flex;flex-wrap:wrap;gap:3px;align-items:center"><b>Dates:</b><label><input type="checkbox" data-scope-day="0">Today</label><label><input type="checkbox" data-scope-day="1">Tomorrow</label><label><input type="checkbox" data-scope-day="2">Day after tomorrow</label></div><details id="customDatePanel" style="margin:1px 0"><summary style="font-weight:bold;cursor:pointer">Select journey date</summary><div class="customDateRow"><input id="customDateInput" type="date" aria-label="Specific journey date"><button id="addCustomDate" type="button">Search date only</button></div><div id="customDateList"></div><button id="customOnly" type="button" title="Return to selected calendar dates only">Custom dates only</button><small id="customDateMessage" role="status"></small></details><small id="scopeSummary" role="status"></small></div><label style="font-weight:bold"><input id="rotateCoaches" type="checkbox"> Auto coaches · SL → 3E → 3AC</label><label style="font-weight:bold"><input id="fixedCursor" type="checkbox"> Fixed cursor alignment</label><label style="font-weight:bold"><input id="protectClicks" type="checkbox"> Block wrong clicks</label><small id="clickGuardStatus" style="flex-basis:100%;color:#9a3412" role="status"></small><button id="resetCursor" type="button">Reset cursor position</button><small id="cursorStatus" style="flex-basis:100%;color:#1e40af" role="status"></small><small id="chartStatus" style="flex-basis:100%;color:#9a3412;font-weight:bold" role="status"></small><small id="rotationStatus" style="flex-basis:100%;color:#1e40af" role="status"></small><button id="rotationResume" hidden>Return to manual checks</button></div><div id="classFilters" class="bar" role="group" aria-label="Recommended coach filter"><button data-filter="ALL">All</button><button data-filter="SL">SL</button><button data-filter="3A">3AC</button><button data-filter="3E">3E</button></div><small id="alertPermission" role="status"></small><small id="mini" hidden></small><div id="body"><div id="info"></div><div id="guide">Waiting for trains</div><div class="bar"><button id="next">Next recommended ↓</button><button id="pause">Pause</button><button id="export">Export CSV</button><button id="retry">Retry guidance</button><button id="resetRouteSkips" title="Restore manual skips, snoozes and temporarily unavailable classes for this journey. Keep verified departed/cancelled trains excluded.">Restore skipped trains</button></div><div class="bar"><label><input id="auto" type="checkbox"> Auto-scroll</label><label><input id="arrow" type="checkbox"> Guidance arrow</label><label><input id="sound" type="checkbox" checked> Sound</label><label title="Skip train for this round after 3 consecutive missed/stuck clicks on the same train"><input id="threeClickSkip" type="checkbox" checked> 3-click skip</label><small id="crossStatus" style="font-weight:bold;color:#15803d"></small></div><div id="progressWrap"><small id="progressText"></small><progress id="progress" value="0" max="1"></progress></div><div id="compactCard" hidden><b id="compactName"></b><small id="compactProgress"></small><div id="compactClasses"></div><div class="v6controls"><button id="compactSkip">Skip today</button><button id="compactTrend">Trends</button><button id="compactFull">Full diary</button></div></div><details id="settings" class="settings"><summary>Smart settings</summary><label><input id="pageSweep" type="checkbox"> Continuous page order (top to bottom, then restart)</label><label><input id="smart" type="checkbox"> Smart ranking (when page order is off)</label><label><input id="oldestRepeat" type="checkbox"> Oldest checked first on repeat rounds</label><label>Class order <select id="order"><option value="SL,3E,3A">SL → 3E → 3AC</option><option value="SL,3A,3E">SL → 3AC → 3E</option><option value="3E,SL,3A">3E → SL → 3AC</option><option value="3E,3A,SL">3E → 3AC → SL</option><option value="3A,SL,3E">3AC → SL → 3E</option><option value="3A,3E,SL">3AC → 3E → SL</option></select></label><label>Minimum seats <input id="seats" type="number" min="1" max="99" value="1" style="width:55px"></label><label><input id="rac" type="checkbox"> RAC tone</label><label><input id="improve" type="checkbox"> Improvement tone</label><label><input id="skipDeparted" type="checkbox"> Skip past scheduled departure (not live status)</label><label><input id="notify" type="checkbox"> Browser notification</label><small>Alt+← Back · Alt+→ Next · Alt+R Retry. Smart ranking is a heuristic, not a confirmation forecast.</small></details><div id="archivePanel" hidden style="padding:8px;border:1px solid #cbd5e1;border-radius:7px;margin:6px 0;max-height:55vh;overflow:auto;flex:none"><div class="bar"><b>Long-term availability archive</b><button id="archiveClose">Close</button></div><small id="archiveState">Opening archive…</small><small>Stored separately from the rolling diary. Export backups to keep data outside Chrome.</small><div class="bar"><button id="archiveRefresh">Refresh archive</button><button id="archiveExport">Export backup JSON</button><button id="archiveCSV">Export archive CSV</button><button id="archivePersist">Protect browser storage</button></div><small id="archivePersistState"></small><label>Restore backup <input id="archiveImport" type="file" accept=".json,application/json"></label><div><label>Train / class / route <select id="archiveSelect" style="width:100%"></select></label></div><div id="archiveContent"></div></div><div id="trendPanel" hidden><div class="bar"><b id="trendTitle"></b><select id="trendClass"><option>SL</option><option>3E</option><option value="3A">3AC</option></select><button id="closeTrend">Close</button></div><div id="trendContent"></div></div><details id="exclusions"><summary id="excludedTitle">Excluded today (IST)</summary><div id="excludedList"></div></details><div id="scroll"><table id="current"><thead><tr><th>Train</th><th>Current availability</th></tr></thead><tbody id="rows"></tbody></table><table id="old" class="old" hidden><thead id="oldHead"></thead><tbody id="oldRows"></tbody></table></div><details id="diagnostics"><summary>Recording diagnostics</summary><small id="autoState"></small><div id="debug"></div></details></div></section>`;
  const $=x=>root.getElementById(x);
  // Reparent existing controls before binding their handlers. Every existing ID,
  // storage key and monitoring action is preserved.
  function arrangeMainPanel(){
    const section=root.querySelector('section'),body=$('body'),title=root.querySelector('h3');
    const oldToolbar=$('back').parentElement,oldRotation=$('rotateDates').closest('.bar'),oldActions=$('next').parentElement,oldToggles=$('auto').closest('.bar');
    const make=(tag,cls,label='')=>{const el=document.createElement(tag);el.className=cls;if(label)el.textContent=label;return el;};
    const block=(cls,...nodes)=>{const d=make('div',cls);d.append(...nodes);return d;};
    const details=(cls,label,...nodes)=>{const d=make('details',cls);d.append(make('summary','',label),...nodes);return d;};
    title.firstElementChild.textContent='IRCTC Diary V8.37';
    title.append($('hide'));
    const actions=block('primaryActions',$('back'),$('next'),$('pause'));
    const secondary=block('secondaryActions',$('skipCheck'),$('skipTrainNow'),$('retry'));
    const ready=make('small','alignmentState','Fixed-cursor guidance · waiting for first coach/Refresh click');ready.id='alignmentState';ready.setAttribute('role','status');
    const monitoring=block('monitoringTop',$('guide'),actions,secondary,ready,$('progressWrap'));
    const rotationToggles=block('scopeToggles',$('rotateDates').parentElement,$('rotateCoaches').parentElement);
    const filters=block('scopeCard',make('b','sectionLabel','Monitoring scope'),$('scopeFilters'),rotationToggles,$('rotationStatus'),$('rotationResume'));
    const desktopLabel=make('label','','');const desktopInput=make('input','','');desktopInput.type='checkbox';desktopInput.id='desktopCursor';desktopLabel.append(desktopInput,document.createTextNode('Windows cursor'));
    const desktopStep=make('input','','');desktopStep.type='number';desktopStep.id='desktopStep';desktopStep.min='50';desktopStep.max='600';desktopStep.step='1';desktopStep.style.width='58px';desktopStep.title='Physical screen pixels per coach';
    const desktopSettings=block('desktopSettings',make('span','','Manual step (px): '),desktopStep);
    const desktopState=make('small','','Windows cursor: off');desktopState.id='desktopState';desktopState.setAttribute('role','status');desktopState.style.cssText='flex-basis:100%;overflow-wrap:anywhere;line-height:1.25;font-weight:bold';desktopSettings.append(desktopState);
    const everyday=block('quickToggles',$('auto').parentElement,$('sound').parentElement,$('protectClicks').parentElement,desktopLabel,desktopSettings);
    const focus=block('focusControls',$('classFilters'),$('fixedCursor').parentElement,$('arrow').parentElement,$('threeClickSkip').parentElement,$('resetCursor'),$('clickGuardStatus'),$('cursorStatus'),$('chartStatus'),$('crossStatus'));
    const tools=block('toolGrid',$('history'),$('archive'),$('toggleCurr'),$('recoverSaved'),$('export'),$('compactTrend'),$('enableAlerts'),$('testAlerts'),$('resetRouteSkips'),$('compactToggle'),$('expand'),$('reset'));
    const more=details('mainMore','More tools & settings',tools,$('alertPermission'),focus,$('settings'),$('exclusions'),$('diagnostics'));
    more.id='mainMore';
    // In compact mode keep just the current coach statuses; the primary buttons
    // above replace the duplicate progress and action row in the compact card.
    body.replaceChildren(monitoring,$('compactCard'),filters,everyday,more,$('info'),$('archivePanel'),$('trendPanel'),$('scroll'));
    oldToolbar.remove();oldRotation.remove();oldActions.remove();oldToggles.remove();
    section.insertBefore(title,section.firstChild.nextSibling);
  }
  arrangeMainPanel();
  // Always-visible master control outside all collapsible diary panels.
  const masterHost=document.createElement('div');masterHost.id='irctcMasterPause';
  masterHost.style.cssText='position:fixed;top:10px;right:12px;z-index:2147483647;pointer-events:auto';
  const masterRoot=masterHost.attachShadow({mode:'open'});
  masterRoot.innerHTML=`<style>[hidden]{display:none!important}button{box-sizing:border-box;min-width:108px;min-height:30px;padding:4px 7px;border:2px solid white;border-radius:10px;background:#b91c1c;color:white;font:900 19px Arial,sans-serif;letter-spacing:.5px;cursor:pointer;box-shadow:0 3px 14px #0005}button.paused{background:#15803d}button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}small{display:block;text-align:center;color:#334155;background:white;border-radius:5px;padding:3px;font:bold 10px Arial,sans-serif}</style><button id="toggle" type="button" aria-pressed="false">Ⅱ PAUSE ALL</button><small id="state" role="status">Monitoring active</small><div id="masterFontMount" style="text-align:right;background:white;border-radius:4px"></div><button id="saveNext" type="button" hidden style="background:#166534;min-width:108px;min-height:28px;margin-top:2px;font-size:16px">SAVE &amp; NEXT →</button>`;
  document.documentElement.append(masterHost);
  const masterButton=masterRoot.getElementById('toggle');
  function paintMaster(){
    const paused=!running;
    masterButton.textContent=paused?'▶ RESUME ALL':checklistBrowse?'▶ RESUME AUTOMATIC':'Ⅱ PAUSE ALL';
    masterButton.classList.toggle('paused',paused||!!checklistBrowse);masterButton.setAttribute('aria-pressed',String(paused));
    masterRoot.getElementById('state').textContent=paused?(rotationTask?'Paused · date transition needs review':'All monitoring paused'):rotationTask?'Date transition / verification':checklistBrowse?'Viewing train · click Resume automatic':'Monitoring active';
    $('pause').textContent=paused?'Resume':checklistBrowse?'Resume auto':'Pause';
    masterRoot.getElementById('saveNext').hidden=paused||!hold||!!active||!!rotationTask||historyMode;
  }
  // Independent, persistent font sizing; only our own panel styles are modified.
  const FONT_KEY='irctc.diary.font.scales.v820';
  let fontScales=read(FONT_KEY,{});
  if(!fontScales||typeof fontScales!=='object'||Array.isArray(fontScales))fontScales={};
  const clampFont=v=>Math.max(0.6,Math.min(2,Math.round((Number.isFinite(v)?v:1)*10)/10));
  if(firstCompactLayout)fontScales={};
  const fontScale=k=>clampFont(Number.isFinite(fontScales[k])?fontScales[k]:0.6);
  function scaleFontCSS(css){
    return css.replace(/(\bfont(?:-size)?\s*:\s*)([^;{}]+)/gi,(all,prop,value)=>prop+value.replace(/(\d+(?:\.\d+)?)px\b/,(_,n)=>'calc('+n+'px * var(--diary-font-scale,1))'));
  }
  function prepareFontRoot(shadow){
    for(const style of shadow.querySelectorAll('style'))style.textContent=scaleFontCSS(style.textContent);
    for(const el of shadow.querySelectorAll('[style]')){
      const raw=el.getAttribute('style');el.setAttribute('style',scaleFontCSS(raw));
    }
    const css=document.createElement('style');
    css.textContent='[hidden]{display:none!important}.diaryFontControls{display:inline-flex!important;align-items:center;justify-content:flex-end;gap:2px;flex:none;white-space:nowrap;float:none;vertical-align:middle;pointer-events:auto;max-width:100%}.diaryFontControls button{float:none!important;display:inline-block!important;min-width:18px!important;min-height:18px!important;width:auto!important;height:auto!important;padding:1px 4px!important;margin:0!important;border:1px solid #cbd5e1!important;border-radius:4px!important;background:#f1f5f9!important;color:#172033!important;font:700 11px Arial!important;line-height:1.2!important;cursor:pointer!important;box-shadow:none!important}.diaryFontControls button:disabled{opacity:.4;cursor:default!important}.diaryFontControls span{font:700 10px Arial!important;color:#475569;white-space:nowrap;float:none!important;display:inline!important;min-width:28px;text-align:center}';
    shadow.append(css);
  }
  function addFontControls(key,scope,mount,onChange){
    const controls=document.createElement('span');controls.className='diaryFontControls';controls.setAttribute('role','group');controls.setAttribute('aria-label','Font size');
    const minus=document.createElement('button'),plus=document.createElement('button'),value=document.createElement('span');
    minus.type=plus.type='button';minus.textContent='−';plus.textContent='+';minus.title='Decrease font size';plus.title='Increase font size';minus.setAttribute('aria-label',minus.title);plus.setAttribute('aria-label',plus.title);
    value.title='Font size percentage';controls.append(minus,value,plus);mount.append(controls);
    function apply(){const scale=fontScale(key);scope.style.setProperty('--diary-font-scale',String(scale));value.textContent=Math.round(scale*100)+'%';minus.disabled=scale<=.6;plus.disabled=scale>=2;onChange?.(scale);}
    function change(e,delta){e.preventDefault();e.stopPropagation();fontScales[key]=clampFont(fontScale(key)+delta);put(FONT_KEY,fontScales);apply();}
    minus.onclick=e=>change(e,-.1);plus.onclick=e=>change(e,.1);apply();return controls;
  }
  const cell=(tag,s='',cls='')=>{const e=document.createElement(tag);e.textContent=s;e.className=cls;return e;};
  const tone=s=>enough(s)?'green':confirmed(s)?'amber':/^(RAC|Awaiting|No result|Not checked)/i.test(s)?'amber':'red';
  const age=t=>!t?'Never checked':Math.floor(Math.max(0,Date.now()-t)/1000)<60?Math.floor(Math.max(0,Date.now()-t)/1000)+'s ago':Math.floor(Math.max(0,Date.now()-t)/60000)+'m ago';
  $('auto').checked=setting(AUTO);$('arrow').checked=setting(ARROW);
  for(const k of ['pageSweep','smart','oldestRepeat','rac','improve','skipDeparted','notify','sound','threeClickSkip'])$(k).checked=!!prefs[k];
  $('order').value=prefs.order;$('seats').value=prefs.seats;
  const PANEL_POS='irctc.diary.panel.positions.v1';
  let panelPositions=read(PANEL_POS,{});if(!panelPositions||typeof panelPositions!=='object'||Array.isArray(panelPositions))panelPositions={};
  const movingPanels=new Set();
  const PANEL_DIMENSIONS='irctc.diary.extra.panel.dimensions.v834';
  let panelDimensions=read(PANEL_DIMENSIONS,{});
  if(!panelDimensions||typeof panelDimensions!=='object'||Array.isArray(panelDimensions))panelDimensions={};
  function validDimensions(d){return Number.isFinite(d?.width)&&d.width>0&&Number.isFinite(d?.height)&&d.height>0;}
  function resizeDimension(start,delta,min,max){
    return Math.round(Math.min(Math.max(1,max),Math.max(min,start+delta)));
  }
  // Separate edge handles plus a corner. Only user drag completion persists a
  // new size; viewport changes merely clamp the rendered size.
  function installPanelResizers(key,el,shadow,options){
    let drag=null;const handles=[];
    const css=document.createElement('style');css.textContent=
      '.diaryResize{position:absolute;z-index:20;background:#94a3b8aa;border-radius:5px;touch-action:none;user-select:none;pointer-events:auto;box-sizing:border-box}.diaryResize:hover,.diaryResize:focus{background:#0d9488}.diaryResize[hidden]{display:none!important}';
    shadow.append(css);
    for(const axis of ['x','y','xy']){
      const h=document.createElement('div');h.className='diaryResize';h.dataset.axis=axis;
      h.title=axis==='x'?'Drag horizontally to resize width':axis==='y'?'Drag vertically to resize height':'Drag diagonally to resize both';
      h.setAttribute('aria-label',h.title);h.style.cursor=axis==='x'?'ew-resize':axis==='y'?'ns-resize':'nwse-resize';
      shadow.append(h);handles.push(h);
      h.addEventListener('pointerdown',e=>{
        if(e.button!==0||drag)return;e.preventDefault();e.stopPropagation();
        const r=el.getBoundingClientRect(),dir=options.direction();
        if(!r.width||!r.height)return;
        drag={id:e.pointerId,axis,x:e.clientX,y:e.clientY,w:r.width,h:r.height,r,dir};
        movingPanels.add(key);h.setPointerCapture(e.pointerId);
      });
      h.addEventListener('pointermove',e=>{
        if(drag?.id!==e.pointerId)return;
        const d=drag,dx=(e.clientX-d.x)*d.dir.x,dy=(e.clientY-d.y)*d.dir.y;
        const maxW=d.dir.x<0?d.r.right-8:innerWidth-d.r.left-8;
        const maxH=d.dir.y<0?d.r.bottom-8:innerHeight-d.r.top-8;
        const prev=options.get();
        options.set({width:d.axis.includes('x')?resizeDimension(d.w,dx,options.minW,maxW):prev.width,height:d.axis.includes('y')?resizeDimension(d.h,dy,options.minH,maxH):prev.height});
        options.apply();
      });
      const finish=e=>{if(drag?.id!==e.pointerId)return;drag=null;movingPanels.delete(key);options.save();sync();};
      for(const ev of ['pointerup','pointercancel','lostpointercapture'])h.addEventListener(ev,finish);
    }
    function sync(){
      const dir=options.direction();for(const h of handles){
        const axis=h.dataset.axis;h.hidden=!!options.hidden?.();
        Object.assign(h.style,{left:'auto',right:'auto',top:'auto',bottom:'auto',width:axis==='x'?'7px':axis==='y'?'46%':'13px',height:axis==='x'?'46%':axis==='y'?'7px':'13px'});
        if(axis.includes('x'))h.style[dir.x<0?'left':'right']='0';else h.style.left='27%';
        if(axis.includes('y'))h.style[dir.y<0?'top':'bottom']='0';else h.style.top='27%';
      }
    }
    sync();return sync;
  }
  function resizableExtra(key,el,shadow,placement,section,hidden=()=>false,direction=()=>({x:1,y:1})){
    const minW=120,minH=75;
    function apply(){
      const d=panelDimensions[key];
      if(validDimensions(d)){
        el.style.width=Math.min(Math.max(1,innerWidth-16),Math.max(minW,d.width))+'px';
        el.style.height=hidden()?'auto':Math.min(Math.max(1,innerHeight-16),Math.max(minH,d.height))+'px';
        if(section){section.style.height=hidden()?'auto':'100%';section.style.maxHeight='none';section.style.overflow='auto';}
      }
      placement?.apply();sync();
    }
    const sync=installPanelResizers(key,el,shadow,{minW,minH,direction,hidden,get:()=>validDimensions(panelDimensions[key])?panelDimensions[key]:{width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height},set:d=>{panelDimensions[key]=d;},apply,save:()=>put(PANEL_DIMENSIONS,panelDimensions)});
    window.addEventListener('resize',apply);
    apply();return apply;
  }
  function validPanelPoint(p){return Number.isFinite(p?.x)&&Number.isFinite(p?.y);}
  function clampPanelPoint(p,w,h,vw,vh){const edge=8;return {x:Math.round(Math.max(edge,Math.min(p.x,Math.max(edge,vw-w-edge)))),y:Math.round(Math.max(edge,Math.min(p.y,Math.max(edge,vh-h-edge))))};}
  function movablePanel(key,el,handle,defaultPlace){
    let dragging=null;
    handle.style.cursor='grab';handle.style.touchAction='none';handle.style.userSelect='none';handle.title='Drag to move this panel; position is saved';
    function apply(){
      if(!validPanelPoint(panelPositions[key])){defaultPlace();return;}
      if(!el.getClientRects().length)return;
      const r=el.getBoundingClientRect(),p=clampPanelPoint(panelPositions[key],r.width,r.height,innerWidth,innerHeight);
      Object.assign(el.style,{left:p.x+'px',top:p.y+'px',right:'auto',bottom:'auto',transform:'none'});
    }
    function store(){put(PANEL_POS,panelPositions);}
    function moveTo(x,y){panelPositions[key]={x,y};apply();}
    function reset(){delete panelPositions[key];defaultPlace();store();}
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0||dragging)return;e.preventDefault();const r=el.getBoundingClientRect();
      dragging={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};movingPanels.add(key);handle.style.cursor='grabbing';handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove',e=>{
      if(dragging?.id!==e.pointerId)return;const r=el.getBoundingClientRect();const p=clampPanelPoint({x:dragging.left+e.clientX-dragging.x,y:dragging.top+e.clientY-dragging.y},r.width,r.height,innerWidth,innerHeight);moveTo(p.x,p.y);
    });
    function finish(e){if(dragging?.id!==e.pointerId)return;dragging=null;movingPanels.delete(key);handle.style.cursor='grab';store();if(key==='main')applySize();}
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(ev,finish);
    window.addEventListener('resize',apply);
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(apply).observe(el);
    return {apply,moveTo,reset,store,custom:()=>validPanelPoint(panelPositions[key])};
  }
  const mainPlacement=movablePanel('main',host,root.querySelector('h3>span'),()=>Object.assign(host.style,{left:'auto',top:'auto',right:'12px',bottom:'12px',transform:'none'}));
  root.querySelector('h3>span').prepend(document.createTextNode('⋮⋮ '));

  // Permanent Curr AVL exact-timestamp log box (IndexedDB forever + localStorage mirror)
  const CURR_DB='irctc.diary.curravl.forever.v1', CURR_STORE='events', CURR_LS='irctc.diary.curravl.mirror.v1';
  const currBox=document.createElement('div');currBox.id='diary78currBox';currBox.style.cssText='position:fixed;top:12px;right:12px;width:210px;max-width:calc(100vw - 16px);z-index:2147483646';document.body.append(currBox);
  const currRoot=currBox.attachShadow({mode:'open'});
  currRoot.innerHTML=`<style>
  *{box-sizing:border-box}[hidden]{display:none!important}
  section{background:#fff;color:#172033;border:2px solid #0d9488;border-radius:7px;box-shadow:0 3px 10px #0002;padding:4px;font:11px Arial,sans-serif;max-height:210px;display:flex;flex-direction:column}
  header{display:flex;align-items:center;gap:4px;font-weight:bold;color:#0f766e;flex-wrap:wrap}
  #currMove{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  button{border:0;background:#f0fdfa;color:#0f766e;border-radius:4px;padding:3px 6px;font:bold 10px Arial,sans-serif;cursor:pointer}
  button:hover{background:#ccfbf1}
  .bar{display:flex;gap:4px;align-items:center;margin:5px 0;flex-wrap:wrap}
  .bar button[aria-pressed=true]{background:#0d9488;color:#fff}
  #currList{overflow:auto;flex:1;min-height:24px;max-height:132px;border-top:1px solid #e2e8f0;margin-top:4px;padding-top:4px}
  .row{padding:2px 0;border-bottom:1px solid #f1f5f9;overflow-wrap:anywhere}
  .ts{display:inline-block;background:#ecfdf5;color:#15803d;font-weight:900;padding:1px 5px;border-radius:4px;font-size:11px}
  .tr{display:block;font-weight:bold;color:#172033;margin-top:2px}
  .st{color:#0f766e;font-weight:bold}
  .sub{display:block;color:#64748b;font-size:9px;margin-top:1px}
  .lead{display:block;color:#166534;font-weight:900;font-size:12px;margin-top:3px}
  #currFoot{color:#64748b;font-size:9px;margin-top:4px}
  </style>
  <section>
    <header><span id="currMove">⋮⋮ Curr AVL Log (0)</span><span id="currFontMount"></span><button id="currCSV" title="Export all saved Curr AVL timestamps as CSV">CSV</button><button id="currJSON" title="Export JSON backup">JSON</button><button id="currFold" title="Collapse or expand">−</button></header>
    <div id="currBody">
      <div class="bar"><button id="currAll" aria-pressed="true">All trains</button><button id="currRoute" aria-pressed="false">This route</button><button id="currReset" title="Reset box position">Reset pos</button><button id="currRecover" title="Reload saved data from local browser storage">Recover saved</button></div>
      <div id="currList"></div>
      <div id="currFoot">Saved forever in IndexedDB</div>
    </div>
  </section>`;
  const currGet=k=>currRoot.getElementById(k);
  const currPlacement=movablePanel('currAvl',currBox,currGet('currMove'),()=>Object.assign(currBox.style,{left:'auto',top:Math.min(102,Math.max(8,innerHeight-180))+'px',right:'12px',bottom:'auto',transform:'none'}));
  let currDB=null,currOpening=null,currMap=new Map(),currFilterRoute=false,currCollapsed=false,currSig='',currLoadError='',recoveryMessage='';
  for(const r of (Array.isArray(read(CURR_LS,[]))?read(CURR_LS,[]):[]))if(r?.id)currMap.set(r.id,r);
  function openCurrDB(){
    if(currDB)return Promise.resolve(currDB);if(currOpening)return currOpening;
    currOpening=new Promise((resolve,reject)=>{let req;try{req=indexedDB.open(CURR_DB,1);}catch(e){reject(e);return;}
      req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(CURR_STORE))db.createObjectStore(CURR_STORE,{keyPath:'id'});};
      req.onsuccess=()=>{currDB=req.result;currDB.onversionchange=()=>{currDB.close();currDB=null;};resolve(currDB);};
      req.onerror=()=>reject(req.error||Error('Curr AVL DB unavailable'));
    }).finally(()=>currOpening=null);
    return currOpening;
  }
  async function persistCurrRecord(r){
    try{const db=await openCurrDB();await new Promise((res,rej)=>{const tx=db.transaction(CURR_STORE,'readwrite');tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.objectStore(CURR_STORE).put(r);});}catch{}
    try{localStorage.setItem(CURR_LS,JSON.stringify([...currMap.values()].sort((a,b)=>b.at-a.at).slice(0,1500)));}catch{}
  }
  async function loadCurrDB(){
    try{
      const db=await openCurrDB();
      const rows=await new Promise((res,rej)=>{const tx=db.transaction(CURR_STORE,'readonly'),req=tx.objectStore(CURR_STORE).getAll();req.onsuccess=()=>res(req.result||[]);req.onerror=()=>rej(req.error);});
      for(const r of rows)if(r?.id){const prior=currMap.get(r.id);currMap.set(r.id,{...prior,...r});}
      currLoadError='';
    }catch(e){currLoadError=e?.message||String(e);}
    for(const h of history){
      if(!currentToken(h.rawResult))continue;
      const seats=currentSeats(h.rawResult)||(confirmed(h.status)?Number(h.status.split(' ')[1]):0);
      if(seats>0)recordCurrAvl({journey:h.journey,train:h.train,trainId:id(h.train),coach:h.coach,seats,resultDate:h.resultDate||'',at:Date.parse(h.resultTime||h.clickTime||h.time)||Date.now()});
    }
    renderCurrBox(true);
  }
  function currSorted(){return [...currMap.values()].sort((a,b)=>b.at-a.at);}
  function recordCurrAvl(entry){
    const seats=Number(entry.seats)||0;if(seats<=0||!entry.train)return;
    const j=entry.journey||route()||'Unknown route',tId=entry.trainId||id(entry.train),coach=entry.coach||'?',rDate=entry.resultDate||dates(j)[0]||'';
    const latestSame=currSorted().find(r=>r.journey===j&&r.trainId===tId&&r.coach===coach&&r.resultDate===rDate);
    const at=Number.isFinite(entry.at)?entry.at:Date.now();
    const verifiedDate=entry.dateVerified===true?entry.resultDate||'':'';
    const dep=currDeparture(j,entry.card,verifiedDate);
    const validDep=dep&&Number.isFinite(dep.departureAt)&&verifiedDate===dates(j)[0];
    if(latestSame&&latestSame.seats===seats){
      // Keep the original historic observation intact. A fresh verified
      // observation may add the first reliable departure lead time.
      if(!validDep||Number.isFinite(latestSame.departureAt)||at<=latestSame.at)return;
    }
    const rec={id:JSON.stringify([at,tId,coach,seats,rDate]),at,stampIST:stamp(at),journey:j,train:entry.train,trainId:tId,coach,seats,status:'CURR_AVBL '+seats,resultDate:rDate,dateVerified:!!verifiedDate,...(validDep?{...dep,leadSeconds:departureLead(at,dep.departureAt)}:{})};
    currMap.set(rec.id,rec);
    persistCurrRecord(rec);
    renderCurrBox(true);
  }
  // V8.8: a positive visible current-availability token must not be archive-only.
  // Use the same deduplication for verified results and the broad visible-result scanner.
  const currentAlertEvents=[];
  const CURRENT_ALERT_GRACE=15000;
  function currentAlertMatch(a,b){
    return a.journey===b.journey&&a.trainId===b.trainId&&a.seats===b.seats&&
      (!a.coach||!b.coach||a.coach===b.coach)&&(!a.date||!b.date||a.date===b.date);
  }
  function claimCurrentAlert(events,entry,now){
    for(let i=events.length-1;i>=0;i--)if(now-events[i].seen>CURRENT_ALERT_GRACE)events.splice(i,1);
    const prior=events.find(a=>currentAlertMatch(a,entry));
    if(prior){prior.seen=now;if(!prior.coach&&entry.coach)prior.coach=entry.coach;if(!prior.date&&entry.date)prior.date=entry.date;return false;}
    events.push({...entry,seen:now});if(events.length>1000)events.shift();return true;
  }
  function notifyCurrentObserved(entry){
    if(!running||historyMode||rotationTask||!entry.journey||!entry.train||!Number.isSafeInteger(entry.seats)||entry.seats<=0)return false;
    const now=Date.now(),coach=entry.coach&&entry.coach!=='?'?entry.coach:'',date=entry.date||'';
    const event={journey:entry.journey,trainId:id(entry.train),seats:entry.seats,coach,date};
    if(!claimCurrentAlert(currentAlertEvents,event,now))return false;
    const coachLabel=coach==='3A'?'3AC':coach||'Class not verified';
    const msg=entry.train+' · '+coachLabel+' · CURR_AVBL-'+String(entry.seats).padStart(4,'0');
    const details=(date?'Displayed date: '+date:'Displayed date not verified')+' · Observed '+stamp(now)+' IST · '+entry.journey+' · Verify before booking';
    try{showSeatAlert('✓ CURRENT AVAILABILITY',msg,details);}catch(e){console.warn('IRCTC current alert display failed',e);}
    try{beep('available');}catch(e){console.warn('IRCTC current alert sound failed',e);}
    try{sendDesktop('IRCTC current availability observed',msg+' · '+(date||'Date not verified')+' · '+clock(now)+' IST');}catch(e){console.warn('IRCTC current alert notification failed',e);}
    return true;
  }
  function scanAllCurrAvl(){
    if(!running||rotationTask||historyMode||!dateInScope(journey||route()))return;
    const j=journey||route();if(!j)return;
    const fallbackDate=dates(j)[0]||'';
    for(const card of document.querySelectorAll(CARD)){
      if(!visible(card))continue;
      const cardText=text(card);
      if(!currentToken(cardText))continue;
      const train=name(card);if(!train)continue;
      const cardCodes=codes(cardText);
      const matches=[];
      for(const el of card.querySelectorAll('td,div,span,strong,p,li,b,label,button,a')){
        const plain=el.textContent||'';if(plain.length>440||!currentToken(plain)||!visible(el))continue;
        const raw=text(el);
        if(raw.length>220||!currentToken(raw))continue;
        matches.push(el);
      }
      const leaves=matches.filter(el=>!matches.some(other=>other!==el&&el.contains(other)));
      for(const el of leaves){
        const seats=currentSeats(text(el));if(seats<=0)continue;
        let coach='',rDate='';
        for(let p=el;p&&p!==card;p=p.parentElement){
          const pt=text(p),cc=codes(pt),dd=dates(pt);
          if(!rDate){const exact=currentDateFromSequence(pt);if(exact)rDate=exact;}
          if(cc.length>1)break;
          if(!coach&&cc.length===1)coach=cc[0];
          if(dd.length>1||coach&&rDate)break;
        }
        if(!coach&&cardCodes.length===1)coach=cardCodes[0];
        // Alert even when the coach/date cannot be attributed with the stricter result matcher.
        // Never claim an inferred fallback date is a verified displayed date.
        if(coach&&!selectedCoaches.includes(coach))continue;
        if(rDate&&!chosenDates().some(d=>{const x=new Date(d+'T00:00:00Z');return x.getUTCDate()+' '+x.toLocaleString('en-GB',{month:'short',timeZone:'UTC'}).toUpperCase()===rDate;}))continue;
        notifyCurrentObserved({journey:j,train,coach,date:rDate,seats});
        recordCurrAvl({journey:j,train,trainId:id(train),coach:coach||'?',seats,resultDate:rDate||fallbackDate,dateVerified:!!rDate,card,at:Date.now()});
      }
    }
  }
  function renderCurrBox(force=false){
    const all=currSorted(),rows=currFilterRoute&&journey?all.filter(r=>r.journey===journey):all;
    const sig=JSON.stringify([all.length,rows.length,rows[0]?.id||'',currFilterRoute,currCollapsed,journey]);
    if(!force&&sig===currSig)return;currSig=sig;
    currGet('currMove').textContent='⋮⋮ Curr AVL Log ('+all.length+')';
    currGet('currBody').hidden=currCollapsed;
    currGet('currFold').textContent=currCollapsed?'+':'−';
    currGet('currAll').setAttribute('aria-pressed',String(!currFilterRoute));
    currGet('currRoute').setAttribute('aria-pressed',String(currFilterRoute));
    const list=currGet('currList');list.replaceChildren();
    if(!rows.length){list.append(cell('div','No Curr AVL seen yet. Any train showing CURR_AVBL will be logged here with exact IST time.','sub'));}
    else for(const r of rows.slice(0,200)){
      const row=cell('div','','row');
      row.append(
        cell('span',r.stampIST+' IST','ts'),
        cell('span',r.train+' · '+(r.coach==='3A'?'3AC':r.coach)+' · ','tr')
      );
      row.lastChild.append(cell('span',r.status,'st'));
      row.append(cell('span',(r.resultDate?r.resultDate+(r.dateVerified===false?' (unverified)':'')+' · ':'')+r.journey,'sub'));
      if(Number.isFinite(r.departureAt)){row.append(cell('span','Scheduled departure: '+stamp(r.departureAt)+' IST'+(r.departureStation?' · '+r.departureStation:''),'sub'),cell('span',leadLabel(r.leadSeconds),'lead'));}
      else row.append(cell('span','Scheduled departure / lead time not verified','sub'));
      list.append(row);
    }
    currGet('currFoot').textContent=all.length+' saved Curr AVL record'+(all.length===1?'':'s')+(rows.length>200?' (showing latest 200; Export has all)':'')+(currLoadError?' · Storage read error: '+currLoadError:'')+(recoveryMessage?' · '+recoveryMessage:'');
    currPlacement.apply();
  }
  currGet('currFold').onclick=()=>{currCollapsed=!currCollapsed;renderCurrBox(true);applyCurrResize();};
  currGet('currAll').onclick=()=>{currFilterRoute=false;renderCurrBox(true);};
  currGet('currRoute').onclick=()=>{currFilterRoute=true;renderCurrBox(true);};
  currGet('currReset').onclick=()=>currPlacement.reset();
  currGet('currCSV').onclick=()=>{
    const rows=currSorted(),quote=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';
    const lines=[['Timestamp IST','Train','Train Number','Class','Status','Seats','Result Date','Journey','Scheduled Departure IST','Departure Station','Lead Seconds','Lead Time','Date Verified'],...rows.map(r=>[r.stampIST,r.train,r.trainId,r.coach==='3A'?'3AC':r.coach,r.status,r.seats,r.resultDate,r.journey,Number.isFinite(r.departureAt)?stamp(r.departureAt):'',r.departureStation||'',Number.isFinite(r.leadSeconds)?r.leadSeconds:'',Number.isFinite(r.leadSeconds)?leadLabel(r.leadSeconds):'',r.dateVerified===true?'Yes':r.dateVerified===false?'No':'Unknown'])];
    archiveDownload('IRCTC_CurrAVL_Forever_Log.csv','\uFEFF'+lines.map(r=>r.map(quote).join(',')).join('\r\n'),'text/csv;charset=utf-8');
  };
  currGet('currJSON').onclick=()=>{archiveDownload('IRCTC_CurrAVL_Forever_Backup.json',JSON.stringify({format:'irctc-curravl-v1',exportedAt:new Date().toISOString(),events:currSorted()},null,2),'application/json');};
  $('toggleCurr').onclick=()=>{currBox.style.display=currBox.style.display==='none'?'block':'none';if(currBox.style.display!=='none'){currCollapsed=false;renderCurrBox(true);applyCurrResize();}};

  const side=document.createElement('div');side.id='diary78overview';side.style.cssText='position:fixed;left:8px;top:115px;z-index:2147483645;pointer-events:none';document.body.append(side);
  const sideRoot=side.attachShadow({mode:'open'});sideRoot.innerHTML=`<style>[hidden]{display:none!important}section{background:#fff;color:#243244;border:1px solid #cbd5e1;border-radius:9px;box-shadow:0 2px 9px #0002;padding:7px;font:10px Arial,sans-serif;height:100%;overflow:auto;box-sizing:border-box;pointer-events:auto}button{border:0;background:#eef2f6;border-radius:4px;padding:3px 6px;font:10px Arial;cursor:pointer}header{display:flex;justify-content:space-between;align-items:center;gap:3px;font-weight:bold}#summary{margin:5px 0;color:#64748b}#items>div{border-top:1px solid #eef2f6;padding:4px 0;overflow-wrap:anywhere}.done,.skip,.failed{color:#b91c1c;text-decoration:line-through}.done.hasSeat{color:#15803d;font-weight:700}.sideResult{display:block;font-size:10px;line-height:1.35;margin-top:2px}.sideResult.good{color:#15803d;font-weight:700}.sideResult.bad{color:#b91c1c}.sideResult.pending{color:#64748b}.sideResult small{color:#64748b;font-size:9px;font-weight:400}.current{color:#c2410c;font-weight:bold}.detail{display:block;color:#64748b;font-size:9px;text-decoration:none}
  #seatBox{margin:6px 0 9px;padding:9px;border:2px solid #16a34a;border-radius:8px;background:#ecfdf5;color:#14532d}
  #seatTitle{display:block;color:#166534;font-size:14px;font-weight:900;line-height:1.3}
  #seatList .seatEntry{padding:8px 0;border-top:1px solid #86efac;overflow-wrap:anywhere}
  #seatList .seatName{font-size:15px;font-weight:900;color:#14532d;line-height:1.25}
  #seatList .seatStatus{font-size:19px;font-weight:900;color:#15803d;display:block;line-height:1.3;margin-top:4px}
  #seatList small{font-size:10px;color:#166534;display:block;line-height:1.3;margin-top:2px}
  #sideGrip{position:absolute;bottom:0;right:0;width:23px;height:23px;z-index:2;background:#dbe4ea;border-radius:6px 0 8px 0;cursor:nwse-resize;touch-action:none;pointer-events:auto;font: bold 17px Arial;display:grid;place-items:center;color:#334155;user-select:none}
  section{padding-bottom:25px}header>span{flex:1}#seatEmpty{color:#166534;font-size:11px;margin-top:5px}
  /* V8.9 compact checklist: one line per train; full detail in tooltip. */
  section{display:flex;flex-direction:column;gap:0;padding:4px 4px 16px;overflow:hidden}
  header{flex:none;min-height:16px;flex-wrap:wrap}header>span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}header button{font-size:9px;padding:2px 4px}
  #summary{flex:none;font-size:9px;line-height:1.15;margin:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #seatBox{flex:0 1 auto;max-height:34%;min-height:24px;margin:3px 0;padding:4px;display:flex;flex-direction:column;overflow:hidden}
  #seatTitle{flex:none;font-size:12px;line-height:1.1}#seatEmpty{font-size:9px;line-height:1.15;margin:1px 0}
  #seatList{min-height:0;overflow:auto}#seatList .seatEntry{padding:2px 0}#seatList .seatName{font-size:11px;line-height:1.1}
  #seatList .seatStatus{font-size:14px;line-height:1.1;margin-top:1px}#seatList small{font-size:8px;line-height:1.1;margin-top:1px}
  #items{flex:1 1 0;min-height:0;display:grid;align-content:start;grid-template-columns:repeat(var(--check-cols,1),minmax(0,1fr));grid-auto-rows:var(--check-row,10px);column-gap:3px;row-gap:0;overflow:auto;font-size:var(--check-font,8px);line-height:1.1}
  #items>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,0.9fr);align-items:center;gap:2px;min-width:0;padding:0;border-top:1px solid #edf1f5;overflow:hidden;line-height:1.1}
  #items>div:hover{background:#f1f5f9}
  #items .checkTrain,#items .checkStatus{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:inherit;line-height:1.1}
  #items .checkStatus{text-align:right}
  #items button.checkTrain{display:block;text-align:left;border:0;border-radius:0;background:transparent;padding:0;font:inherit;cursor:pointer;width:100%;color:inherit}
  #items button.checkTrain.done,#items button.checkTrain.skip,#items button.checkTrain.failed{color:#b91c1c;text-decoration:line-through}
  #items button.checkTrain.hasSeat{color:#15803d;font-weight:700}
  #items button.checkTrain:hover,#items button.checkTrain:focus-visible{text-decoration:underline;outline:1px solid #15803d;outline-offset:-1px}
  #items>div.checkViewed{background:#dcfce7;box-shadow:inset 3px 0 #15803d}
  #items>div.checkViewed .checkTrain{color:#006400!important;font-weight:900!important;text-decoration:none!important;padding-left:4px}
  #browseResume{background:#166534;color:white;font-weight:bold}
  #seatList button.seatName{display:block;text-align:left;padding:0;background:none;border:0;cursor:pointer;width:100%;overflow-wrap:anywhere}
  #seatList button.seatName:hover{text-decoration:underline}
  #items .chartFlag{color:#9a3412;font-weight:900;text-decoration:none;white-space:nowrap}
  /* Current train is highlighted independently from confirmed seat availability. */
  #items>div.checkActive{background:#bbf7d0!important;box-shadow:inset 3px 0 #008000;border-radius:2px}
  #items>div.checkActive .checkTrain{color:#006400!important;font-weight:900!important;text-decoration:none!important;padding-left:4px}
  #items>div.checkActive .checkStatus{font-weight:800}
  #items>div.checkActive .checkingNow{color:#166534;font-weight:900;text-decoration:none}
  #items>div.checkActive:hover{background:#bbf7d0}
  #items .checkStatus .sideResult{display:inline;font-size:inherit;line-height:inherit;margin:0}
  #items .checkStatus .detail{display:inline;font-size:inherit;line-height:inherit}
  #sideGrip{width:16px;height:16px;font-size:13px}
</style><section><header><span id="sideMove">⋮⋮ Train checklist</span><button id="browseResume" hidden title="Continue normal checking">Resume</button><span id="checkFontMount"></span><button id="sideReset" title="Reset checklist size and position">Reset</button><button id="fold" title="Collapse regular checklist">−</button></header><div id="seatBox"><div style="display:flex;align-items:center;justify-content:space-between;gap:2px"><b id="seatTitle">✓ Available trains</b><span id="seatFontMount"></span></div><div id="seatList"></div><div id="seatEmpty">No confirmed seats recorded for this journey.</div></div><div id="summary"></div><div id="items"></div></section><div id="sideGrip" title="Drag bottom-right corner to resize">↘</div>`;
  const sideGet=k=>sideRoot.getElementById(k);let sideSig='',sideCollapsed=false,seatSig='',checklistBrowse=null,browseHeading=null;
  function findChecklistCard(cards,trainId,getName,isVisible){
    const matches=Array.from(cards).filter(card=>isVisible(card)&&id(getName(card))===trainId);
    return matches.length===1?matches[0]:null;
  }
  function clearChecklistBrowse(){
    checklistBrowse=null;browseHeading?.classList.remove('diary78browse');browseHeading=null;
    sideGet('browseResume').hidden=true;sideSig='';paintMaster();
    for(const row of sideGet('items').querySelectorAll('.checkViewed'))row.classList.remove('checkViewed');
  }
  function paintChecklistBrowse(){
    const key=checklistBrowse?.key;
    sideGet('browseResume').hidden=!key;
    for(const row of sideGet('items').children)row.classList.toggle('checkViewed',!!key&&row.dataset.trainKey===key);
    if(key)sideGet('summary').textContent='Viewing '+checklistBrowse.train+' · Resume automatic';
    paintMaster();
  }
  function scrollToChecklistTrain(train){
    const j=route();
    if(rotationTask||!j||j!==journey){sideGet('summary').textContent='Train list changing — try again when loaded';return false;}
    const card=findChecklistCard(document.querySelectorAll(CARD),id(train),name,visible);
    if(!card){sideGet('summary').textContent='Train not currently displayed: '+train;return false;}
    cancel();clearGuide();resetStuck();rotationReady=false;rotationPlan=null;
    clearChecklistBrowse();checklistBrowse={key:tk(j,train),journey:j,train};
    const h=card.querySelector('.train-heading,.train-name')||card;
    browseHeading=h;h.classList.add('diary78browse');
    // Scroll only. Never click a Refresh, booking control or link.
    try{h.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});}
    catch(e){clearChecklistBrowse();sideGet('summary').textContent='Scroll failed: '+e.message;return false;}
    paintChecklistBrowse();$('debug').textContent='Viewing '+train+' · automatic navigation paused';
    return true;
  }
  function resumeChecklistBrowse(){
    if(!checklistBrowse)return false;
    clearChecklistBrowse();cancel();clearGuide();resetStuck();review=-1;scrollError='';scrollRetryAt=0;rotationReady=false;rotationPlan=null;
    if(!running){toggleMasterPause();return true;}
    if(historyMode){historyMode=false;$('history').textContent='Show history';$('current').hidden=false;$('old').hidden=true;}
    if(hold&&!active&&!rotationTask)return saveAvailabilityAndNext();
    draw(true);
    if(!active&&!hold&&!rotationTask){if(next)jump(next);else if(canAdvance())advance();}
    paintMaster();return true;
  }
  sideGet('browseResume').onclick=resumeChecklistBrowse;
  function checklistTrainButton(label,train,cls){
    const b=cell('button',label,cls);b.type='button';b.title='Scroll to '+train;b.setAttribute('aria-label','Scroll to '+train);
    b.onclick=e=>{e.stopPropagation();scrollToChecklistTrain(train);};
    return b;
  }
  const SIDE_SIZE='irctc.diary.side.size.v1';let sideSize=firstCompactLayout?{...DEFAULT_SIDE_SIZE}:read(SIDE_SIZE,{...DEFAULT_SIDE_SIZE}),sideDrag=null,sideFitFrame=0;
  function checklistFit(count,width,height,scale=1){
    const n=Math.max(1,count),w=Math.max(1,width),h=Math.max(0,height);
    const maxCols=Math.max(1,Math.min(4,Math.floor(w/110)));
    let best=null;
    for(let cols=1;cols<=maxCols;cols++){
      const rows=Math.ceil(n/cols),slot=Math.floor(h/rows);
      const minFont=scale<=1?Math.max(4,6.5*scale):9*scale,maxFont=9*scale;
      const font=Math.min(maxFont,Math.floor((slot-1)/1.15*10)/10*(scale<1?scale:1));
      const fit=font>=minFont;
      const actual=Math.max(minFont,font);
      const candidate={cols,font:actual,row:Math.ceil(actual*1.15+1),fit};
      if(candidate.fit)return candidate; // Prefer one full-width column whenever it fits.
      if(!best||candidate.cols>best.cols)best=candidate;
    }
    return best;
  }
  function scheduleChecklistFit(){
    if(sideFitFrame)return;
    sideFitFrame=requestAnimationFrame(()=>{
      sideFitFrame=0;const items=sideGet('items');
      if(items.hidden||!items.clientWidth||!items.clientHeight||!items.children.length)return;
      const fit=checklistFit(items.children.length,items.clientWidth,items.clientHeight,fontScale('checklist'));
      items.style.setProperty('--check-cols',String(fit.cols));
      items.style.setProperty('--check-font',fit.font+'px');
      items.style.setProperty('--check-row',fit.row+'px');
      items.style.overflowY=fit.fit?'hidden':'auto';
      items.style.overflowX='hidden';
      const summary=sideGet('summary');
      summary.title=fit.fit?'All checklist rows fit; hover over a train for its full name, status and times.':'Panel too small for the selected font. Use − or drag its corner to enlarge.';
    });
  }
  function compactChecklistStatus(value){
    const x=String(value||'');
    const exact={'Not checked':'—','Awaiting result':'Loading','No result verified':'Unverified','TRAIN DEPARTED':'Departed','TRAIN CANCELLED':'Cancelled','NOT AVAILABLE':'N/A','UNAVAILABLE':'N/A','CHART PREPARED':'Chart','NOT BOOKABLE':'Not bookable'};
    return exact[x]??x.replace(/^AVAILABLE /,'AVL ');
  }
  if(!Number.isFinite(sideSize?.width)||!Number.isFinite(sideSize?.height))sideSize={...DEFAULT_SIDE_SIZE};
  const sidePlacement=movablePanel('checklist',side,sideGet('sideMove'),()=>Object.assign(side.style,{left:'8px',top:Math.min(115,Math.max(8,innerHeight-160))+'px',right:'auto',bottom:'auto',transform:'none'}));
  function applySideSize(){const top=sidePlacement.custom()?8:Math.min(115,Math.max(8,innerHeight-160));const maxW=Math.max(1,innerWidth-16),maxH=Math.max(1,innerHeight-top-8);side.style.width=Math.min(maxW,Math.max(150,sideSize.width))+'px';side.style.height=Math.min(maxH,Math.max(140,sideSize.height))+'px';sidePlacement.apply();scheduleChecklistFit();}
  function saveSideSize(){put(SIDE_SIZE,sideSize);}
  sideGet('sideReset').onclick=()=>{sidePlacement.reset();sideSize={...DEFAULT_SIDE_SIZE};applySideSize();saveSideSize();};
  sideGet('sideGrip').remove();
  installPanelResizers('checklist',side,sideRoot,{minW:150,minH:140,direction:()=>({x:1,y:1}),get:()=>sideSize,set:d=>{sideSize=d;},apply:applySideSize,save:saveSideSize});
  window.addEventListener('resize',applySideSize);applySideSize();
  if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(scheduleChecklistFit);observer.observe(sideGet('items'));observer.observe(sideGet('seatBox'));}
  sideGet('fold').onclick=()=>{sideCollapsed=!sideCollapsed;sideGet('items').hidden=sideCollapsed;sideGet('summary').hidden=sideCollapsed;sideGet('fold').textContent=sideCollapsed?'+':'−';scheduleChecklistFit();};
  function availableRows(snapshot,records=history){
    const verified=new Map(),newest=new Map();
    for(const h of records){const k=ck(h.journey,h.train,h.coach);if(!newest.has(k)||time(h)>time(newest.get(k)))newest.set(k,h);if(h.resultTime&&(!verified.has(k)||time(h)>time(verified.get(k))))verified.set(k,h);}
    const rows=new Map();
    for(const c of snapshot.values()){
      const k=tk(journey,c.train),h=verified.get(c.key);
      if(!h||!confirmed(h.status)||excluded.has(k)||autoBlocked(c)||snoozes.has(k)||departures.some(d=>d.key===k))continue;
      if(!rows.has(k))rows.set(k,{train:c.train,results:[]});
      rows.get(k).results.push({coach:c.coach,status:h.status,when:h.resultTime,pending:newest.get(c.key)!==h});
    }
    for(const t of rows.values())t.results.sort((a,b)=>CLASSES.indexOf(a.coach)-CLASSES.indexOf(b.coach));
    return [...rows.values()].sort((a,b)=>Math.max(...b.results.map(r=>Date.parse(r.when)))-Math.max(...a.results.map(r=>Date.parse(r.when)))||a.train.localeCompare(b.train));
  }
  function renderAvailable(snapshot){
    const rows=availableRows(snapshot),sig=JSON.stringify([journey,rows]);if(sig===seatSig)return;seatSig=sig;
    sideGet('seatTitle').textContent='✓ Available trains ('+rows.length+')';sideGet('seatEmpty').hidden=!!rows.length;sideGet('seatList').replaceChildren();
    for(const t of rows){const entry=cell('div','','seatEntry');entry.append(checklistTrainButton('✓ '+t.train,t.train,'seatName'));for(const r of t.results){entry.append(cell('b',(r.coach==='3A'?'3AC':r.coach)+' · '+r.status,'seatStatus'),cell('small','Last observed '+stamp(r.when)+' IST'+(r.pending?' · latest check pending / unverified':'')));}sideGet('seatList').append(entry);}
  }
  function checklistCurrent(running,historyMode,hold,active,next,journey,heldKey=''){
    if(!running||historyMode)return null;
    const c=active?.h;
    if(c&&c.journey===journey)return {key:tk(c.journey,c.train),checking:true,coach:c.coach,held:false};
    if(hold){
      try{const [j,train,coach]=JSON.parse(heldKey);if(j===journey&&train)return {key:tk(j,train),checking:false,coach,held:true};}catch{}
      return null;
    }
    return next&&next.journey===journey?{key:tk(next.journey,next.train),checking:false,coach:next.coach,held:false}:null;
  }
  function paintChecklistFocus(line,nameCell,focused){
    if(!focused)return;
    line.classList.add('checkActive');
    line.setAttribute('aria-current','true');
    line.style.setProperty('background','#bbf7d0','important');
    line.style.setProperty('box-shadow','inset 3px 0 #008000','important');
    nameCell.style.setProperty('color','#006400','important');
    nameCell.style.setProperty('font-weight','900','important');
    nameCell.style.setProperty('text-decoration','none','important');
    nameCell.style.setProperty('padding-left','4px','important');
  }
  function overview(snapshot){
    renderAvailable(snapshot);
    const currentTrain=checklistCurrent(running,historyMode,hold,active,next,journey,heldKey);
    const all=new Map();const latestResults=latest();
    for(const card of document.querySelectorAll(CARD)){const train=name(card);if(visible(card)&&train&&!SKIP.test(train))all.set(tk(journey,train),{train,coaches:[]});}
    for(const c of snapshot.values()){const k=tk(journey,c.train);if(!all.has(k))all.set(k,{train:c.train,coaches:[]});if(acceptsCoach(c.coach))all.get(k).coaches.push(c);}
    for(const [k,r] of [...excluded,...autoExcluded])if(r.journey===journey&&!all.has(tk(journey,r.train)))all.set(tk(journey,r.train),{train:r.train,coaches:[]});
    // Keep the active train represented even during a temporary train-card rerender.
    if(active?.h&&active.h.journey===journey&&!all.has(tk(journey,active.h.train))){
      all.set(tk(journey,active.h.train),{train:active.h.train,coaches:[]});
    }
    const rows=[];let checked=0,skipped=0;
    for(const [k,t] of all){const eligible=t.coaches.filter(c=>!autoBlocked(c)),n=eligible.length,d=eligible.filter(c=>cycle.done.has(c.key)).length;const auto=autoExcluded.get(k)||(!n&&[...autoExcluded.values()].find(r=>r.journey===journey&&id(r.train)===id(t.train)&&(!r.coach||acceptsCoach(r.coach))));let state='',note='';
      if(excluded.has(k)||auto||snoozes.has(k)||departures.some(x=>x.key===k)){state='skip';note=auto?.status||(excluded.has(k)?'Skipped today':snoozes.has(k)?'Snoozed':'Scheduled departure passed');skipped++;}
      else if(!n){state='';note='No selected class';}
      else if(d===n){const skipped=eligible.some(c=>guidanceSkipped().has(c.key));const unverified=eligible.some(c=>latestResults.get(c.key)?.status==='No result verified');state=skipped||unverified?'failed':'done';note=skipped?'Skipped guidance · not checked':unverified?'Checked · unverified':'Checked';if(!skipped)checked++;}
      else{state=next&&tk(journey,next.train)===k?'current':'';note=(d+'/'+n+' checked')+(state?' · NEXT':'');}
      if(n<t.coaches.length&&n>0)note+=' · '+(t.coaches.length-n)+' unavailable skipped';
      const results=[];const wholeBlock=autoExcluded.get(k);
      if(wholeBlock){results.push({label:'',status:wholeBlock.status,kind:'bad',when:''});}
      else for(const code of visibleOrder()){
        const key=ck(journey,t.train,code),c=t.coaches.find(c=>c.key===key),block=autoExcluded.get(key),h=latestResults.get(key);
        if(!c&&!block)continue;
        const status=block?.status||h?.status||'Not checked';
        const observed=!!h&&status!=='Awaiting result'&&status!=='No result verified';
        const kind=confirmed(status)?'good':status==='Not checked'||status==='Awaiting result'?'pending':'bad';
        const when=h?clock(h.resultTime||h.clickTime||h.time)+' IST':'';
        const old=observed&&(!cycle.done.has(key)||guidanceSkipped().has(key)||time(h)<cycle.start)&&!block;
        results.push({label:code==='3A'?'3AC':code,status,kind,when:when?(old?'Last ':'')+when:'',old});
      }
      const hasSeat=state==='done'&&results.some(r=>r.kind==='good'&&!r.old);
      const focused=currentTrain?.key===k,checking=focused&&currentTrain.checking;
      if(focused)note+=(checking?' · CHECKING NOW':currentTrain.held?' · SEATS FOUND — PAUSED':' · CURRENT RECOMMENDATION');
      const chart=chartWatch.get(k);if(chart)note+=' · CHART PREPARED'+(chart.resultDate?'':' (date unverified)');
      rows.push({train:t.train,state,note,results,hasSeat,focused,checking,held:focused&&currentTrain.held,currentCoach:focused?currentTrain.coach:'',charted:!!chart});
    }
    side.style.display=journey&&rows.length?'block':'none';sidePlacement.apply();const sig=JSON.stringify([journey,cycle.number,rows]);if(sig===sideSig)return;sideSig=sig;
    sideGet('summary').textContent='Round '+cycle.number+' · '+checked+' checked · '+skipped+' skipped';sideGet('items').replaceChildren();
    for(const r of rows){
      const line=cell('div');line.dataset.trainKey=tk(journey,r.train);
      const prefix=r.focused?'→ ':r.hasSeat?'✓ ':r.state==='done'||r.state==='skip'?'× ':r.state==='failed'?'! ':r.state==='current'?'→ ':'○ ';
      const nameCell=checklistTrainButton(prefix+r.train,r.train,'checkTrain '+r.state+(r.hasSeat?' hasSeat':''));
      paintChecklistFocus(line,nameCell,r.focused);
      const resultsCell=cell('span','','checkStatus');
      line.title=r.train+'\n'+r.note+r.results.map(x=>'\n'+(x.label?x.label+' · ':'')+x.status+(x.when?' · '+x.when:'')).join('');
      line.append(nameCell,resultsCell);
      if(r.charted)resultsCell.append(cell('span','CHART ','chartFlag'));
      if(r.checking){
        resultsCell.append(cell('span',(r.currentCoach==='3A'?'3AC':r.currentCoach)+' · Checking…','checkingNow'));
      }else if(r.focused&&!r.held&&!r.results.some(x=>x.kind==='good')){
        const nextLabel=cell('span',(r.currentCoach==='3A'?'3AC':r.currentCoach)+' · NEXT','checkingNow');
        resultsCell.append(nextLabel);
      }else for(const [i,result] of r.results.entries()){
        if(i)resultsCell.append(document.createTextNode(' / '));
        const showClass=r.results.length>1||prefs.coachFilter==='ALL';
        const item=cell('span',(showClass&&result.label?result.label+' ':'')+compactChecklistStatus(result.status),'sideResult '+result.kind);
        resultsCell.append(item);
      }
      if(!r.results.length&&!r.checking&&(!r.focused||r.held))resultsCell.append(cell('span',r.note,'detail'));
      sideGet('items').append(line);
    }
    side.style.display=journey&&rows.length?'block':'none';
    paintChecklistBrowse();scheduleChecklistFit();
  }
  let customDateUISig='';
  function updateScopeUI(){
    const busy=!!active||!!rotationTask||!!hold,today=rotationToday(),dates=chosenDates(today);
    for(const b of root.querySelectorAll('[data-scope-coach]')){b.checked=selectedCoaches.includes(b.dataset.scopeCoach);b.disabled=busy;}
    for(const b of root.querySelectorAll('[data-scope-day]')){b.checked=selectedDays.includes(Number(b.dataset.scopeDay));b.disabled=busy;}
    $('customDateInput').min=today;$('customDateInput').disabled=busy;$('addCustomDate').disabled=busy;
    $('customOnly').disabled=busy||!customDates.some(d=>d>=today)||!selectedDays.length;
    const sig=JSON.stringify([customDates,today,busy]);
    if(sig!==customDateUISig){
      customDateUISig=sig;const list=$('customDateList');list.replaceChildren();
      for(const d of customDates){
        const row=cell('div','','customDateChip'),label=cell('span',dateLabel(d)+(d<today?' · expired':'')),remove=cell('button','×');
        remove.type='button';remove.title='Remove '+dateLabel(d);remove.setAttribute('aria-label',remove.title);remove.disabled=busy;
        remove.onclick=()=>{if(active||rotationTask||hold)return;const next=customDates.filter(x=>x!==d);
          if(!mergeSelectedDates(rotationToday(),selectedDays,next).length&&d>=rotationToday()){$('customDateMessage').textContent='Keep at least one journey date selected.';return;}
          customDates=next;applyScopeChange();};row.append(label,remove);list.append(row);
      }
      if(!customDates.length)list.append(cell('small','No specific dates added.'));
    }
    $('scopeSummary').textContent=(dates.length===1&&!selectedDays.length?'Only '+dateLabel(dates[0])+' · ':!selectedDays.length&&dates.length?'Specific dates only · ':'')+selectedCoaches.length+' coach(es) × '+dates.length+' date(s) = '+selectedCoaches.length*dates.length+' selected combinations'+(!dates.length?' · Choose a future date to resume':'');
  }
  function updateFilterButtons(){for(const b of root.querySelectorAll('[data-filter]')){b.setAttribute('aria-pressed',String(b.dataset.filter===prefs.coachFilter));b.disabled=!!active||!!rotationTask||(b.dataset.filter!=='ALL'&&!selectedCoaches.includes(b.dataset.filter));}updateScopeUI();}
  function changeScope(){
    if(active||rotationTask||hold){updateScopeUI();return;}
    const coaches=[...root.querySelectorAll('[data-scope-coach]:checked')].map(x=>x.dataset.scopeCoach);
    const days=[...root.querySelectorAll('[data-scope-day]:checked')].map(x=>Number(x.dataset.scopeDay));
    if(!coaches.length||!mergeSelectedDates(rotationToday(),days,customDates).length){updateScopeUI();$('scopeSummary').textContent='Keep at least one coach and journey date selected; use Pause All to stop.';return;}
    selectedCoaches=validScope(coaches,COACH_ROTATION);selectedDays=[0,1,2].filter(i=>days.includes(i));applyScopeChange();
  }
  function applyScopeChange(){
    saveScope();
    clearChecklistBrowse();cancel();clearGuide();resetStuck();rotationReady=false;rotationPlan=null;
    if(coachRotationEnabled&&!selectedCoaches.includes(prefs.coachFilter))prefs.coachFilter=selectedCoaches[0];
    else if(!coachRotationEnabled&&prefs.coachFilter!=='ALL'&&!selectedCoaches.includes(prefs.coachFilter))prefs.coachFilter='ALL';
    savePrefs();resetCoachRound();updateScopeUI();draw(true);if(canAdvance())advance();
  }
  for(const b of root.querySelectorAll('[data-scope-coach],[data-scope-day]'))b.onchange=changeScope;
  function selectOnlyDate(){
    if(active||rotationTask||hold)return;
    const d=$('customDateInput').value,scope=singleDateScope(d,rotationToday());
    if(!scope){$('customDateMessage').textContent='Choose today or a future date.';return;}
    selectedDays=scope.days;customDates=scope.customDates;
    // A direct calendar selection is an explicit request to switch the search
    // immediately. Enable date switching even if automatic dates was disabled.
    rotationEnabled=true;put(ROTATION_SETTING,true);$('rotateDates').checked=true;
    if(coachRotationEnabled)prefs.coachFilter=selectedCoaches[0];
    $('customDateMessage').textContent='Only '+dateLabel(d)+' selected. '+(!running?'Resume All to start.':'Switching directly if needed.');
    applyScopeChange();
  }
  $('customDateInput').onchange=selectOnlyDate;
  $('addCustomDate').onclick=selectOnlyDate;
  $('customOnly').onclick=()=>{
    if(active||rotationTask||hold||!customDates.some(d=>d>=rotationToday()))return;
    selectedDays=[];rotationEnabled=true;put(ROTATION_SETTING,true);$('rotateDates').checked=true;$('customDateMessage').textContent='Monitoring only specific dates.';applyScopeChange();
  };
  for(const b of root.querySelectorAll('[data-filter]'))b.onclick=()=>{
    const f=b.dataset.filter;if(rotationTask||active||(f!=='ALL'&&!selectedCoaches.includes(f)))return;
    if(f===prefs.coachFilter){draw(true);return;}
    if(coachRotationEnabled){coachRotationEnabled=false;put(COACH_ROTATION_SETTING,false);rotationReady=false;rotationPlan=null;}
    cancel();clearGuide();prefs.coachFilter=f;savePrefs();round=null;lockedKey='';resetNavigation();cycle={number:1,start:Date.now(),done:new Set()};hold=false;heldKey='';heldMessage='';scrollError='';scrollRetryAt=0;
    draw(true);if(canAdvance())advance();
  };

  function updatePrefs(){for(const k of ['smart','oldestRepeat','rac','improve','skipDeparted','sound','threeClickSkip'])prefs[k]=$(k).checked;prefs.order=$('order').value;if(round)round.remaining=new Set([...round.remaining].sort((a,b)=>order().indexOf(JSON.parse(a)[2])-order().indexOf(JSON.parse(b)[2])));prefs.seats=Math.min(99,Math.max(1,Math.floor(+$('seats').value||1)));$('seats').value=prefs.seats;savePrefs();lockedKey='';draw(true);if(!hold&&!scrollError)advance();}
  for(const k of ['smart','oldestRepeat','rac','improve','skipDeparted','sound','threeClickSkip','order','seats'])$(k).onchange=updatePrefs;
  $('pageSweep').onchange=()=>{if(active){$('pageSweep').checked=prefs.pageSweep;return;}cancel();clearGuide();prefs.pageSweep=$('pageSweep').checked;savePrefs();round=null;lockedKey='';review=-1;cycle={number:1,start:Date.now(),done:new Set()};scrollError='';scrollRetryAt=0;draw(true);if(canAdvance())advance();};
  const notificationPermission=()=>typeof Notification==='undefined'?'unsupported':Notification.permission;
  let notificationFailure='';
  function alertPermission(){const p=notificationPermission();$('alertPermission').textContent='Desktop alerts: '+(prefs.notify&&p==='granted'?'ON':p==='denied'?'Blocked in Chrome site settings':p==='unsupported'?'Unsupported':'OFF — enable notifications')+(notificationFailure?' · '+notificationFailure:'');$('enableAlerts').textContent=prefs.notify&&p==='granted'?'Notifications ON':'Enable notifications';$('notify').checked=!!prefs.notify;}
  async function enableAlerts(){notificationFailure='';try{prefs.notify=typeof Notification!=='undefined'&&(await Notification.requestPermission())==='granted';}catch(e){prefs.notify=false;notificationFailure='Permission request failed';}savePrefs();alertPermission();}
  $('enableAlerts').onclick=enableAlerts;
  $('notify').onchange=()=>{if($('notify').checked)enableAlerts();else{prefs.notify=false;savePrefs();alertPermission();}};
  function sendDesktop(title,body){if(!prefs.notify||notificationPermission()!=='granted'){alertPermission();return false;}try{new Notification(title,{body});notificationFailure='';alertPermission();return true;}catch(e){notificationFailure='Desktop delivery failed';alertPermission();return false;}}
  const seatAlert=document.createElement('div');seatAlert.id='diary78seatAlert';seatAlert.style.cssText='position:fixed;top:18px;left:50%;transform:translateX(-50%);width:min(310px,90vw);z-index:2147483647;display:none';document.documentElement.append(seatAlert);
  const alertRoot=seatAlert.attachShadow({mode:'open'});alertRoot.innerHTML='<style>section{box-sizing:border-box;background:#f0fdf4;color:#14532d;border:3px solid #16a34a;border-radius:12px;box-shadow:0 5px 24px #0005;padding:14px;font:16px Arial,sans-serif;max-height:calc(100vh - 16px);overflow:auto}strong{font-size:25px;display:block;margin-bottom:6px}button{float:right;border:0;background:#dcfce7;color:#14532d;padding:6px 10px;border-radius:6px;cursor:pointer;font-weight:bold}small{display:block;margin-top:6px;font-size:12px}</style><section role="alert"><button id="saveNext" style="float:none;display:block;width:100%;margin:0 0 9px;padding:12px;background:#166534;color:white;font-size:19px;font-weight:900">Save &amp; Next →</button><button id="dismiss">Dismiss</button><button id="alertReset" title="Reset alert position">Reset position</button><div id="alertMove" style="font-size:12px;font-weight:bold;margin-bottom:8px">⋮⋮ Move alert</div><div id="alertFontMount" style="clear:both;text-align:right"></div><strong id="title"></strong><div id="message"></div><small id="detail"></small></section>';
  const alertPlacement=movablePanel('alert',seatAlert,alertRoot.getElementById('alertMove'),()=>Object.assign(seatAlert.style,{left:'50%',top:'18px',right:'auto',bottom:'auto',transform:'translateX(-50%)'}));
  alertRoot.getElementById('alertReset').onclick=()=>alertPlacement.reset();
  alertRoot.getElementById('dismiss').onclick=()=>seatAlert.style.display='none';
  function showSeatAlert(title,message,detail){alertRoot.getElementById('saveNext').hidden=title==='✓ TEST ALERT';alertRoot.getElementById('title').textContent=title;alertRoot.getElementById('message').textContent=message;alertRoot.getElementById('detail').textContent=detail;seatAlert.style.display='block';applyAlertResize();}
  function availabilityAlert(h){if(currentToken(h.rawResult)&&currentSeats(h.rawResult)>0){notifyCurrentObserved({journey:h.journey,train:h.train,coach:h.coach,date:h.resultDate,seats:currentSeats(h.rawResult)});return;}const title='✓ SEATS AVAILABLE',msg=h.train+' · '+(h.coach==='3A'?'3AC':h.coach)+' · '+h.status;showSeatAlert(title,msg,'Observed '+stamp(h.resultTime)+' IST · '+(currentToken(h.rawResult)?'Current booking · ':'')+h.journey+' · '+(enough(h.status)?'Minimum seats met':'Below your minimum seat setting'));beep('available');sendDesktop('IRCTC seats observed',msg+' · '+clock(h.resultTime)+' IST');}
  $('testAlerts').onclick=async()=>{try{const AC=window.AudioContext||window.webkitAudioContext;if(AC){audio=audio||new AC();await audio.resume();}}catch{}showSeatAlert('✓ TEST ALERT','This is a test, not real ticket availability.','Sound follows your Sound setting. Desktop alerts require permission.');beep('available');sendDesktop('IRCTC test alert','Test only — no ticket availability claimed.');};
  alertPermission();
  function setCompact(v){prefs.compact=v;savePrefs();root.querySelector('section').classList.toggle('compact',v);$('compactCard').hidden=false;$('compactToggle').textContent=v?'Full diary':'Compact';applySize();}
  $('compactToggle').onclick=()=>{if(historyMode)$('history').click();setHidden(false);setCompact(!prefs.compact);};
  $('compactFull').onclick=()=>setCompact(false);
  function skipTrain(t,minutes=0){if(!t)return;resetStuck();cancel();lockedKey='';if(minutes){snoozes.set(t.key,Date.now()+minutes*60000);put(SNOOZE,[...snoozes]);}else{excluded.set(t.key,{journey:t.journey,train:t.train,excludedDay:istDay(),source:'explicit-manual'});put(EX,[...excluded]);}if(round?.key===t.key)round=null;if((next&&tk(journey,next.train)===t.key)||t.coaches.some(c=>c.key===heldKey)){hold=false;heldKey='';heldMessage='';}clearGuide();draw(true);advance();}
  function skipTrainThisRound(c){
    if(!c)return 0;
    const k=tk(c.journey,c.train),keys=new Set([ck(c.journey,c.train,c.coach)]);
    for(const item of live(c.journey).values())if(tk(item.journey,item.train)===k&&acceptsCoach(item.coach))keys.add(item.key);
    if(active){active.h.status='No result verified';active=null;save();}
    resetStuck();cancel();lockedKey='';review=-1;hold=false;heldKey='';heldMessage='';
    for(const key of keys){guidanceSkipped().add(key);cycle.done.add(key);}
    if(round?.key===k)round=null;
    clearGuide();scrollError='';guidanceNote='';
    return keys.size;
  }
  const selectedTrain=()=>hold&&heldKey?queue.find(t=>t.coaches.some(c=>c.key===heldKey)):queue.find(t=>t.key===tk(journey,next?.train||active?.h.train||''));
  $('compactSkip').onclick=()=>skipTrain(selectedTrain());
  $('compactTrend').onclick=()=>{const t=selectedTrain();if(t)openTrend(t);};
  function openTrend(t){trendTrain=t;setHidden(false);$('trendPanel').hidden=false;$('trendClass').value=next&&tk(journey,next.train)===t.key?next.coach:t.coaches[0]?.coach||'SL';renderTrend();}
  $('trendClass').onchange=renderTrend;$('closeTrend').onclick=()=>{$('trendPanel').hidden=true;trendTrain=null;};
  function renderTrend(){if(!trendTrain)return;const coach=$('trendClass').value,g=(indexHistory().get(ck(trendTrain.journey,trendTrain.train,coach))||[]).filter(h=>time(h)>0&&istDay(new Date(time(h)))===istDay());$('trendTitle').textContent=trendTrain.train+' · Today';const out=$('trendContent');out.replaceChildren();const valid=g.filter(h=>numericStatus(h.status));if(!valid.length){out.textContent='No comparable numeric observations today.';return;}const type=numericStatus(valid[0].status).type,series=valid.filter(h=>numericStatus(h.status).type===type).reverse(),vals=series.map(h=>numericStatus(h.status).n),min=Math.min(...vals),max=Math.max(...vals);out.append(cell('small',type+' · Best '+(type==='AVAILABLE'?max:min)+' · Worst '+(type==='AVAILABLE'?min:max)+' · '+series.length+' comparable checks'));const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 112');svg.setAttribute('role','img');svg.setAttribute('aria-label',type+' recorded movement');const pts=series.map((h,i)=>[15+(series.length===1?145:(time(h)-time(series[0]))/Math.max(1,time(series.at(-1))-time(series[0]))*290),85-(vals[i]-min)/Math.max(1,max-min)*70]);const line=document.createElementNS(ns,'polyline');line.setAttribute('points',pts.map(p=>p.join(',')).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','#2563eb');line.setAttribute('stroke-width','2');svg.append(line);for(const [x,y] of pts){const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r','2.5');dot.setAttribute('fill','#2563eb');svg.append(dot);}out.append(svg,cell('small',clock(time(series[0]))+' → '+clock(time(series.at(-1)))+' IST · Latest '+valid[0].status),cell('small','Other status types are not combined; observed data only.'));}

  function latest(){const m=new Map();for(const h of history){const k=ck(h.journey,h.train,h.coach);if(!m.has(k)||time(h)>time(m.get(k)))m.set(k,h);}return m;}
  function oldestRepeat(){return !prefs.pageSweep&&prefs.oldestRepeat&&cycle.number>1;}
  const guidanceCooldown=new Map();
  let guidanceNote='';
  function cooling(key,now=Date.now()){const until=guidanceCooldown.get(key)||0;if(until<=now){guidanceCooldown.delete(key);return false;}return true;}
  function deferGuidance(c,reason){if(!c)return;guidanceCooldown.set(c.key,Date.now()+120000);guidanceSkipped().add(c.key);cycle.done.add(c.key);if(round?.key===tk(c.journey,c.train)){round.remaining.delete(c.key);if(!round.remaining.size)round=null;}lockedKey='';cancel();clearGuide();guidanceNote=c.train+' / '+c.coach+' — '+reason+'; deferred 2 min (not checked)';$('debug').textContent=guidanceNote;}
  function eligibilityReason(c,now=Date.now()){
    const k=tk(c.journey,c.train),a=autoBlocked(c);
    if(a&&!a.coach)return 'departed/cancelled';
    if(excluded.has(k))return 'manual skips';
    if((snoozes.get(k)||0)>now)return 'snoozed';
    if(a)return 'unavailable class';
    if(prefs.skipDeparted&&!departOverride.has(k)){const d=scheduledDeparture(c.journey,c.card);if(Number.isFinite(d)&&d<=now)return 'past departure';}
    if(cooling(c.key,now))return 'temporary guidance skips';
    return '';
  }
  function build(snapshot=live(journey)){
    expireExclusions();expireAuto();indexHistory();departures=[];
    let expired=false;for(const [k,v] of snoozes)if(!Number.isFinite(v)||v<=Date.now()){snoozes.delete(k);expired=true;}if(expired)put(SNOOZE,[...snoozes]);
    const l=latest(),m=new Map();let pageIndex=0;
    const now=Date.now();
    for(const c of snapshot.values()){
      if(!acceptsCoach(c.coach))continue;
      const k=tk(journey,c.train),reason=eligibilityReason(c,now);
      if(reason){if(reason==='past departure'&&!departures.some(x=>x.key===k))departures.push({key:k,train:c.train});continue;}
      const d=scheduledDeparture(journey,c.card);
      if(!m.has(k))m.set(k,{key:k,journey,train:c.train,coaches:[],departure:d,pageIndex:pageIndex++});
      m.get(k).coaches.push({...c,last:l.get(c.key)});
    }
    for(const t of m.values()){
      t.coaches.sort((a,b)=>order().indexOf(a.coach)-order().indexOf(b.coach));
      t.oldest=Math.min(...t.coaches.map(c=>time(c.last)));
      t.done=t.coaches.every(c=>cycle.done.has(c.key));
      t.priority=Math.max(...t.coaches.map(c=>priority(c)))+(prefs.favorites.includes(id(t.train))?45:0);
    }
    if(round&&!m.has(round.key))round=null;
    return [...m.values()].sort((a,b)=>Number(b.key===round?.key)-Number(a.key===round?.key)||Number(a.done)-Number(b.done)||(prefs.pageSweep?a.pageIndex-b.pageIndex:(oldestRepeat()?0:(prefs.smart||prefs.favorites.length?b.priority-a.priority:0))||a.oldest-b.oldest||id(a.train).localeCompare(id(b.train))));
  }
  function startRound(t,first){round=t?{key:t.key,remaining:new Set([...(first&&t.coaches.some(c=>c.key===first)?[first]:[]),...t.coaches.filter(c=>!cycle.done.has(c.key)).map(c=>c.key)])}:null;}
  function pick(snapshot){
    if(round){
      const t=queue.find(g=>g.key===round.key);
      const c=[...round.remaining].map(k=>t?.coaches.find(c=>c.key===k&&!cycle.done.has(k))).find(Boolean);
      if(c)return c;
      round=null;queue=build(snapshot);
    }
    if(!queue.length){if(snapshot.size&&rotationBoundary(snapshot))return null;return null;}
    const pending=()=>queue.flatMap(t=>t.coaches).filter(c=>!cycle.done.has(c.key));
    const existing= pending().find(c=>c.key===lockedKey);
    if(existing)return existing;
    // At most three extra manual guidance targets in a round, once per coach.
    // Never interrupt an in-flight result, locked recommendation or seat-found hold.
    if(!hold&&running&&!historyMode&&review<0){
      const extra=chartExtraPick(queue.flatMap(t=>t.coaches));
      if(extra)return extra;
    }
    if(!pending().length){
      if(rotationBoundary(snapshot))return null;
      cycle={number:cycle.number+1,start:Date.now(),done:new Set()};
      lockedKey='';round=null;queue=build(snapshot);
    }
    const remaining=pending();
    if(!remaining.length)return null;
    const locked=remaining.find(c=>c.key===lockedKey);
    if(locked)return locked;
    const chart=chartPriorityPick(remaining);if(chart)return chart;
    const first=queue.find(t=>t.coaches.some(c=>!cycle.done.has(c.key)));
    const candidates=first.coaches.filter(c=>!cycle.done.has(c.key));
    return candidates.sort((a,b)=>(oldestRepeat()?time(a.last)-time(b.last):0)||order().indexOf(a.coach)-order().indexOf(b.coach))[0]||null;
  }
  const css=document.createElement('style');css.textContent=`.diary78target{outline:3px solid #f97316!important;outline-offset:3px!important}.diary78heading{box-shadow:inset 4px 0 #ea580c!important}.diary78browse{outline:3px solid #15803d!important;outline-offset:3px!important}#diary78mark{position:fixed;z-index:2147483647;pointer-events:none!important;border:2px solid #ea580c;border-radius:6px;display:none}#diary78mark:before,#diary78mark:after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#ea580c}#diary78mark:before{width:14px;height:2px}#diary78mark:after{height:14px;width:2px}#diary78mark b{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(100% + 5px);background:#c2410c;color:white;padding:6px 9px;white-space:nowrap;border-radius:6px;font: bold 12px Arial}#diary78mark.below b{bottom:auto;top:calc(100% + 5px)}`;document.head.append(css);
  const mark=document.createElement('div');mark.id='diary78mark';const label=cell('b','CLICK REFRESH ▼');mark.append(label);document.body.append(mark);
  let target=null,heading=null,targetKey='',exact=false,targetKind='';
  // V8.33: use the actual coach-row scrollbar; no card transforms or generated input.
  const CURSOR_ALIGN='irctc.diary.cursor.align.v87';
  let cursorAlign=read(CURSOR_ALIGN,true)!==false,cursorAnchor=null,alignRetry=null,alignmentReason='',rowScrollReport='';
  const DESKTOP_CURSOR='irctc.diary.desktop.cursor.v835';
  const storedDesktop=read(DESKTOP_CURSOR,{});
  const validDesktopStep=v=>Math.max(50,Math.min(600,Math.round(Number(v)||225)));
  let desktopCursor=storedDesktop?.enabled===true,desktopStep=validDesktopStep(storedDesktop?.step),desktopAnchor=null;
  let desktopSession=Math.random().toString(36).slice(2,12),desktopOriginalTitle=document.title;
  const desktopPrefix=/^IRD(?:835-[a-z0-9]+-(?:SL|3E|3A)-\d+-(?:READY|WAIT)|837-[a-z0-9]+-(?:SL|3E|3A)-\d+-\d+-\d+-\d+-(?:READY|WAIT)-(?:ON|OFF)) \| /;
  let desktopPointer=null;
  function desktopSave(){put(DESKTOP_CURSOR,{enabled:desktopCursor,step:desktopStep});}
  function desktopPhysical(p,ratio=window.devicePixelRatio||1){
    return {x:Math.max(0,Math.round(p.x*ratio)),y:Math.max(0,Math.round(p.y*ratio))};
  }
  function desktopTargetPoint(button){
    if(!desktopAnchor||!button||!usableControl(button))return null;
    const r=button.getBoundingClientRect();
    return {x:r.left+r.width/2,y:desktopAnchor.y};
  }
  function desktopTitle(state=false){
    const original=document.title.replace(desktopPrefix,'');
    if(original!==desktopOriginalTitle)desktopOriginalTitle=original;
    if(!desktopCursor){if(desktopPrefix.test(document.title))document.title=desktopOriginalTitle;return;}
    const coach=CLASSES.includes(prefs.coachFilter)?prefs.coachFilter:'SL';
    const ready=state?.ready===true;
    const p=ready?desktopPhysical(state.point):{x:0,y:0};
    const m=desktopPointer?desktopPhysical(desktopPointer):{x:0,y:0};
    const on=ready&&desktopPointer&&cursorContains(target.getBoundingClientRect(),desktopPointer)&&verifiedGuardTarget(document.elementFromPoint(desktopPointer.x,desktopPointer.y),next);
    const title='IRD837-'+desktopSession+'-'+coach+'-'+p.x+'-'+p.y+'-'+m.x+'-'+m.y+'-'+(ready?'READY':'WAIT')+'-'+(on?'ON':'OFF')+' | '+desktopOriginalTitle;
    if(document.title!==title)document.title=title;
  }
  function desktopExpectedPoint(coach){return desktopTargetPoint(target);}
  function desktopReadiness(){
    const wait=reason=>({ready:false,reason});
    if(!desktopCursor)return wait('Windows cursor off');
    if(!running)return wait('Monitoring paused');
    if(hold)return wait('Seats found; monitoring held');
    if(active)return wait('Availability result loading');
    if(rotationTask||rotationReady)return wait('Coach/date transition in progress');
    if(historyMode||checklistBrowse||review>=0)return wait('History or manual review open');
    if(!coachRotationEnabled||!$('auto').checked)return wait('Enable Auto coaches and Auto-scroll');
    if(document.hidden||!document.hasFocus())return wait('Browser page not focused');
    if(!dateInScope(journey)||route()!==journey)return wait('Journey/date not verified');
    if(!desktopAnchor)return wait('Make one manual coach/Refresh click to calibrate');
    if(!next||!target||!exact||targetKey!==next.key||prefs.coachFilter!==next.coach)return wait('Waiting for verified next coach control');
    const p=desktopTargetPoint(target);
    if(!validCursorAnchor(p))return wait('Actual target outside viewport; follow arrow');
    if(!usableControl(target)||!cursorContains(target.getBoundingClientRect(),p))return wait('Coach control not vertically aligned');
    const hit=document.elementFromPoint(p.x,p.y);
    if(!hit||!(hit===target||target.contains(hit)))return wait('Target covered by '+(hit?.id||hit?.tagName||'page boundary'));
    if(!verifiedGuardTarget(hit,next))return wait('Train/coach verification did not match');
    const q=desktopPhysical(p);
    return {ready:true,point:p,reason:coachLabel(next.coach)+' verified · actual target X '+q.x+' px'};
  }
  function desktopReady(){return desktopReadiness().ready;}
  function updateDesktopSignal(){
    const state=desktopReadiness(),el=$('desktopState');
    if(el){
      const msg=desktopCursor?(state.ready?'READY · ':'WAIT · ')+state.reason:'Windows cursor: off';
      if(el.textContent!==msg)el.textContent=msg;
      el.style.color=state.ready?'#166534':desktopCursor?'#9a3412':'#64748b';
    }
    desktopTitle(state);
  }
  document.addEventListener('pointermove',e=>{if(e.isTrusted&&e.pointerType==='mouse')desktopPointer={x:e.clientX,y:e.clientY};},true);
  document.documentElement.addEventListener('pointerleave',()=>{desktopPointer=null;desktopTitle(false);});
  $('desktopCursor').checked=desktopCursor;$('desktopStep').value=desktopStep;
  $('desktopCursor').onchange=()=>{
    desktopCursor=$('desktopCursor').checked;desktopAnchor=null;desktopSession=Math.random().toString(36).slice(2,12);
    desktopSave();desktopTitle(false);resetCursorAnchor(desktopCursor?'Windows cursor enabled · make a manual coach click to calibrate':'Windows cursor off');
    if(canAdvance())advance();
  };
  $('desktopStep').onchange=()=>{
    desktopStep=validDesktopStep($('desktopStep').value);$('desktopStep').value=desktopStep;
    desktopAnchor=null;desktopSession=Math.random().toString(36).slice(2,12);desktopSave();desktopTitle(false);resetCursorAnchor('Cursor step changed · recalibrate with a manual click');
    if(canAdvance())advance();
  };
  function cursorStatus(message){$('cursorStatus').textContent=message;const el=$('alignmentState');if(el){el.textContent=message;el.dataset.ready=String(message.startsWith('Aligned'));}}
  function resetCursorAnchor(message='Click a real coach tab or Refresh to set the fixed position.'){
    clearTimeout(alignRetry);alignRetry=null;cursorAnchor=null;desktopAnchor=null;desktopPointer=null;desktopSession=Math.random().toString(36).slice(2,12);rowScrollReport='';desktopTitle(false);cursorStatus(cursorAlign||desktopCursor?message:'Fixed cursor alignment off.');
  }
  function validCursorAnchor(p,w=innerWidth,h=innerHeight){
    return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=8&&p.y>=8&&p.x<=w-8&&p.y<=h-8;
  }
  function cursorOffset(rect,p){return {x:p.x-(rect.left+rect.width/2),y:p.y-(rect.top+rect.height/2)};}
  function cursorContains(rect,p){return p.x>=rect.left+1&&p.x<=rect.right-1&&p.y>=rect.top+1&&p.y<=rect.bottom-1;}
  function captureCursorAnchor(e,button,coach){
    if((!cursorAlign&&!desktopCursor)||(!desktopCursor&&cursorAnchor)||e.detail===0||!usableControl(button))return;
    const p={x:e.clientX,y:e.clientY};
    if(!validCursorAnchor(p)||!cursorContains(button.getBoundingClientRect(),p))return;
    cursorAnchor=p;if(desktopCursor&&CLASSES.includes(coach)){desktopAnchor={...p,coach};desktopPointer=p;}cursorStatus('Fixed point saved: '+Math.round(p.x)+', '+Math.round(p.y)+' · manual click');
  }
  function coachScrollRow(card,button){
    // The train's own horizontal scrollbar is the only X-axis movement.
    // Prefer the nearest visible overflowing ancestor containing several
    // coach labels. Do not scroll the page sideways or move DOM elements.
    for(let el=button.parentElement;el&&el!==card;el=el.parentElement){
      const style=getComputedStyle(el);
      if(/^(auto|scroll|overlay)$/.test(style.overflowX)&&el.scrollWidth>el.clientWidth+1&&codes(text(el)).length>=2)return el;
    }
    return null;
  }
  function desiredRowLeft(row,rect,p){
    const max=Math.max(0,row.scrollWidth-row.clientWidth);
    const desired=row.scrollLeft+(rect.left+rect.width/2-p.x);
    return Math.min(max,Math.max(0,desired));
  }
  function scrollCoachRow(row,button,p){
    const from=row.scrollLeft,max=Math.max(0,row.scrollWidth-row.clientWidth);
    const to=desiredRowLeft(row,button.getBoundingClientRect(),p);
    row.scrollTo({left:to,behavior:'instant'});
    return {from,to:row.scrollLeft,max};
  }
  function alignPageY(button,p){
    for(let el=button.parentElement;el&&el!==document.body&&el!==document.documentElement;el=el.parentElement){
      const style=getComputedStyle(el);
      if(/^(auto|scroll|overlay)$/.test(style.overflowY)&&el.scrollHeight>el.clientHeight+1){
        const r=button.getBoundingClientRect();
        el.scrollBy({top:r.top+r.height/2-p.y,behavior:'instant'});
      }
    }
    const r=button.getBoundingClientRect();
    window.scrollBy({top:r.top+r.height/2-p.y,behavior:'instant'});
  }
  function alignmentDetails(button){
    if(!cursorAnchor)return 'First manual coach or Refresh click has not established a fixed point';
    if(!button||!usableControl(button))return 'Refresh control unavailable';
    const r=button.getBoundingClientRect(),d=cursorOffset(r,cursorAnchor);
    if(!cursorContains(r,cursorAnchor))return 'Target offset '+Math.round(d.x)+'px X / '+Math.round(d.y)+'px Y';
    const hit=document.elementFromPoint(cursorAnchor.x,cursorAnchor.y);
    if(!hit)return 'Fixed point outside rendered content';
    if(hit!==button&&!button.contains(hit))return 'Fixed point covered by '+(hit.id||hit.tagName||'page element');
    return 'Train / coach verification did not match';
  }
  function alignCursorTarget(card,button){
    alignmentReason='';rowScrollReport='';
    if(desktopCursor){
      if(!desktopAnchor||!button||!usableControl(button)||!card.contains(button)){alignmentReason='Windows cursor: make a manual coach click to calibrate';return false;}
      alignPageY(button,desktopAnchor);const p=desktopTargetPoint(button);
      rowScrollReport='Windows cursor · actual coach centre';
      if(validCursorAnchor(p)&&cursorContains(button.getBoundingClientRect(),p))return true;
      alignmentReason='Actual coach target not visible or vertically aligned';return false;
    }
    if(!cursorAlign||!cursorAnchor||!button||!usableControl(button)||!card.contains(button)){alignmentReason=alignmentDetails(button);return false;}
    if(!validCursorAnchor(cursorAnchor)){resetCursorAnchor();alignmentReason='Fixed point invalid after window resize';return false;}
    const p=cursorAnchor;
    alignPageY(button,p);
    const row=coachScrollRow(card,button);
    if(row){
      const m=scrollCoachRow(row,button,p);
      rowScrollReport='Row '+Math.round(m.to)+'/'+Math.round(m.max)+' px (Δ '+Math.round(m.to-m.from)+')';
    }else rowScrollReport='No horizontal coach scrollbar detected';
    if(cursorHitVerified(button))return true;
    if(cursorContains(button.getBoundingClientRect(),p))return true; // overlays are checked after positioning
    const d=cursorOffset(button.getBoundingClientRect(),p);
    alignmentReason=rowScrollReport+' · Remaining '+Math.round(d.x)+'px X / '+Math.round(d.y)+'px Y';
    if(row&&(row.scrollLeft<=1||row.scrollLeft>=row.scrollWidth-row.clientWidth-1))alignmentReason+=' · Scroll limit';
    return false;
  }
  function cursorHitVerified(button){
    const p=desktopCursor?desktopExpectedPoint(next?.coach):cursorAnchor;
    if(!p||!button||!cursorContains(button.getBoundingClientRect(),p))return false;
    const hit=document.elementFromPoint(p.x,p.y);
    return !!hit&&(hit===button||button.contains(hit))&&!!next&&verifiedGuardTarget(hit,next);
  }
  $('fixedCursor').checked=cursorAlign;
  $('fixedCursor').onchange=()=>{
    cursorAlign=$('fixedCursor').checked;put(CURSOR_ALIGN,cursorAlign);resetCursorAnchor();
    if(!active&&!rotationTask&&running&&!hold&&!historyMode&&next)jump(next);
  };
  $('resetCursor').onclick=()=>{
    resetCursorAnchor();if(!active&&!rotationTask&&running&&!hold&&!historyMode&&next)jump(next);
  };
  resetCursorAnchor();
  function clearGuide(){clearTimeout(alignRetry);alignRetry=null;desktopTitle(false);side.style.visibility='visible';target?.classList.remove('diary78target');heading?.classList.remove('diary78heading');target=null;heading=null;targetKey='';targetKind='';mark.style.display='none';}
  function position(){
    if(checklistBrowse||!running||active||historyMode||!visible(target)){mark.style.display='none';side.style.visibility='visible';return;}
    const r=target.getBoundingClientRect();const sr=side.getBoundingClientRect();side.style.visibility=!movingPanels.has('checklist')&&r.right>sr.left&&r.left<sr.right&&r.bottom>sr.top&&r.top<sr.bottom?'hidden':'visible';if(!$('arrow').checked){mark.style.display='none';return;}if(r.bottom<=0||r.top>=innerHeight||r.right<=0||r.left>=innerWidth){mark.style.display='none';return;}
    const below=r.top<65;mark.classList.toggle('below',below);label.textContent=(targetKind==='tab'?'SELECT '+coachLabel(next?.coach||''):exact?'CLICK REFRESH':'CHECK COACH')+(below?' ▲':' ▼');
    Object.assign(mark.style,{display:'block',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  }
  function jump(c){
    if(expireExclusions()){draw(true);return false;}
    if(checklistBrowse||rotationTask||!c||!acceptsCoach(c.coach)||active||!running||historyMode||c.key!==next?.key||excluded.has(tk(c.journey,c.train))||autoBlocked(c))return false;
    const found=live(journey).get(c.key);if(!found||route()!==journey||id(name(found.card))!==id(c.train)||codes(text(found.el)).join()!==c.coach){clearGuide();$('debug').textContent='Exact target not recognized: '+c.train+' / '+c.coach;return false;}
    // The screenshot's loaded-results layout has clickable coach tabs, not
    // separate Refresh labels. Both are legitimate manual guidance targets.
    const refresh=usableControl(found.btn)?found.btn:null;
    const tab=!refresh?coachTabControl(found.el,c.coach):null;
    const button=refresh||tab;
    const destination=button||found.el;
    if(!visible(destination)){clearGuide();return false;}
    clearGuide();target=destination;exact=!!button;targetKind=refresh?'refresh':tab?'tab':'unknown';targetKey=c.key;heading=found.card.querySelector('.train-heading,.train-name');heading?.classList.add('diary78heading');target.classList.add('diary78target');
    try{if((!desktopCursor&&!cursorAlign)||!cursorAnchor||!button)target.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});}catch(e){clearGuide();$('debug').textContent='Scrolling failed: '+e.message;return false;}
    let aligned=false;try{if(button)aligned=alignCursorTarget(found.card,button);}catch(e){alignmentReason='Native scroll failed: '+e.message;}
    if(cursorAlign&&!cursorAnchor)cursorStatus(coachLabel(c.coach)+' selected · waiting for first manual coach/Refresh click');
    if(cursorAlign&&cursorAnchor&&!button)cursorStatus(coachLabel(c.coach)+' selected · coach/Refresh control not found');
    let r=target.getBoundingClientRect();const p=host.getBoundingClientRect();
    if(!movingPanels.has('main')&&!$('body').hidden&&r.right>p.left&&r.left<p.right&&r.bottom>p.top&&r.top<p.bottom)setHidden(true);
    position();
    if(aligned){if(cursorHitVerified(button))cursorStatus('Aligned · '+coachLabel(c.coach)+' · '+rowScrollReport+' · manual click ready');else cursorStatus(coachLabel(c.coach)+' selected · '+rowScrollReport+' · '+alignmentDetails(button));}
    else if(cursorAlign&&cursorAnchor&&button){cursorStatus(coachLabel(c.coach)+' selected · '+(alignmentReason||alignmentDetails(button))+' · follow arrow');}
    if(review<0){remember(c.key);lockedKey=c.key;}updateBack();persistSession();
    position();requestAnimationFrame(position);
    // One bounded recheck after the coach/table redraw. Never generate input.
    if(button&&(cursorAlign||desktopCursor)&&cursorAnchor)scheduleAlignmentCheck(c,button,found.card);
    updateDesktopSignal();
    $('debug').textContent='Guidance: '+c.train+' / '+c.coach+(targetKind==='tab'?' / Coach tab':exact?' / Refresh':' / Control not identified; use actual IRCTC control or Skip recommendation');scrollError='';return true;
  }
  function scheduleAlignmentCheck(c,button,card){
    clearTimeout(alignRetry);
    const key=c.key;
    // Bounded checks of the existing target only; stop on pause, selection
    // change, result loading or a missing/obstructed control.
    let attempts=0;
    function recheck(){
      alignRetry=null;
      if(!running||active||hold||rotationTask||historyMode||checklistBrowse||next?.key!==key||targetKey!==key)return;
      if(!button.isConnected||!usableControl(button)){cursorStatus('Coach layout changed; waiting for the next page scan.');return;}
      if(cursorHitVerified(button)){cursorStatus('Aligned · '+coachLabel(c.coach)+' · '+rowScrollReport+' · manual click ready');return;}
      if(++attempts<=2){
        try{alignCursorTarget(card,button);}catch(e){alignmentReason='Native scroll failed: '+e.message;}position();
        if(cursorHitVerified(button)){cursorStatus('Aligned · '+coachLabel(c.coach)+' · '+rowScrollReport+' · manual click ready');return;}
        alignRetry=setTimeout(recheck,350);return;
      }
      // Retain the achieved scrollbar position, even at its travel limit.
      position();
      cursorStatus(coachLabel(c.coach)+' selected · '+(alignmentReason||alignmentDetails(button))+' · follow highlighted control');
    }
    alignRetry=setTimeout(recheck,180);
  }
  window.addEventListener('scroll',()=>{if(Math.abs(window.scrollY-stuckScrollY)>5)resetStuck();position();},true);
  window.addEventListener('blur',()=>desktopTitle(false));document.addEventListener('visibilitychange',()=>desktopTitle(false));window.addEventListener('pagehide',()=>{if(desktopPrefix.test(document.title))document.title=desktopOriginalTitle;});window.addEventListener('resize',()=>{resetCursorAnchor('Window resized; click Refresh to set a new fixed point.');position();});
  function cancel(){clearTimeout(timer);timer=null;autoPending=false;autoAttempts=0;autoJourney='';}
  function canAdvance(){return dateInScope(journey)&&!checklistBrowse&&!rotationTask&&!rotationReady&&running&&$('auto').checked&&!active&&!hold&&!historyMode&&review<0;}
  function scheduleAdvance(){
    if(!autoPending||timer!==null||!canAdvance())return;
    timer=setTimeout(()=>{
      timer=null;
      if(!autoPending||!canAdvance()||(route()&&route()!==autoJourney)){cancel();return;}
      draw();
      if(!autoPending||!canAdvance()||journey!==autoJourney)return;
      if(next&&jump(next)){cancel();return;}
      if(++autoAttempts>=3){const failed=next;if(failed){deferGuidance(failed,'Target could not be resolved');draw(true);advance();}else cancel();return;}
      scheduleAdvance();
    },350);
  }
  function advance(){
    cancel();scrollError='';scrollRetryAt=0;
    if(!canAdvance()||!journey)return;
    autoPending=true;autoJourney=journey;scheduleAdvance();
  }
  function groups(){const m=new Map();for(const h of history){const k=ck(h.journey,h.train,h.coach);if(!m.has(k))m.set(k,[]);m.get(k).push(h);}for(const g of m.values())g.sort((a,b)=>time(b)-time(a));return [...m.values()];}
  function renderHistory(){const gs=groups(),n=Math.max(1,...gs.map(g=>g.length));const hr=cell('tr');hr.append(cell('th','Train / Class'));for(let i=0;i<n;i++)hr.append(cell('th',i?'Previous '+i:'Latest'));$('oldHead').replaceChildren(hr);$('oldRows').replaceChildren();for(const g of gs){const tr=cell('tr'),t=cell('td',g[0].train+' · '+g[0].coach);t.append(cell('small',g[0].journey));tr.append(t);for(let i=0;i<n;i++){const h=g[i],td=cell('td');if(h){td.append(cell('small',stamp(h.clickTime||h.time)),cell('b',h.status,tone(h.status)));if(h.resultDate)td.append(cell('small',h.resultDate));}else td.textContent='—';tr.append(td);}$('oldRows').append(tr);}}
  const crossLayer=document.createElement('div');
  crossLayer.id='diary78crossLayer';crossLayer.setAttribute('aria-hidden','true');
  crossLayer.style.cssText='position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483644!important;overflow:hidden!important;display:block!important;opacity:1!important;visibility:visible!important';
  document.documentElement.append(crossLayer);
  const crossCSS=document.createElement('style');
  crossCSS.textContent=`#diary78crossLayer .seatMark{position:absolute!important;pointer-events:none!important;box-sizing:border-box!important;border:3px solid #16a34a!important;border-radius:7px;opacity:1!important;visibility:visible!important;background:transparent!important}#diary78crossLayer .seatMark svg{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;display:block!important;pointer-events:none!important}#diary78crossLayer .seatMark b{position:absolute!important;right:5px!important;top:5px!important;background:#15803d!important;color:white!important;border-radius:5px;padding:5px 9px!important;font:bold 16px Arial,sans-serif!important;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;box-shadow:0 1px 4px #0005}#diary78crossLayer .seatMark em{font:bold 24px Arial,sans-serif!important;vertical-align:middle;margin-right:5px}`;
  document.head.append(crossCSS);
  const crossNodes=new Map();let crossFrame=0;
  function makeCross(){const node=cell('div','','crossMark seatMark');const ns='http://www.w3.org/2000/svg',tick=document.createElementNS(ns,'svg');tick.setAttribute('class','seatTick');tick.setAttribute('viewBox','0 0 100 100');tick.setAttribute('preserveAspectRatio','xMidYMid meet');const path=document.createElementNS(ns,'path');for(const [k,v] of Object.entries({d:'M20 52 L42 74 L82 23',fill:'none',stroke:'#16a34a','stroke-width':'11','stroke-linecap':'round','stroke-linejoin':'round',opacity:'.85'}))path.setAttribute(k,v);tick.append(path);const b=cell('b');b.append(cell('em','✓'),cell('span'));node.append(tick,b);return node;}
  function crossPlans(snapshot,staticOnly=false){
    const plans=new Map(),byCard=new Map(),records=indexHistory();
    if(staticOnly||!journey)return plans;
    for(const c of snapshot.values()){if(!byCard.has(c.card))byCard.set(c.card,[]);byCard.get(c.card).push(c);}
    for(const [card,cs] of byCard){
      if(!card.isConnected||getComputedStyle(card).visibility==='hidden'||!crossRect(card))continue;
      const train=name(card),key=tk(journey,train);
      if(!train||SKIP.test(train)||excluded.has(key)||autoExcluded.has(key)||snoozes.has(key)||departures.some(d=>d.key===key))continue;
      const positives=cs.filter(c=>acceptsCoach(c.coach)).map(c=>({c,h:(records.get(c.key)||[]).find(r=>r.resultTime)})).filter(({c,h})=>!autoBlocked(c)&&confirmed(h?.status));
      if(positives.length){const reason=positives.map(({c,h})=>(c.coach==='3A'?'3AC':c.coach)+' '+h.status+' · '+stamp(h.resultTime)+' IST').join(' | ');plans.set(card,{reason:'Last observed: '+reason});}
    }return plans;
  }
  function crossRect(el){const r=el.getBoundingClientRect();if(r.width>1&&r.height>1)return r;const rs=[...el.children].map(c=>c.getBoundingClientRect()).filter(r=>r.width>1&&r.height>1);if(!rs.length)return null;const left=Math.min(...rs.map(r=>r.left)),top=Math.min(...rs.map(r=>r.top)),right=Math.max(...rs.map(r=>r.right)),bottom=Math.max(...rs.map(r=>r.bottom));return {left,top,right,bottom,width:right-left,height:bottom-top};}
  function positionCrosses(){crossFrame=0;let shown=0;for(const [el,node] of crossNodes){const r=el.isConnected&&getComputedStyle(el).visibility!=='hidden'?crossRect(el):null;const inView=!!r&&r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth;node.style.setProperty('display',inView?'block':'none','important');if(inView){shown++;node.style.left=r.left+'px';node.style.top=r.top+'px';node.style.width=r.width+'px';node.style.height=r.height+'px';}}const status=$('crossStatus');if(status){const value='Green ticks: '+crossNodes.size+' · '+shown+' in view';if(status.textContent!==value)status.textContent=value;}}
  function syncCrosses(snapshot,staticOnly=false){const plan=crossPlans(snapshot,staticOnly);for(const [el,node] of crossNodes)if(!plan.has(el)){node.remove();crossNodes.delete(el);}for(const [el,p] of plan){let node=crossNodes.get(el);if(!node){node=makeCross();crossLayer.append(node);crossNodes.set(el,node);}const label=node.querySelector('span');if(label.textContent!==p.reason)label.textContent=p.reason;}positionCrosses();}
  function queueCrossPosition(){if(!crossFrame)crossFrame=requestAnimationFrame(positionCrosses);}
  window.addEventListener('scroll',queueCrossPosition,true);window.addEventListener('resize',queueCrossPosition);
  function eligibilityCounts(snapshot,now=Date.now()){
    const counts={};let total=0;
    for(const c of snapshot.values()){if(!acceptsCoach(c.coach))continue;total++;const r=eligibilityReason(c,now)||'eligible';counts[r]=(counts[r]||0)+1;}
    return {total,counts};
  }
  function emptyQueueMessage(snapshot){
    if(!journey)return 'Waiting for IRCTC journey heading';
    const {total,counts}=eligibilityCounts(snapshot);
    if(!total)return 'No '+filterLabel().replace(' only','')+' coach detected on the page — check train list';
    const breakdown=Object.entries(counts).map(([k,n])=>n+' '+k).join(' · ');
    return 'No recommendation · '+filterLabel()+' · '+total+' detected · '+breakdown+(counts['eligible']?' · Retry guidance':counts['temporary guidance skips']?' · Temporary target retries resume automatically after cooldown':' · Restore skipped trains to recheck reversible skips');
  }
  function restoreRouteSkips(j){
    let n=0;
    for(const [k,r] of excluded)if(r.journey===j){excluded.delete(k);n++;}
    for(const [k,r] of autoExcluded)if(r.journey===j&&r.coach&&autoReason(r.status)==='class'){autoExcluded.delete(k);n++;}
    for(const [k] of snoozes){try{if(JSON.parse(k)[0]===j){snoozes.delete(k);n++;}}catch{}}
    for(const [k] of guidanceCooldown){try{if(JSON.parse(k)[0]===j){guidanceCooldown.delete(k);n++;}}catch{}}
    put(EX,[...excluded]);put(AUTO_EX,[...autoExcluded]);put(SNOOZE,[...snoozes]);return n;
  }
  $('resetRouteSkips').onclick=()=>{
    if(rotationTask||!journey||active||historyMode)return;
    if(!confirm('Restore manually skipped, snoozed and unavailable classes on this journey? Verified departed/cancelled trains and other journeys stay excluded. No history will be deleted.'))return;
    const restored=restoreRouteSkips(journey);cancel();clearGuide();resetStuck();round=null;review=-1;lockedKey='';hold=false;heldKey='';heldMessage='';scrollError='';guidanceNote='';cycle={number:cycle.number+1,start:Date.now(),done:new Set()};draw(true);$('debug').textContent='Restored '+restored+' saved/temporary skips for this journey. Verified departed/cancelled trains remain excluded.';advance();
  };
  function draw(force=false){
    paintMaster();
    if(!running){$('autoState').textContent='Master pause — monitoring stopped';$('guide').textContent='PAUSED — press Resume All to continue';$('mini').textContent=$('guide').textContent;if(historyMode)renderHistory();persistSession();return;}
    if(rotationTask){renderRotation();return;}
    rotationReady=false;rotationPlan=null;
    alertPermission();updateFilterButtons();const expired=expireExclusions()|expireAuto();if(expired){cancel();clearGuide();force=true;}
    const rawJourney=route();if(!rawJourney&&journey){$('autoState').textContent='Waiting for IRCTC journey heading';syncCrosses(new Map(),true);side.style.display='none';return;}const j=rawJourney,newJourney=j!==journey;if(newJourney){clearChecklistBrowse();resetStuck();guidanceCooldown.clear();guidanceNote='';currentDisplaySeen.clear();journey=j;round=null;hold=false;resetNavigation();cancel();clearGuide();scrollError='';scrollRetryAt=0;restoreSession(j);paintMaster();if(!running){$('autoState').textContent='Master pause — monitoring stopped';persistSession();return;}if(freshCoachJourney===j){freshCoachJourney='';resetCoachRound();}const recovered=recoverLegacySkips(j);recoveryNote=recovered?'Recovered '+recovered+' legacy manual skips (backed up)':'';if(recovered){cycle={number:1,start:Date.now(),done:new Set()};round=null;lockedKey='';review=-1;hold=false;heldKey='';heldMessage='';} $('pause').textContent=running?'Pause':'Resume';trendTrain=null;$('trendPanel').hidden=true;renderCurrBox(true);}
    if(journeyISO(journey)&&!dateInScope(journey)&&!active&&!hold&&!historyMode){
      cancel();clearGuide();next=null;queue=[];rotationReady=rotationEnabled&&!!nextRotationDate(journey);rotationPlan=rotationReady?{type:'date',value:nextRotationDate(journey)}:null;
      $('guide').textContent='Date not selected · '+(rotationReady?'switching to '+dateLabel(rotationPlan.value):'choose a selected date in IRCTC or enable Auto dates');
      $('mini').textContent=$('guide').textContent;$('autoState').textContent=$('guide').textContent;
      $('next').disabled=true;side.style.display='none';$('compactName').textContent='Waiting for selected date';$('compactClasses').replaceChildren();$('progressText').textContent='Date switch pending';$('progress').value=0;updateScopeUI();renderRotation();if(rotationReady)maybeRotate();return;
    }
    const snapshot=live(journey);observeCurrentDisplayed(snapshot);observeChartDisplayed();scanAllCurrAvl();queue=build(snapshot);
    // Do not run the forward scheduler, rotate rounds, or discard the review cursor while browsing Back.
    const backTarget=reviewed();
    const normal=!running||active||hold||checklistBrowse||review>=0?null:pick(snapshot);
    next=active||checklistBrowse?null:(review>=0?backTarget:normal);
    if(backTarget&&!active){const k=tk(backTarget.journey,backTarget.train);queue.sort((a,b)=>Number(b.key===k)-Number(a.key===k));}
    if(next&&!active){const k=tk(journey,next.train);queue.sort((a,b)=>Number(b.key===k)-Number(a.key===k));}
    if(stuckKey&&next&&!active&&stuckKey!==tk(next.journey,next.train))resetStuck();
    if(targetKey&&targetKey!==next?.key)clearGuide();
    const total=queue.reduce((n,t)=>n+t.coaches.length,0),done=queue.reduce((n,t)=>n+t.coaches.filter(c=>cycle.done.has(c.key)).length,0),finished=queue.filter(t=>t.coaches.every(c=>cycle.done.has(c.key))).length;
    const progress='Round '+cycle.number+(prefs.pageSweep?' · Top → bottom loop':oldestRepeat()?' · Oldest first':'')+' · '+finished+'/'+queue.length+' trains · '+done+'/'+total+' classes · '+age(cycle.start).replace(' ago','');
    $('progressText').textContent=progress;$('progress').max=Math.max(1,total);$('progress').value=done;$('compactProgress').textContent=progress;
    const ct=selectedTrain();$('compactName').textContent=ct?.train||'No recommendation';$('compactSkip').disabled=!ct||!!active;$('compactTrend').disabled=!ct;
    const cs=$('compactClasses');cs.replaceChildren();if(ct)for(const code of visibleOrder()){const c=ct.coaches.find(x=>x.coach===code),d=cell('div');d.append(cell('small',code==='3A'?'3AC':code),cell('b',c?.last?.status||(c?'Not checked':'—'),c?tone(c.last?.status||'Not checked'):'muted'));cs.append(d);}
    $('resetRouteSkips').disabled=!journey||!!active||historyMode;
    $('skipTrainNow').disabled=!running||historyMode||(!active&&!next);
    $('skipCheck').disabled=!running||historyMode||(!active&&(!next||hold));$('skipCheck').textContent=active?'Skip current check':'Skip recommendation';
    $('autoState').textContent=scrollError||(!running?'Paused by user':historyMode?'History open':review>=0&&!active?'Reviewing previous recommendation '+(review+1)+'/'+trail.length:active?'Waiting for displayed result · '+Math.max(0,Math.ceil((45000-(Date.now()-time(active.h)))/1000))+'s before moving on':hold?'Minimum seats found — paused':!$('auto').checked?'Auto-scroll disabled':autoPending?'Resolving target':targetKey?(exact?(targetKind==='tab'?'Coach tab guidance active; waiting for your click':'Guidance active; waiting for your click')+(stuckClicks?' ('+stuckClicks+'/3 stuck clicks)':''):'Refresh control not identified; click manually or Skip recommendation'):'Waiting for eligible train');
    overview(snapshot);syncCrosses(snapshot);persistSession();
    if(newJourney&&journey&&canAdvance())advance();else if(newJourney&&review>=0&&next&&!hold&&running)jump(next);
    $('info').textContent=(running?'Recording':'Paused')+' · '+filterLabel()+' · '+queue.length+' trains · '+history.length+' saved'+(storageError?' · Storage error; export now':'')+(archiveError?' · Archive storage error — export backup':'')+(recoveryNote?' · '+recoveryNote:'');
    $('guide').textContent=(checklistBrowse?'Viewing '+checklistBrowse.train+' — press Resume automatic':active?'Loading: '+active.h.train+' / '+active.h.coach+' · '+Math.max(0,Math.ceil((45000-(Date.now()-time(active.h)))/1000))+'s':hold?'Seats found: '+heldMessage+' — press Save & Next to continue':next?(review>=0?'Previous '+(review+1)+'/'+trail.length+': ':'Next: ')+next.train+' / '+next.coach:review>=0?'Previous target not currently eligible — press Back again or Resume next':emptyQueueMessage(snapshot))+(stuckClicks?' · Stuck clicks: '+stuckClicks+'/3':'');
    if(scrollError&&!active&&!hold)$('guide').textContent+=' · '+scrollError;else if(targetKey&&!exact&&!active&&!hold)$('guide').textContent+=' · Refresh not identified; use Skip recommendation if needed';
    if(guidanceNote&&!active&&!hold&&[...guidanceCooldown.keys()].some(k=>cooling(k)))$('guide').textContent+=' · '+guidanceNote;
    if(next&&!active&&!hold&&chartMark(next))$('guide').textContent+=' · Chart prepared — priority';
    $('chartStatus').textContent=(chartNotice||'Chart watch active')+' · '+queue.filter(t=>t.coaches.some(c=>chartMark(c))).length+' charted train(s) in this class · Extra guidance '+chartExtraSet().size+'/'+CHART_EXTRA_LIMIT;
    $('mini').textContent=$('guide').textContent;
    $('next').disabled=!!active||(!next&&review<0&&!hold&&!checklistBrowse)||!running||historyMode;updateBack();if(hold)$('next').textContent='Save & Next →';else if(checklistBrowse)$('next').textContent='Resume next ↓';paintMaster();
    renderRotation();if(rotationReady)maybeRotate();
    const sig=JSON.stringify([journey,historyMode,history,[...excluded.keys()],[...autoExcluded],next?.key,review,prefs,[...snoozes],departures.map(d=>d.key),cycle.number,[...cycle.done],queue.map(t=>[t.key,t.coaches.map(c=>c.key)])]);
    if(!force&&sig===signature){root.querySelectorAll('[data-age]').forEach(e=>e.textContent=age(+e.dataset.age));root.querySelectorAll('[data-depart]').forEach(e=>e.textContent=departureLabel(e.dataset.depart?Number(e.dataset.depart):null));return;}signature=sig;
    const list=[...excluded].filter(([,r])=>r.journey===journey);$('excludedTitle').textContent='Excluded today ('+list.length+') · resets at midnight IST';$('excludedList').replaceChildren();for(const [k,r] of list){const line=cell('div',r.train+' '),b=cell('button','Restore');b.onclick=()=>{excluded.delete(k);put(EX,[...excluded]);draw(true);};line.append(b);$('excludedList').append(line);}
    for(const [k,r] of autoExcluded){if(r.journey!==journey)continue;const line=cell('div',r.train+' · '+(r.coach?r.coach+' · ':'')+r.status+' (auto) '),b=cell('button','Restore');b.onclick=()=>{autoExcluded.delete(k);put(AUTO_EX,[...autoExcluded]);draw(true);advance();};line.append(b);$('excludedList').append(line);}
    $('excludedTitle').textContent+=' · '+[...autoExcluded.values()].filter(r=>r.journey===journey).length+' auto skips';
    for(const [k,until] of snoozes){let parts;try{parts=JSON.parse(k);}catch{continue;}if(parts[0]!==journey)continue;const line=cell('div',parts[1]+' · Snoozed until '+clock(until)+' '),b=cell('button','Restore');b.onclick=()=>{snoozes.delete(k);put(SNOOZE,[...snoozes]);draw(true);advance();};line.append(b);$('excludedList').append(line);}
    for(const d of departures){const line=cell('div',d.train+' · Scheduled departure passed '),b=cell('button','Restore / delayed');b.onclick=()=>{departOverride.add(d.key);draw(true);advance();};line.append(b);$('excludedList').append(line);}
    $('excludedTitle').textContent+=' · '+departures.length+' schedule skips';
    if(trendTrain)renderTrend();
    if(historyMode){renderHistory();return;}$('rows').replaceChildren();
    for(const t of queue){const tr=cell('tr'),left=cell('td'),right=cell('td'),recommended=next&&tk(journey,next.train)===t.key;tr.className=recommended?'next':'';
      const title=cell('button',t.train,'train');title.onclick=()=>{if(active||!running)return;cancel();hold=false;review=-1;lockedKey='';startRound(t,t.coaches[0]?.key);draw(true);jump(next);};left.append(title);const a=cell('small',age(t.oldest));a.dataset.age=t.oldest;left.append(a);if(recommended)left.append(cell('small',(review>=0?'PREVIOUS · ':'NEXT · ')+next.coach,'amber'));
      const depart=cell('small',departureLabel(t.departure));depart.dataset.depart=String(t.departure??'');left.append(depart);
      const detail=cell('small',(t.done?'Round complete':prefs.pageSweep?'Page order '+(t.pageIndex+1):oldestRepeat()?'Oldest first':prefs.smart?'Priority '+Math.round(t.priority):'Oldest first'));left.append(detail);
      const actions=cell('div','','v6controls'),fav=cell('button',prefs.favorites.includes(id(t.train))?'★':'☆'),trend=cell('button','Trends'),skip=cell('button',"Don't recommend today",'remove'),snooze=cell('select');
      fav.title='Toggle favourite';fav.onclick=()=>{const k=id(t.train);prefs.favorites=prefs.favorites.includes(k)?prefs.favorites.filter(x=>x!==k):[...prefs.favorites,k];savePrefs();draw(true);};trend.onclick=()=>openTrend(t);skip.onclick=()=>skipTrain(t);
      for(const [v,label] of [['','Snooze'],['5','5 min'],['15','15 min'],['30','30 min']]){const o=cell('option',label);o.value=v;snooze.append(o);}snooze.onchange=()=>{if(+snooze.value)skipTrain(t,+snooze.value);};actions.append(fav,trend,skip,snooze);left.append(actions);
      for(const code of visibleOrder()){const c=t.coaches.find(x=>x.coach===code),line=cell('div','','coach'),v=cell('div'),h=c?.last,blocked=autoExcluded.get(ck(journey,t.train,code)),s=c?h?.status||'Not checked':blocked?blocked.status+' (skipped)':'—';line.append(cell('b',code==='3A'?'3AC':code));v.append(cell('b',s,c?tone(s):''));if(h){v.append(cell('small',clock(h.clickTime||h.time)));const g=indexHistory().get(c.key)||[],delta=movement(g[0]?.status,g[1]?.status);if(delta!==null)v.append(cell('small',delta>0?'Improved '+delta:delta<0?'Worsened '+(-delta):'Unchanged',delta>0?'green':delta<0?'red':'muted'));}if(c?.key===next?.key&&next)v.append(cell('small','← Check next','amber'));line.append(v);right.append(line);}
      tr.append(left,right);$('rows').append(tr);
    }
  }
  function beep(kind='available'){try{if(!$('sound').checked||audio?.state!=='running')return;const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;o.connect(g);g.connect(audio.destination);o.frequency.value=kind==='available'?1100:kind==='chart'?880:kind==='rac'?720:480;g.gain.setValueAtTime(.2,t);g.gain.exponentialRampToValueAtTime(.001,t+.45);o.start();o.stop(t+.45);}catch(e){console.warn('IRCTC diary audio unavailable',e);}}
  // Availability cells can contain separate dates and statuses. Read them in
  // displayed order, without importing the result of a later journey date.
  function datedAvailabilityPairs(raw){
    const v=chartText(raw),dd=[...v.matchAll(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g)],out=[];
    for(let i=0;i<dd.length;i++){
      const d=dd[i],segment=v.slice(d.index+d[0].length,dd[i+1]?.index??v.length);
      if(codes(segment).length||/\b(?:TRAIN SCHEDULE|RUNS ON)\b/.test(segment))continue;
      const ss=states(segment);
      if(ss.length===1)out.push({date:Number(d[1])+' '+d[2],status:ss[0],raw:segment.trim()});
    }
    return out;
  }
  function activeCoachHints(card){
    const owners=new Set();
    for(const el of card.querySelectorAll('[aria-selected="true"],[aria-pressed="true"],.pre-avl.active,.avl-box.active,.pre-avl.selected,.avl-box.selected,.pre-avl.enqClass,.avl-box.enqClass')){
      if(!visible(el))continue;const cc=codes(text(el));if(cc.length===1)owners.add(cc[0]);
    }
    return [...owners];
  }
  function candidates(a){
    const map=new Map();if(!a.card?.isConnected)return [];
    const targetDate=a.date,expected=a.h.coach,hints=activeCoachHints(a.card);
    const cardClasses=codes(text(a.card));
    const clickContext=a.manual===true&&a.h.train&&id(name(a.card))===id(a.h.train)&&a.h.journey===route();
    function offer(el,status,date,owner,raw,contextual=false){
      if(owner&&owner!==expected)return;
      if(date&&(!targetDate||date!==targetDate))return;
      if(!owner&&!date)return;
      const k=status+'|'+date,prior=map.get(k);
      const value={status,date,el,owner,raw,contextual};
      if(!prior||(!prior.owner&&owner)||(prior.owner===owner&&prior.contextual&&!contextual)||(prior.owner===owner&&prior.el.contains(el)))map.set(k,value);
    }
    const matches=[];
    for(const el of a.card.querySelectorAll('td,th,div,span,strong,p,li,b,label,button,a,small,tr')){
      const plain=el.textContent||'';if(plain.length>480||!states(plain).length||!visible(el))continue;
      const raw=text(el);if(raw.length>480)continue;
      const ss=states(raw),cs=codes(raw);if(!ss.length||cs.length>1||cs.length===1&&cs[0]!==expected)continue;
      matches.push(el);
    }
    const leaves=matches.filter(el=>!matches.some(x=>x!==el&&el.contains(x)));
    for(const el of leaves){
      const raw=text(el),ss=states(raw);if(ss.length!==1)continue;
      const status=ss[0];let owner='',date='',mixed=false,conflict=false,pairedRaw=raw;
      for(let p=el;p&&p!==a.card;p=p.parentElement){
        const v=text(p),cc=codes(v),dd=dates(v);
        if(cc.length===1){if(cc[0]!==expected){conflict=true;break;}owner=cc[0];}
        if(!date&&dd.length){
          const pairs=datedAvailabilityPairs(v).filter(x=>x.status===status);
          // A repeated WL number on multiple dates cannot identify this leaf.
          if(pairs.length===1){date=pairs[0].date;pairedRaw=pairs[0].raw||raw;}
          else if(dd.length===1&&states(v).length===1&&pairs.length===0){date=dd[0];}
          else if(dd.length>1)mixed=true;
        }
        if(owner&&date)break;
        if(cc.length>1)break;
      }
      if(conflict||(!date&&mixed))continue;
      if(!owner&&hints.length===1)owner=hints[0];
      if(!owner&&cardClasses.length===1)owner=cardClasses[0];
      if(owner&&owner!==expected)continue;
      if(!owner&&clickContext&&date===targetDate){
        // Bind a detached results table only to the trusted manual click, and
        // require fresh evidence in inspect() before committing its result.
        offer(el,status,date,expected,pairedRaw,true);continue;
      }
      if(owner||date)offer(el,status,date,owner,pairedRaw);
    }
    // Some IRCTC result rows use sibling date/status cells with identical WLs.
    // Parse the nearest whole row as a unit; retain explicit coach ownership.
    const containers=[...a.card.querySelectorAll('tr,table,div,section')].filter(el=>{
      if(!visible(el))return false;const raw=text(el);return raw.length<=1200&&dates(raw).includes(targetDate)&&datedAvailabilityPairs(raw).some(x=>x.date===targetDate);
    });
    const minimal=containers.filter(el=>!containers.some(x=>x!==el&&el.contains(x)));
    for(const el of minimal){
      const raw=text(el),pairs=datedAvailabilityPairs(raw).filter(x=>x.date===targetDate);
      if(pairs.length!==1)continue;
      let owner='',conflict=false;
      for(let p=el;p&&p!==a.card;p=p.parentElement){const cc=codes(text(p));if(cc.length>1)break;if(cc.length===1){owner=cc[0];conflict=owner!==expected;break;}}
      if(conflict)continue;
      if(!owner&&hints.length===1)owner=hints[0];
      if(!owner&&cardClasses.length===1)owner=cardClasses[0];
      if(owner&&owner!==expected)continue;
      const x=pairs[0];
      if(owner)offer(el,x.status,x.date,owner,x.raw);
      else if(clickContext)offer(el,x.status,x.date,expected,x.raw,true);
    }
    let values=[...map.values()];
    if(values.some(x=>x.date===targetDate&&x.date))values=values.filter(x=>x.date===targetDate);
    if(values.some(x=>x.owner===expected&&!x.contextual))values=values.filter(x=>x.owner===expected&&!x.contextual);
    return values;
  }
  const currentDisplaySeen=new Map();
  function displayedCurrent(c,date){
    if(!date||!c.card?.isConnected||!currentToken(text(c.card)))return null;
    const known=codes(text(c.card));
    const xs=candidates({card:c.card,h:{coach:c.coach},date});
    if(xs.length!==1)return null;
    const x=xs[0];
    if(x.date!==date||!confirmed(x.status)||!currentToken(text(x.el)))return null;
    if(x.owner!==c.coach&&!(known.length===1&&known[0]===c.coach))return null;
    return x;
  }
  function observeCurrentDisplayed(snapshot){
    if(active||!running||historyMode||!journey)return;
    const date=dates(journey)[0];if(!date)return;
    const found=new Map();
    for(const c of snapshot.values()){
      const x=displayedCurrent(c,date);if(!x)continue;
      const fingerprint=x.status+'|'+x.date;
      found.set(c.key,fingerprint);
      if(currentDisplaySeen.get(c.key)===fingerprint)continue;
      const now=new Date().toISOString(),h={time:now,clickTime:now,resultTime:now,journey:c.journey,train:c.train,coach:c.coach,status:x.status,rawResult:text(x.el).slice(0,240),resultDate:x.date,source:'Displayed current availability (passive observation)'};
      currentDisplaySeen.set(c.key,fingerprint);
      history.unshift(h);save();if(enqueueArchive(h))flushArchive();
      recordCurrAvl({journey:c.journey,train:c.train,trainId:id(c.train),coach:c.coach,seats:currentSeats(h.rawResult)||Number(h.status.split(' ')[1]),resultDate:x.date,dateVerified:!!x.date,card:c.card,at:Date.now()});
      if(autoExcluded.delete(c.key))put(AUTO_EX,[...autoExcluded]);
      if(!hold&&acceptsCoach(c.coach)&&enough(h.status)){hold=true;heldKey=c.key;heldMessage=h.train+' / '+h.coach+' / '+h.status;cancel();clearGuide();}
      try{availabilityAlert(h);}catch(e){console.warn('IRCTC current availability alert failed',e);}
    }
    for(const k of currentDisplaySeen.keys())if(!found.has(k))currentDisplaySeen.delete(k);
  }
  const resultSig=xs=>xs.map(x=>x.status+'|'+x.date).sort().join(';');
  function abandon(timedOut=false){if(!active)return;if(timedOut)resetStuck();const h=active.h,key=ck(h.journey,h.train,h.coach);h.status='No result verified';active=null;cancel();scrollRetryAt=0;const proceed=timedOut&&route()===h.journey&&acceptsCoach(h.coach);if(proceed){cycle.done.add(key);if(round?.key===tk(h.journey,h.train)){round.remaining.delete(key);if(!round.remaining.size)round=null;}lockedKey='';$('debug').textContent='Unverified check saved; will revisit in the next round: '+h.train+' / '+h.coach;}scrollError=proceed?'':'Result not verified. Retry manually or choose Next recommended.';save();draw(true);if(proceed)advance();}
  function finish(x){resetStuck();const h=active.h,key=ck(h.journey,h.train,h.coach),prior=(indexHistory().get(key)||[]).find(z=>z!==h);h.status=x.status;h.rawResult=(x.raw||text(x.el)).slice(0,240);h.resultDate=x.date;h.resultTime=new Date().toISOString();h.source=active.viaTab?'Manual coach tab / verified displayed result':x.contextual?'Manual click / dated result table':'Manual click / displayed result';if(h.status==='CHART PREPARED')rememberChart(h);if(confirmed(h.status)&&currentToken(h.rawResult)){if(x.date)currentDisplaySeen.set(key,h.status+'|'+x.date);recordCurrAvl({journey:h.journey,train:h.train,trainId:id(h.train),coach:h.coach,seats:currentSeats(h.rawResult)||Number(h.status.split(' ')[1]),resultDate:x.date,dateVerified:!!x.date,card:active.card,at:Date.parse(h.resultTime)||Date.now()});}if(enqueueArchive(h))flushArchive();recordAuto(h);if(confirmed(h.status)&&autoExcluded.delete(key))put(AUTO_EX,[...autoExcluded]);if(acceptsCoach(h.coach)){cycle.done.add(key);guidanceSkipped().delete(key);}if(review<0)lockedKey='';if(review<0&&round?.key===tk(h.journey,h.train)){round.remaining.delete(key);if(!round.remaining.size)round=null;}active=null;save();hold=acceptsCoach(h.coach)&&enough(x.status);heldKey=hold?key:'';heldMessage=hold?h.train+' / '+h.coach+' / '+h.status:'';if(confirmed(x.status)){availabilityAlert(h);}else if(prefs.rac&&/^RAC /.test(x.status))beep('rac');else if(prefs.improve&&movement(x.status,prior?.status)>0)beep('improve');draw(true);if(!hold)advance();}
  function availabilityTableFingerprint(card){
    // Ignore coach selection styling; compare the actual dated status text.
    const pairs=datedAvailabilityPairs(text(card));
    return JSON.stringify(pairs.map(x=>[x.date,x.status]));
  }
  function inspect(){
    if(!active||!running)return;const a=active;
    if(route()&&route()!==a.h.journey){abandon();return;}
    if(!a.card.isConnected){
      const matches=[...document.querySelectorAll(CARD)].filter(c=>visible(c)&&id(name(c))===id(a.h.train));
      if(matches.length!==1){if(Date.now()-time(a.h)>45000)abandon(true);return;}
      a.card=matches[0];
    }
    const now=Date.now(),xs=candidates(a),sig=resultSig(xs);
    $('debug').textContent=a.h.train+' / '+a.h.coach+'\nCandidates: '+(sig||'None')+'\n'+text(a.card).slice(0,650);
    if(!xs.length){a.empty=true;a.stableSig='';}
    else if(xs.length===1){
      const x=xs[0];
      if(a.stableSig!==sig){a.stableSig=sig;a.stableAt=now;}
      const fresh=a.viaTab?(a.changed||availabilityTableFingerprint(a.card)!==a.beforeTable):(sig!==a.before||a.empty||a.changed);
      // For a detached table, allow only a changed result signature or actual
      // mutation of the result area, not an unrelated timestamp change.
      if(fresh&&now-a.stableAt>=350){finish(x);return;}
    }else a.stableSig='';
    if(now-time(a.h)>45000)abandon(true);
  }
  new MutationObserver(records=>{
    if(!active||!running)return;const a=active;
    const relevant=records.filter(m=>a.card.contains(m.target));if(!relevant.length)return;
    const xs=candidates(a);if(xs.length!==1)return;const x=xs[0];
    for(const m of relevant){
      const e=m.target.nodeType===1?m.target:m.target.parentElement;if(!e||!a.card.contains(e))continue;
      const changed=m.type==='characterData'?m.target.textContent:[...m.addedNodes].map(n=>n.textContent||'').join(' ');
      if(states(changed).includes(x.status)&&(e.contains(x.el)||x.el.contains(e))){a.changed=true;break;}
    }
  }).observe(document.body,{subtree:true,childList:true,characterData:true});


  // V8.10: capture accidental page clicks before IRCTC handlers or link navigation.
  const CLICK_GUARD='irctc.diary.click.guard.v810';
  let protectClicks=read(CLICK_GUARD,true)!==false,guardSkipPending=false;
  let skippedPointerTrain='';
  function guardStatus(msg){$('clickGuardStatus').textContent=msg;}
  $('protectClicks').checked=protectClicks;
  $('protectClicks').onchange=()=>{protectClicks=$('protectClicks').checked;put(CLICK_GUARD,protectClicks);guardStatus(protectClicks?'Wrong-click protection ON · Pause to use page normally.':'Wrong-click protection OFF.');};
  guardStatus(protectClicks?'Wrong-click protection ON · Pause to use page normally.':'Wrong-click protection OFF.');
  function guardDecision({enabled,monitoring,ownUI,rotation,held,thirdClick,validRefresh}){
    if(!enabled||!monitoring||ownUI)return 'allow';
    if(thirdClick)return 'block-only';
    if(rotation)return 'block-only';
    if(held)return 'allow'; // User may intentionally book after the seat-found pause.
    return validRefresh?'allow':'block-skip';
  }
  function guardOwnUI(e){return (e.composedPath?.()||[]).some(n=>n===masterHost||n===host||n===side||n===currBox||n===seatAlert||n===chartToast||n===mark);}
  function nonNavigatingHref(href){return href===null||/^\s*(?:#|javascript:\s*void\s*\(\s*0\s*\)\s*;?)?\s*$/i.test(href);}
  function verifiedGuardRefresh(el,current){
    if(!(el instanceof Element)||!current||route()!==current.journey)return false;
    const card=el.closest(CARD);
    if(!card||id(name(card))!==id(current.train))return false;
    const tile=tileOf(el,card);
    if(!tile||tile.coach!==current.coach)return false;
    const button=control(tile.el);
    if(!usableControl(button)||!button.contains(el)||!refreshLabel(button))return false;
    // A nested or ancestor link with a navigation destination is not a safe Refresh.
    const link=el.closest('a[href],area[href]');
    if(link&&(!nonNavigatingHref(link.getAttribute('href'))||(link.getAttribute('target')||'').toLowerCase()==='_blank'||link.hasAttribute('download')))return false;
    return true;
  }
  function verifiedCoachTab(el,current){
    if(!(el instanceof Element)||!current||route()!==current.journey)return null;
    const card=el.closest(CARD);
    if(!card||id(name(card))!==id(current.train))return null;
    const tile=tileOf(el,card);
    if(!tile||tile.coach!==current.coach||!selectedCoaches.includes(tile.coach))return null;
    // A genuine Refresh takes precedence over tab guidance.
    if(control(tile.el))return null;
    const tab=coachTabControl(tile.el,tile.coach);
    if(!tab||!(tab.contains(el)||el.contains(tab)))return null;
    if(el.contains(tab)&&el!==tab&&!coachTabLabel(text(el),tile.coach))return null;
    if(el.closest('[disabled],[aria-disabled="true"],[inert]'))return null;
    const link=el.closest('a[href],area[href]')||tab.closest('a[href],area[href]');
    if(link&&(!nonNavigatingHref(link.getAttribute('href'))||(link.getAttribute('target')||'').toLowerCase()==='_blank'||link.hasAttribute('download')))return null;
    return tab;
  }
  function verifiedGuardTarget(el,current){
    return verifiedGuardRefresh(el,current)||!!verifiedCoachTab(el,current);
  }
  function blockGuardEvent(e){e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();}
  function guardPageClick(e){
    if(!e.isTrusted||!protectClicks||!running||historyMode||!journey||guardOwnUI(e))return;
    if(!rotationTask&&!dateInScope(journey))return;
    const current=active?.h||next;
    if(checklistBrowse&&!hold){
      const card=e.target instanceof Element?e.target.closest(CARD):null;
      const tile=card&&tileOf(e.target,card),train=card&&name(card);
      const selected=tile&&train&&tk(journey,train)===checklistBrowse.key&&verifiedGuardTarget(e.target,{journey,train,coach:tile.coach});
      if(!active&&selected&&e.type==='click'&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)return;
      blockGuardEvent(e);guardStatus('Viewing train · wrong click blocked without skipping');return;
    }
    const thirdClick=!!skippedPointerTrain;
    const decision=guardDecision({enabled:protectClicks,monitoring:running&&!historyMode&&!!journey,ownUI:false,rotation:!!rotationTask||guardSkipPending,held:hold,thirdClick,validRefresh:e.type==='click'&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&verifiedGuardTarget(e.target,current)});
    if(decision==='allow')return;
    blockGuardEvent(e);
    if(thirdClick){skippedPointerTrain='';return;}
    if(decision==='block-only')return;
    if(!current||route()!==current.journey){guardStatus('Wrong click blocked · no current train to skip.');return;}
    guardSkipPending=true;
    // Wait until the blocked event is fully dispatched before moving the page.
    setTimeout(()=>{
      try{
        if(!protectClicks||!running||historyMode||hold||rotationTask||checklistBrowse||route()!==current.journey)return;
        const now=active?.h||next;
        if(!now||ck(now.journey,now.train,now.coach)!==ck(current.journey,current.train,current.coach))return;
        skipTrainThisRound(current);draw(true);advance();
        guardStatus('Wrong click blocked · '+current.train+' skipped this round only.');
        $('debug').textContent='Wrong click blocked; no navigation · '+current.train+' · skipped this round only';
      }finally{guardSkipPending=false;}
    },0);
  }
  // Window capture precedes document-level click handlers. No synthetic Refresh clicks.
  window.addEventListener('click',guardPageClick,true);
  window.addEventListener('auxclick',guardPageClick,true);
  // Count physical attempts until a result is verified, train changes, or the page scrolls.
  document.addEventListener('pointerdown',e=>{
    if(rotationTask||!prefs.threeClickSkip||!running||historyMode||hold||e.button!==0||!e.isTrusted)return;
    const path=e.composedPath?e.composedPath():[];
    if(path.some(n=>n===host||n===side||n===currBox||n===seatAlert))return;
    skippedPointerTrain='';
    const current=active?.h||next;
    if(!current||route()!==current.journey)return;
    if(protectClicks&&!verifiedGuardTarget(e.target,current))return;
    const currentTrainKey=tk(current.journey,current.train);
    const clickedCard=e.target instanceof Element?e.target.closest(CARD):null;
    if(!clickedCard)return;
    if(id(name(clickedCard))!==id(current.train)){resetStuck();return;}
    const clickedTile=tileOf(e.target,clickedCard);
    if(clickedTile&&clickedTile.coach!==current.coach)return;
    if(stuckKey!==currentTrainKey||Math.abs(window.scrollY-stuckScrollY)>5){stuckKey=currentTrainKey;stuckClicks=1;stuckScrollY=window.scrollY;}
    else stuckClicks++;
    if(stuckClicks>=3){
      skippedPointerTrain=currentTrainKey;
      skipTrainThisRound(current);
      draw(true);advance();
      $('debug').textContent='3 attempts without verified result — skipped this round only: '+current.train;
    }else{
      $('debug').textContent='Stuck click '+stuckClicks+'/3 (no scroll)';
      $('guide').textContent=$('guide').textContent.replace(/ · Stuck clicks: \d+\/3/g,'')+' · Stuck clicks: '+stuckClicks+'/3';
    }
  },true);

  document.addEventListener('click',e=>{
    if(rotationTask||!running||!dateInScope(route())||!e.isTrusted||!(e.target instanceof Element))return;
    const card=e.target.closest(CARD);if(!card)return;
    const train=name(card),t=tileOf(e.target,card),j=route();if(!train||SKIP.test(train)||!t||!j||!selectedCoaches.includes(t.coach))return;
    const refresh=control(t.el);
    const tab=!refresh?verifiedCoachTab(e.target,{journey:j,train,coach:t.coach}):null;
    const clickedControl=refresh||tab;
    if(!usableControl(clickedControl))return;
    if(!clickedControl.contains(e.target)&&!e.target.contains(clickedControl))return;
    // The third pointerdown already skipped this train; do not reopen its diary check.
    if(skippedPointerTrain===tk(j,train)){skippedPointerTrain='';return;}
    if(checklistBrowse){if(active||tk(j,train)!==checklistBrowse.key)return;clearChecklistBrowse();review=-1;}
    captureCursorAnchor(e,clickedControl,t.coach);
    const key=ck(j,train,t.coach),rechecking=review>=0&&reviewed()?.key===key;
    cancel();clearGuide();hold=false;if(!rechecking){review=-1;lockedKey='';}if(active)abandon();scrollError='';if(j!==journey){journey=j;round=null;resetNavigation();restoreSession(j);hold=false;}
    const g=build().find(x=>x.key===tk(j,train)&&x.coaches.some(c=>c.key===key));if(g&&!rechecking){remember(key);if(round?.key!==g.key)startRound(g,key);}
    const now=new Date().toISOString(),h={time:now,clickTime:now,journey:j,train,coach:t.coach,status:'Awaiting result',resultDate:'',source:'Manual click'};active={h,card,date:dates(j)[0]||'',before:'',empty:false,changed:false,manual:true,viaTab:!!tab,beforeTable:availabilityTableFingerprint(card),beforeText:norm(text(card)),stableSig:'',stableAt:0};active.before=resultSig(candidates(active));history.unshift(h);save();draw(true);try{const AC=window.AudioContext||window.webkitAudioContext;if(AC){audio=audio||new AC();audio.resume().catch(()=>{});}}catch{}
  },true);
  $('back').onclick=()=>{
    if(!running||active||historyMode||rotationTask)return;clearChecklistBrowse();resetStuck();
    cancel();const i=previousIndex(queueKeys(),next?.key);if(i<0){updateBack();return;}
    review=i;hold=false;draw(true);if(next)jump(next);
  };
  function saveAvailabilityAndNext(){
    if(!running||rotationTask||historyMode||active)return false;
    // A broad alert may refer to an unverified date or coach. Its observation
    // is already in the current-availability diary; do not mark an unrelated check done.
    if(!hold){save();seatAlert.style.display='none';if(archivePending.size)flushArchive();return true;}
    clearChecklistBrowse();const key=heldKey;
    if(key){
      cycle.done.add(key);guidanceSkipped().delete(key);
      if(round?.remaining.has(key)){round.remaining.delete(key);if(!round.remaining.size)round=null;}
    }
    save();if(archivePending.size)flushArchive();
    resetStuck();cancel();clearGuide();hold=false;heldKey='';heldMessage='';review=-1;lockedKey='';scrollError='';scrollRetryAt=0;
    seatAlert.style.display='none';persistSession();draw(true);
    if(!rotationTask&&!rotationReady&&next&&!active)jump(next);
    else if(canAdvance())advance();
    return true;
  }
  alertRoot.getElementById('saveNext').onclick=saveAvailabilityAndNext;
  masterRoot.getElementById('saveNext').onclick=saveAvailabilityAndNext;
  $('next').onclick=()=>{
    if(hold){saveAvailabilityAndNext();return;}
    if(checklistBrowse){resumeChecklistBrowse();return;}
    resetStuck();cancel();scrollError='';if(active||!running||historyMode)return;
    if(review>=0){review=-1;clearGuide();draw(true);}
    if(rotationTask)return;if(rotationReady){draw(true);return;}if(!next)return;const g=queue.find(t=>t.key===tk(journey,next.train));
    if(!round||round.key!==g?.key){startRound(g,next.key);draw(true);}jump(next);
  };
  $('skipTrainNow').onclick=()=>{const c=active?.h||next;if(!c)return;if(active){active.h.status='No result verified';active=null;save();}skipTrain(queue.find(t=>t.key===tk(c.journey,c.train))||{key:tk(c.journey,c.train),journey:c.journey,train:c.train,coaches:[]});};
  $('skipCheck').onclick=()=>{if(!running||historyMode)return;if(active){abandon(true);return;}if(!next||hold)return;const c=next;cancel();review=-1;guidanceSkipped().add(c.key);cycle.done.add(c.key);if(round?.key===tk(c.journey,c.train)){round.remaining.delete(c.key);if(!round.remaining.size)round=null;}lockedKey='';clearGuide();scrollError='';draw(true);advance();};
  $('retry').onclick=()=>{if(checklistBrowse){resumeChecklistBrowse();return;}if(active||!running||historyMode)return;guidanceCooldown.clear();guidanceNote='';scrollError='';hold=false;if(review>=0){draw(true);jump(next);}else{draw(true);if(!jump(next))advance();}};
  document.addEventListener('keydown',e=>{if(checklistBrowse&&e.key==='Escape'&&!e.repeat&&!e.composedPath().some(x=>x instanceof Element&&x.matches('input,textarea,select,[contenteditable=true]'))){e.preventDefault();resumeChecklistBrowse();return;}if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.repeat||e.composedPath().some(x=>x instanceof Element&&x.matches('input,textarea,select,[contenteditable=true]')))return;const b=({ArrowLeft:'back',ArrowRight:'next',r:'retry',R:'retry'})[e.key];if(b&&!$(b).disabled){e.preventDefault();$(b).click();}},true);
  $('auto').onchange=()=>{setSetting(AUTO,$('auto').checked);if($('auto').checked){if(checklistBrowse)resumeChecklistBrowse();else advance();}else cancel();};$('arrow').onchange=()=>{setSetting(ARROW,$('arrow').checked);position();};
  function toggleMasterPause(){
    const pause=running;
    if(checklistBrowse&&running){resumeChecklistBrowse();return;}
    if(!pause)clearChecklistBrowse();
    masterPaused=pause;put(MASTER_PAUSE,pause);running=!pause;
    resetStuck();cancel();clearGuide();rotationReady=false;rotationPlan=null;
    if(pause){
      // Stop future date actions even if the user resumes before the pending await completes.
      if(rotationTask&&rotationTask.phase==='switching'&&!rotationTask.submitted)rotationTask.interrupted=true;
      if(active)abandon(); // the user's prior request may still complete; it is not a verified check.
      if(chartToast){chartToast.hidden=true;clearTimeout(chartToastTimer);}
      syncCrosses(new Map(),true);
      for(const row of sideGet('items').querySelectorAll('.checkActive')){
        row.classList.remove('checkActive');row.removeAttribute('aria-current');
        row.style.removeProperty('background');row.style.removeProperty('box-shadow');
        const n=row.querySelector('.checkTrain');if(n)for(const k of ['color','font-weight','text-decoration','padding-left'])n.style.removeProperty(k);
      }
      sideGet('summary').textContent='PAUSED · saved progress retained';
    }else{
      // Force fresh rendering without clearing saved progress or preferences.
      sideSig='';signature='';scrollError='';scrollRetryAt=0;
    }
    paintMaster();persistSession();draw(true);
    if(running&&!rotationTask){
      if(review>=0&&next&&!hold)jump(next);else if(canAdvance())advance();
    }
  }
  masterButton.onclick=toggleMasterPause;
  $('pause').onclick=toggleMasterPause;
  paintMaster();
  $('history').onclick=()=>{cancel();clearGuide();historyMode=!historyMode;setHidden(false);if(historyMode)setCompact(false);$('history').textContent=historyMode?'Show current':'Show history';$('current').hidden=historyMode;$('old').hidden=!historyMode;$('scroll').scrollLeft=0;$('scroll').scrollTop=0;draw(true);if(!historyMode)advance();};
  $('export').onclick=()=>{const gs=groups(),n=Math.max(0,...gs.map(g=>g.length)),head=['Journey','Train','Class'];for(let i=0;i<n;i++)head.push('Check '+(i+1)+' IST','Status','Result observed IST','Result date');const rows=[head,...gs.map(g=>{const r=[g[0].journey,g[0].train,g[0].coach];for(let i=0;i<n;i++){const h=g[i];r.push(h?stamp(h.clickTime||h.time):'',h?.status||'',h?.resultTime?stamp(h.resultTime):'',h?.resultDate||'');}return r;})];const quote=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='IRCTC_complete_history.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  let size=firstCompactLayout?{...DEFAULT_MAIN_SIZE}:read(SIZE,{...DEFAULT_MAIN_SIZE}),restore=null,drag=null;if(!Number.isFinite(size?.width)||!Number.isFinite(size?.height))size={...DEFAULT_MAIN_SIZE};
  function applySize(){
    const folded=$('body').hidden;
    host.style.width=Math.min(Math.max(1,innerWidth-24),Math.max(220,size.width))+'px';
    host.style.height=folded?'auto':Math.min(Math.max(1,innerHeight-24),Math.max(180,size.height))+'px';
    root.querySelector('section').style.height=folded?'auto':'100%';
    mainPlacement.apply();syncMainResizers();
  }
  function setHidden(v){$('body').hidden=v;$('mini').hidden=!v;$('hide').textContent=v?'Show':'Hide';applySize();}
  $('hide').onclick=()=>setHidden(!$('body').hidden);$('expand').onclick=()=>{setHidden(false);if(restore){size=restore;restore=null;}else{restore={...size};size={width:innerWidth-24,height:innerHeight-24};}$('expand').textContent=restore?'Restore':'Expand';applySize();};$('reset').title='Reset diary size and position';$('reset').onclick=()=>{mainPlacement.reset();restore=null;size={...DEFAULT_MAIN_SIZE};$('expand').textContent='Expand';applySize();put(SIZE,size);};
  $('grip').remove();
  const syncMainResizers=installPanelResizers('main',host,root,{minW:220,minH:180,direction:()=>mainPlacement.custom()?{x:1,y:1}:{x:-1,y:-1},hidden:()=>$('body').hidden,get:()=>size,set:d=>{size=d;restore=null;$('expand').textContent='Expand';},apply:applySize,save:()=>put(SIZE,size)});
  window.addEventListener('resize',applySize);
  const ARCHIVE_DB='irctc.diary.longterm.v1', ARCHIVE_STORE='observations';
  const archivePending=new Map();let archiveDB=null,archiveOpening=null,archiveError='',archiveFlushing=null,archiveRenderToken=0;
  function archiveContext(j){
    return norm(j).replace(/\b(?:(?:MON(?:DAY)?|TUE(?:SDAY)?|WED(?:NESDAY)?|THU(?:RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?|SUN(?:DAY)?)[,]?\s+)?\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+\d{4}\b/g,'[JOURNEY DATE]');
  }
  function archiveRecord(h){
    const status=norm(h?.status),clicked=Date.parse(h?.clickTime||h?.time||''),observed=Date.parse(h?.resultTime||'');
    if(!h?.journey||!h.train||!CLASSES.includes(h.coach)||!Number.isFinite(clicked)||!(numericStatus(status)||/^(?:NOT AVAILABLE|UNAVAILABLE|REGRET|TRAIN CANCELLED|TRAIN DEPARTED|NOT BOOKABLE|CHART PREPARED)$/.test(status)))return null;
    const at=Number.isFinite(observed)?observed:clicked;
    return {key:JSON.stringify([h.journey,id(h.train),h.coach,clicked]),journey:h.journey,context:archiveContext(h.journey),train:h.train,trainId:id(h.train),coach:h.coach,clicked,at,estimated:!Number.isFinite(observed),status,rawResult:h.rawResult||'',resultDate:h.resultDate||'',available:confirmed(status),seats:confirmed(status)?Number(status.split(' ')[1]):0};
  }
  const archiveGroup=r=>JSON.stringify([r.context,r.trainId,r.coach]);
  function archiveStatus(){if(!$('archiveState'))return;$('archiveState').textContent=archiveError?'Archive write problem: '+archiveError+' — '+archivePending.size+' pending. Export a backup.':archivePending.size?'Saving '+archivePending.size+' observations…':archiveDB?'Long-term archive active · no automatic deletion':'Opening long-term archive…';}
  function openArchive(){
    if(archiveDB)return Promise.resolve(archiveDB);if(archiveOpening)return archiveOpening;
    archiveOpening=new Promise((resolve,reject)=>{let req;try{req=indexedDB.open(ARCHIVE_DB,1);}catch(e){reject(e);return;}
      req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(ARCHIVE_STORE))db.createObjectStore(ARCHIVE_STORE,{keyPath:'key'});};
      req.onsuccess=()=>{archiveDB=req.result;archiveDB.onversionchange=()=>{archiveDB.close();archiveDB=null;};resolve(archiveDB);};
      req.onerror=()=>reject(req.error||Error('database unavailable'));req.onblocked=()=>reject(Error('database upgrade blocked by another tab'));
    }).finally(()=>archiveOpening=null);return archiveOpening;
  }
  function enqueueArchive(h){const r=archiveRecord(h);if(r){archivePending.set(r.key,r);return true;}return false;}
  function flushArchive(){
    if(archiveFlushing)return archiveFlushing;
    archiveFlushing=(async()=>{try{const db=await openArchive();while(archivePending.size){const batch=[...archivePending.values()].slice(0,500);await new Promise((resolve,reject)=>{const tx=db.transaction(ARCHIVE_STORE,'readwrite'),s=tx.objectStore(ARCHIVE_STORE);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('write aborted'));tx.onerror=()=>reject(tx.error||Error('write failed'));for(const r of batch)s.put(r);});for(const r of batch)if(archivePending.get(r.key)===r)archivePending.delete(r.key);}archiveError='';}catch(e){archiveError=e.message||String(e);}finally{archiveFlushing=null;archiveStatus();}})();return archiveFlushing;
  }
  async function archiveRead(){await flushArchive();const merged=new Map();if(archiveDB){try{const records=await new Promise((resolve,reject)=>{const tx=archiveDB.transaction(ARCHIVE_STORE,'readonly'),req=tx.objectStore(ARCHIVE_STORE).getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});for(const r of records)merged.set(r.key,r);}catch(e){archiveError=e.message||String(e);archiveStatus();}}for(const r of archivePending.values())merged.set(r.key,r);return [...merged.values()].sort((a,b)=>b.at-a.at);}
  // Restore existing verified records by exact observation identity. Never erase a database,
  // change a historical timestamp, infer a departure time, or overwrite a richer observation.
  function mergeArchiveHistory(existing,records,limit=5000){
    const merged=new Map();
    for(const h of existing){if(!h?.journey||!h.train||!CLASSES.includes(h.coach))continue;merged.set(JSON.stringify([h.journey,id(h.train),h.coach,time(h)]),h);}
    let recovered=0;
    for(const r of records){
      if(!r?.journey||!r.train||!CLASSES.includes(r.coach)||!Number.isFinite(r.clicked)||!Number.isFinite(r.at)||!r.status)continue;
      const key=JSON.stringify([r.journey,id(r.train),r.coach,r.clicked]);
      if(merged.has(key))continue;
      const clicked=new Date(r.clicked).toISOString();
      merged.set(key,{journey:r.journey,train:r.train,coach:r.coach,status:r.status,time:clicked,clickTime:clicked,resultTime:r.estimated?'':new Date(r.at).toISOString(),rawResult:r.rawResult||'',resultDate:r.resultDate||'',source:'Recovered from existing local archive'});
      recovered++;
    }
    return {history:[...merged.values()].sort((a,b)=>time(b)-time(a)).slice(0,limit),recovered};
  }
  let recoveryRunning=false;
  async function recoverSavedData(automatic=false){
    if(recoveryRunning)return;recoveryRunning=true;
    if(!automatic){currFilterRoute=false;currCollapsed=false;currBox.style.display='block';currGet('currFoot').textContent='Reading existing browser storage…';}
    try{
      const saved=read(STORE,[]);
      const local=Array.isArray(saved)?saved.filter(h=>h?.journey&&h.train&&CLASSES.includes(h.coach)):[];
      const records=await archiveRead();
      // Merge memory and local storage first; keep existing richer records.
      const current=new Map();
      for(const h of [...local,...history])current.set(JSON.stringify([h.journey,id(h.train),h.coach,time(h)]),h);
      const merged=mergeArchiveHistory([...current.values()],records);
      if(merged.history.length){history=merged.history;indexedHistory=null;save();}
      await loadCurrDB();
      // Archive can contain older current-booking results that rolled out of diary.
      const exact=new Set([...currMap.values()].map(r=>JSON.stringify([r.journey,r.trainId,r.coach,r.seats,r.resultDate,r.at])));
      for(const r of records){
        if(r.estimated||!currentToken(r.rawResult)||!Number.isFinite(r.at))continue;
        const seats=currentSeats(r.rawResult);if(!seats)continue;
        const resultDate=r.resultDate||'',trainId=id(r.train),fingerprint=JSON.stringify([r.journey,trainId,r.coach,seats,resultDate,r.at]);
        if(exact.has(fingerprint))continue;
        const rec={id:JSON.stringify([r.at,trainId,r.coach,seats,resultDate,r.journey]),at:r.at,stampIST:stamp(r.at),journey:r.journey,train:r.train,trainId,coach:r.coach,seats,status:'CURR_AVBL '+seats,resultDate,dateVerified:!!resultDate,source:'Recovered from existing local archive'};
        currMap.set(rec.id,rec);exact.add(fingerprint);await persistCurrRecord(rec);
      }
      recoveryMessage='Diary '+history.length+' | Archive '+records.length+' | Curr AVL '+currMap.size+(archiveError?' | Archive read issue: '+archiveError:'');
      if(!history.length&&!records.length&&!currMap.size)recoveryMessage+=' · No saved records found in this browser profile/site';
      renderCurrBox(true);signature='';sideSig='';
      if(historyMode)renderHistory();
      if(!automatic){$('debug').textContent=recoveryMessage;setHidden(false);$('mainMore').open=true;$('diagnostics').open=true;}
      draw(true);
    }catch(e){recoveryMessage='Recovery read error: '+(e?.message||String(e));renderCurrBox(true);}
    finally{recoveryRunning=false;}
  }
  $('recoverSaved').onclick=()=>recoverSavedData(false);
  currGet('currRecover').onclick=()=>recoverSavedData(false);
  const halfHour=t=>{const d=new Date(t+19800000);return d.getUTCHours()*2+Math.floor(d.getUTCMinutes()/30);};
  const slotLabel=n=>String(Math.floor(n/2)%24).padStart(2,'0')+':'+(n%2?'30':'00');
  function archiveStats(records){
    const slots=new Map(),first=new Map();
    for(const r of records){if(r.estimated)continue;const day=istDay(new Date(r.at)),slot=halfHour(r.at),visit=JSON.stringify([r.journey,day]);if(!slots.has(slot))slots.set(slot,{slot,checked:new Set(),positive:new Set(),dates:new Set(),events:0});const b=slots.get(slot);b.checked.add(visit);b.dates.add(day);if(r.available){b.positive.add(visit);b.events++;if(!first.has(visit)||first.get(visit).at>r.at)first.set(visit,r);}}
    return {windows:[...slots.values()].filter(b=>b.positive.size).sort((a,b)=>b.positive.size-a.positive.size||b.checked.size-a.checked.size||a.slot-b.slot),first:[...first.values()].sort((a,b)=>b.at-a.at)};
  }
  function archiveDownload(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function renderArchive(){
    const token=++archiveRenderToken,records=await archiveRead();if(token!==archiveRenderToken||$('archivePanel').hidden)return;
    const groups=new Map();for(const r of records){const k=archiveGroup(r);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    const selector=$('archiveSelect'),previous=selector.value;selector.replaceChildren();
    for(const [k,rs] of [...groups].sort((a,b)=>a[1][0].train.localeCompare(b[1][0].train)||a[1][0].coach.localeCompare(b[1][0].coach))){const o=cell('option',rs[0].train+' · '+rs[0].coach+' · '+rs[0].context);o.value=k;selector.append(o);}if(groups.has(previous))selector.value=previous;
    const out=$('archiveContent');out.replaceChildren();out.append(cell('small',records.length+' archived verified checks · '+records.filter(r=>r.available).length+' available observations across all journeys.'));
    if(!groups.size){out.append(cell('p','No saved availability observations yet. Manually check a train to begin.'));return;}
    const rs=groups.get(selector.value)||[],stats=archiveStats(rs),positive=rs.filter(r=>r.available);
    out.append(cell('b','Historical availability windows (IST)'));
    if(!stats.windows.length)out.append(cell('small','No precisely timed available result yet.'));
    for(const b of stats.windows.slice(0,8)){const enoughEvidence=b.dates.size>=3&&b.positive.size>=2;out.append(cell('div',slotLabel(b.slot)+'–'+slotLabel((b.slot+1)%48)+' · '+b.positive.size+'/'+b.checked.size+' observed journey-days with seats · '+(enoughEvidence?'historical pattern':'limited evidence'),enoughEvidence?'green':'amber'));}
    out.append(cell('small','Observed samples only, not confirmation probabilities. Unchecked times are unknown. Windows count distinct journey/check days, not repeated clicks.'));
    out.append(cell('b','First observed availability per journey/day'));
    for(const r of stats.first.slice(0,20)){const prior=rs.find(x=>x.journey===r.journey&&!x.estimated&&!x.available&&x.at<r.at&&istDay(new Date(x.at))===istDay(new Date(r.at)));out.append(cell('div',stamp(r.at)+' · '+r.status+(prior?' · previous non-available '+clock(prior.at):' · onset unknown'),'green'));}
    out.append(cell('b','Latest available observations ('+positive.length+' total)'));
    for(const r of positive.slice(0,50))out.append(cell('div',stamp(r.at)+' · '+r.status+(r.estimated?' · click-time estimate':'' )+' · '+r.journey,'green'));
    out.append(cell('small','Screen shows latest entries; Export archive includes every stored observation.'));
  }
  $('archive').onclick=()=>{const panel=$('archivePanel');panel.hidden=!panel.hidden;if(!panel.hidden){setHidden(false);setCompact(false);renderArchive();}};
  $('archiveClose').onclick=()=>{$('archivePanel').hidden=true;};$('archiveSelect').onchange=renderArchive;$('archiveRefresh').onclick=renderArchive;
  $('archiveExport').onclick=async()=>{const rows=await archiveRead();archiveDownload('IRCTC_long_term_archive.json',JSON.stringify({format:'irctc-archive-v1',exportedAt:new Date().toISOString(),observations:rows},null,2),'application/json');};
  $('archiveCSV').onclick=async()=>{const rows=await archiveRead(),quote=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';const lines=[['Train','Train number','Class','Journey','Click IST','Result observed IST','Timestamp estimated','Status','Available seats'],...rows.map(r=>[r.train,r.trainId,r.coach,r.journey,stamp(r.clicked),stamp(r.at),r.estimated?'Yes':'No',r.status,r.seats])];archiveDownload('IRCTC_long_term_archive.csv','\uFEFF'+lines.map(r=>r.map(quote).join(',')).join('\r\n'),'text/csv;charset=utf-8');};
  $('archiveImport').onchange=async()=>{try{const file=$('archiveImport').files[0];if(!file)return;const data=JSON.parse(await file.text());if(data.format!=='irctc-archive-v1'||!Array.isArray(data.observations))throw Error('Invalid archive format');for(const r of data.observations){const h={journey:r.journey,train:r.train,coach:r.coach,status:r.status,clickTime:new Date(r.clicked).toISOString(),resultTime:r.estimated?'':new Date(r.at).toISOString(),resultDate:r.resultDate,rawResult:r.rawResult||''};enqueueArchive(h);}await flushArchive();renderArchive();}catch(e){archiveError='Import: '+(e.message||e);archiveStatus();}finally{$('archiveImport').value='';}};
  $('archivePersist').onclick=async()=>{try{const ok=await navigator.storage?.persist?.();$('archivePersistState').textContent=ok?'Persistent browser storage granted. Backups still recommended.':'Persistent storage not granted. Keep external backups.';}catch{$('archivePersistState').textContent='Persistence request unavailable. Keep external backups.';}};
  for(const h of history)enqueueArchive(h);flushArchive();
  setInterval(()=>{if(archivePending.size)flushArchive();},15000);


  // V8.5: isolated date rotation. Only the public date calendar and Modify Search
  // controls are used. No automatic availability refresh or booking actions.
  function journeyISO(j){
    const m=norm(j).match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(20\d{2})\b/);
    if(!m)return '';
    const mo='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(m[2])+1;
    return m[3]+'-'+String(mo).padStart(2,'0')+'-'+String(+m[1]).padStart(2,'0');
  }
  function dateLabel(iso){
    const at=Date.parse(iso+'T00:00:00Z');
    return Number.isFinite(at)?new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(new Date(at)):'Unknown date';
  }
  function nextRotationDate(j,today=rotationToday()){
    const current=journeyISO(j),valid=chosenDates(today);
    if(!current||!valid.length)return '';
    const i=valid.indexOf(current);
    // A date outside today's window returns to today at the next safe round boundary.
    return i<0?valid[0]:valid.length>1?valid[(i+1)%valid.length]:'';
  }
  // A coach round ends only after pick() has exhausted the current eligible queue.
  // An absent class may be bypassed; a completely empty list never triggers a search.
  function planRotation(current,eligible,completed,date,autoCoach,sequence=selectedCoaches){
    if(!autoCoach)return completed&&date?{type:'date',value:date}:null;
    const i=sequence.indexOf(current);
    const later=sequence.slice(i+1).find(c=>eligible.has(c));
    if(later)return {type:'coach',value:later};
    if(completed&&date)return {type:'date',value:date};
    const first=sequence.slice(0,Math.max(0,i)).find(c=>eligible.has(c));
    return first?{type:'coach',value:first}:null;
  }
  function rotationBoundary(snapshot){
    if(!journey||!snapshot.size)return false;
    const eligible=new Set();
    if(coachRotationEnabled)for(const c of snapshot.values())if(!eligibilityReason(c))eligible.add(c.coach);
    rotationPlan=planRotation(prefs.coachFilter,eligible,cycle.done.size>0,rotationEnabled?nextRotationDate(journey):'',coachRotationEnabled);
    rotationReady=!!rotationPlan;
    return rotationReady;
  }
  const coachLabel=c=>c==='3A'?'3AC':c;
  function resetCoachRound(){
    cancel();clearGuide();resetStuck();round=null;lockedKey='';resetNavigation();
    cycle={number:cycle.number+1,start:Date.now(),done:new Set()};
    hold=false;heldKey='';heldMessage='';scrollError='';scrollRetryAt=0;next=null;
  }
  function switchCoach(coach){
    if(!selectedCoaches.includes(coach)||coach===prefs.coachFilter)return;
    prefs.coachFilter=coach;savePrefs();resetCoachRound();rotationReady=false;rotationPlan=null;
    cursorStatus('Coach switched automatically to '+coachLabel(coach)+(desktopCursor?' · Windows cursor target pending':''));
    draw(true);if(canAdvance())advance();else if(!$('auto').checked)cursorStatus(coachLabel(coach)+' selected · Auto-scroll is off');
  }
  function renderRotation(){
    const el=$('rotationStatus'),toggle=$('rotateDates'),ct=$('rotateCoaches');
    if(!el||!toggle||!ct)return;
    ct.checked=coachRotationEnabled;ct.disabled=!!rotationTask||!!active;
    toggle.checked=rotationEnabled;toggle.disabled=!!rotationTask;if(rotationTask){$('resetRouteSkips').disabled=true;$('next').disabled=true;$('back').disabled=true;$('skipCheck').disabled=true;$('skipTrainNow').disabled=true;updateFilterButtons();}
    $('rotationResume').hidden=rotationTask?.phase!=='failed';
    if(rotationTask){
      el.textContent=rotationTask.message;
      $('guide').textContent=rotationTask.message;
      $('mini').textContent=rotationTask.message;
      $('autoState').textContent=rotationTask.message;
      return;
    }
    const current=journeyISO(journey),nextDate=nextRotationDate(journey);
    const coachText=coachRotationEnabled?'Coach: '+coachLabel(prefs.coachFilter)+' · '+selectedCoaches.map(coachLabel).join(' → '):'Coach rotation OFF · enable Auto coaches to switch';
    const dateText=!rotationEnabled?'Date rotation off':!chosenDates().length?'No future dates selected':!nextDate?'Date: '+dateLabel(current)+' · selected date only':'Date: '+dateLabel(current)+' → '+dateLabel(nextDate)+' · Window: '+chosenDates().map(dateLabel).join(' / ');
    const targetText=rotationPlan?(rotationPlan.type==='coach'?'next class '+coachLabel(rotationPlan.value):'next date '+dateLabel(rotationPlan.value)):'';
    el.textContent=coachText+' | '+dateText+(rotationReady?' · '+(hold?'Seats found; press Save & Next to continue':!running||historyMode||review>=0?'Paused':'Round complete / class exhausted; '+targetText):' · Switch after round');
    if(rotationReady&&!hold&&!active){$('guide').textContent=(!dateInScope(journey)?'Switching directly · ':'Round complete / class exhausted · ')+targetText;$('mini').textContent=$('guide').textContent;}
  }
  function rotationAllowed(){return !checklistBrowse&&rotationReady&&!!rotationPlan&&!rotationTask&&running&&!active&&!hold&&!historyMode&&review<0&&(rotationPlan.type==='coach'?coachRotationEnabled&&selectedCoaches.includes(rotationPlan.value)&&dateInScope(journey):rotationEnabled&&nextRotationDate(journey)===rotationPlan.value);}
  function maybeRotate(){
    if(rotationScheduled||!rotationAllowed())return;
    rotationScheduled=true;
    const originalJourney=journey,originalCycle=cycle,originalPlan=JSON.stringify(rotationPlan);
    setTimeout(()=>{
      rotationScheduled=false;
      if(!rotationAllowed()||journey!==originalJourney||cycle!==originalCycle||route()!==originalJourney||JSON.stringify(rotationPlan)!==originalPlan)return;
      const plan=rotationPlan;
      if(plan.type==='coach')switchCoach(plan.value);else rotateDate(plan.value);
    },300);
  }
  const rotationSleep=ms=>new Promise(r=>setTimeout(r,ms));
  const freshRoute=()=>{routeAt=-Infinity;return route();};
  const listCards=()=>[...document.querySelectorAll(CARD)].filter(visible);
  function dateInputISO(input){
    const v=String(input?.value||'').trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
    const m=v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';
  }
  function searchControls(){
    const buttons=[...document.querySelectorAll('button,input[type=submit],[role=button]')].filter(e=>usableControl(e)&&!e.closest(CARD)&&norm(e.value||text(e))==='MODIFY SEARCH');
    if(buttons.length!==1)throw Error('Unique Modify Search button not found');
    const search=buttons[0],scope=search.closest('form')||document;
    const selector='p-calendar input, input#jDate, #jDate input, input[placeholder*="DD/MM/YYYY" i], input[type=date]';
    let inputs=[...scope.querySelectorAll(selector)].filter(e=>usableControl(e)&&!e.closest(CARD));
    if(!inputs.length&&scope!==document)inputs=[...document.querySelectorAll(selector)].filter(e=>usableControl(e)&&!e.closest(CARD));
    if(inputs.length!==1)throw Error('Unique journey-date input not found');
    return {search,input:inputs[0]};
  }
  function calendarMonth(panel){
    const month=panel.querySelector('.ui-datepicker-month,.p-datepicker-month'),year=panel.querySelector('.ui-datepicker-year,.p-datepicker-year');
    const monthValue=norm(month?.tagName==='SELECT'?month.selectedOptions[0]?.textContent:text(month));
    const yearValue=norm(year?.tagName==='SELECT'?year.selectedOptions[0]?.textContent:text(year));
    const m=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'].indexOf(monthValue.slice(0,3));
    return m>=0&&/^20\d{2}$/.test(yearValue)?Number(yearValue)*12+m:null;
  }
  function isoMonth(iso){return Number(iso.slice(0,4))*12+Number(iso.slice(5,7))-1;}
  function calendarDay(panel,iso){
    if(calendarMonth(panel)!==isoMonth(iso))return null;
    const day=String(Number(iso.slice(-2)));
    const hits=[...panel.querySelectorAll('td a,td button,td span,[role=gridcell] button')].filter(e=>norm(text(e))===day&&usableControl(e)&&!e.closest('.ui-datepicker-other-month,.p-datepicker-other-month,.ui-state-disabled,.p-disabled,[aria-disabled=true]'));
    const leaves=hits.filter(e=>!hits.some(x=>x!==e&&e.contains(x)));
    return leaves.length===1?leaves[0]:null;
  }
  function rotationBusy(){return [...document.querySelectorAll('.ui-blockui,.p-blockui,.block-ui-wrapper.block-ui-active,.ui-dialog-mask,.p-dialog-mask,[aria-modal=true]')].some(visible);}
  function checkRotationAction(task){
    if(rotationTask!==task||task.interrupted||!running||active||hold||historyMode||review>=0)throw Error('Diary paused; manual review required');
    if(!chosenDates().includes(task.to))throw Error('Target date expired at IST midnight; resume with the new date window');
    if(rotationBusy())throw Error('IRCTC has a blocking dialog or loading screen');
    if(freshRoute()!==task.from)throw Error('Journey changed before Modify Search');
  }
  async function chooseDate(input,iso,task){
    if(dateInputISO(input)===iso)return;
    checkRotationAction(task);
    if(input.type==='date'&&!input.readOnly){
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,iso);
      input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.blur();
    }else{
      input.scrollIntoView({block:'center',behavior:'instant'});input.click();await rotationSleep(350);checkRotationAction(task);
      let panels=[...document.querySelectorAll('.ui-datepicker,.p-datepicker')].filter(visible);
      // Advance or return across month/year boundaries using the visible calendar only.
      for(let step=0;step<12&&panels.length===1;step++){
        const panel=panels[0],month=calendarMonth(panel),target=isoMonth(iso);
        if(month===null||month===target)break;
        const selector=target>month?'.ui-datepicker-next,.p-datepicker-next':' .ui-datepicker-prev,.p-datepicker-prev';
        const nav=[...panel.querySelectorAll(selector.trim())].filter(usableControl);
        if(nav.length!==1)break;
        checkRotationAction(task);nav[0].click();await rotationSleep(300);checkRotationAction(task);
        panels=[...document.querySelectorAll('.ui-datepicker,.p-datepicker')].filter(visible);
        if(panels.length!==1||calendarMonth(panels[0])===month)break;
      }
      const day=panels.length===1?calendarDay(panels[0],iso):null;
      if(day){day.click();}
      else if(!input.readOnly){
        const formatted=iso.slice(8)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4);
        input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,formatted);
        input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.blur();
      }else throw Error('Calendar day could not be safely identified; select the date manually');
    }
    await rotationSleep(350);
    if(dateInputISO(searchControls().input)!==iso)throw Error('Date field did not confirm '+dateLabel(iso));
  }
  function touchesTrainList(m){
    const e=m.target.nodeType===1?m.target:m.target.parentElement;
    if(e?.closest(CARD))return true;
    return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches(CARD)||n.querySelector(CARD)));
  }
  async function rotateDate(iso){
    const task={phase:'switching',from:journey,to:iso,message:(!dateInScope(journey)?'Selected date · switching to ':'Round complete · switching to ')+dateLabel(iso)+'…'};
    rotationTask=task;cancel();clearGuide();resetStuck();next=null;syncCrosses(new Map(),true);side.style.display='none';renderRotation();
    // During transition draw() and manual result listeners are gated, so stale cards cannot be recorded for the new date.
    let watcher=null;
    try{
      checkRotationAction(task);
      const old=searchControls();
      if(dateInputISO(old.input)!==journeyISO(task.from))throw Error('Search date and current result heading do not agree');
      await chooseDate(old.input,iso,task);checkRotationAction(task);
      const controls=searchControls();
      if(dateInputISO(controls.input)!==iso)throw Error('Date selection changed before search');
      const priorCards=listCards();let changedAt=0;
      watcher=new MutationObserver(ms=>{if(ms.some(touchesTrainList))changedAt=Date.now();});
      watcher.observe(document.body,{subtree:true,childList:true,characterData:true});
      task.message='Loading and verifying '+dateLabel(iso)+' · checking paused';renderRotation();
      task.submitted=true;controls.search.click(); // normal search form only; never a class Refresh or Book Now
      const deadline=Date.now()+30000;let stableSince=0,lastSignature='',verified='';
      while(Date.now()<deadline){
        await rotationSleep(450);
        const j=freshRoute(),cards=listCards();
        const changed=changedAt>0||cards.some(c=>!priorCards.includes(c));
        const matches=journeyISO(j)===iso&&archiveContext(j)===archiveContext(task.from);
        const inputMatches=(()=>{try{return dateInputISO(searchControls().input)===iso;}catch{return false;}})();
        const sig=matches&&inputMatches&&changed&&cards.length&&!rotationBusy()?JSON.stringify([j,cards.map(name)]):'';
        if(!sig||sig!==lastSignature){stableSince=Date.now();lastSignature=sig;}
        else if(Date.now()-stableSince>=1400&&Date.now()-changedAt>=1200){verified=j;break;}
      }
      if(!verified)throw Error('New date / route / train list not verified within 30 seconds');
      // Save a fresh round for the completed date. Other date-specific saved sessions are untouched.
      cycle={number:cycle.number+1,start:Date.now(),done:new Set()};round=null;lockedKey='';hold=false;heldKey='';heldMessage='';resetNavigation();persistSession();
      const wasRunning=running;if(coachRotationEnabled){prefs.coachFilter=selectedCoaches[0];savePrefs();freshCoachJourney=verified;}rotationTask=null;rotationReady=false;rotationPlan=null;draw(true);
      if(!wasRunning){running=false;cancel();clearGuide();paintMaster();persistSession();}
      else if(canAdvance())advance();
    }catch(e){
      task.phase='failed';task.message='Date rotation paused: '+(e?.message||String(e))+'. Verify the date and route in IRCTC, then choose Return to manual checks.';
      renderRotation();paintMaster();$('debug').textContent=task.message;
    }finally{watcher?.disconnect();}
  }
  $('rotateCoaches').checked=coachRotationEnabled;
  $('rotateCoaches').onchange=()=>{
    if(rotationTask||active){$('rotateCoaches').checked=coachRotationEnabled;return;}
    coachRotationEnabled=$('rotateCoaches').checked;put(COACH_ROTATION_SETTING,coachRotationEnabled);rotationReady=false;rotationPlan=null;
    if(coachRotationEnabled&&!hold){if(prefs.coachFilter!==selectedCoaches[0]){switchCoach(selectedCoaches[0]);return;}resetCoachRound();}
    else if(coachRotationEnabled&&!selectedCoaches.includes(prefs.coachFilter)){coachRotationEnabled=false;put(COACH_ROTATION_SETTING,false);}
    draw(true);if(canAdvance())advance();
  };
  $('rotateDates').checked=rotationEnabled;
  $('rotateDates').onchange=()=>{if(rotationTask)return;rotationEnabled=$('rotateDates').checked;put(ROTATION_SETTING,rotationEnabled);rotationReady=false;draw(true);if(canAdvance())advance();};
  $('rotationResume').onclick=()=>{
    if(rotationTask?.phase!=='failed')return;
    if(!confirm('Confirm the IRCTC result heading, journey date and train list are correct and fully loaded. Automatic rotation will be turned off.'))return;
    rotationEnabled=false;put(ROTATION_SETTING,false);rotationTask=null;rotationReady=false;cancel();clearGuide();draw(true);if(canAdvance())advance();
  };

  // Register controls once all panels and layout helpers exist.
  const currResizeCSS=document.createElement('style');currResizeCSS.textContent='#currBody{flex:1;min-height:0;display:flex;flex-direction:column}#currList{max-height:none;min-height:0;flex:1}section{overflow:auto}';currRoot.append(currResizeCSS);
  const applyCurrResize=resizableExtra('currAvl',currBox,currRoot,currPlacement,currRoot.querySelector('section'),()=>currCollapsed,()=>currPlacement.custom()?{x:1,y:1}:{x:-1,y:1});
  const applyAlertResize=resizableExtra('alert',seatAlert,alertRoot,alertPlacement,alertRoot.querySelector('section'));
  prepareFontRoot(root);prepareFontRoot(sideRoot);prepareFontRoot(currRoot);prepareFontRoot(alertRoot);prepareFontRoot(masterRoot);
  addFontControls('main',host,$('mainFontMount'),()=>applySize());
  addFontControls('checklist',side,sideGet('checkFontMount'),()=>scheduleChecklistFit());
  addFontControls('available',sideGet('seatBox'),sideGet('seatFontMount'),()=>scheduleChecklistFit());
  addFontControls('current',currBox,currGet('currFontMount'),()=>currPlacement.apply());
  addFontControls('alert',seatAlert,alertRoot.getElementById('alertFontMount'),()=>alertPlacement.apply());
  addFontControls('master',masterHost,masterRoot.getElementById('masterFontMount'));
  // Compact spacing is independent of the saved per-panel font settings.
  const compactCSS=document.createElement('style');
  compactCSS.textContent='section{padding:5px;border-radius:7px;max-height:calc(100vh - 16px)}.bar{gap:2px;margin:2px 0}button{padding:3px 5px}h3{margin:2px 0}#guide,#compactCard{padding:4px;margin:2px 0}#compactClasses{gap:2px}#compactClasses>div{padding:3px}#info{padding:2px 0}td,th{padding:3px}small{margin-top:1px}.v6controls{gap:2px;margin:2px 0}.compact #archivePanel:not([hidden]){max-height:45vh!important}';
  root.append(compactCSS);
  const mainDesign=document.createElement('style');
  mainDesign.textContent=`
    section{background:#fff;max-height:calc(100vh - 16px);overflow:hidden}
    h3{display:flex!important;align-items:center;justify-content:space-between;gap:4px;flex:none;padding:2px 0;border-bottom:1px solid #e2e8f0}
    h3>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;color:#172033;font-weight:800}
    #body{gap:3px;overflow:auto;min-height:0}
    .monitoringTop,.scopeCard{flex:none;display:grid;gap:3px}
    #guide{background:#f0fdf4;color:#14532d;border:1px solid #bbf7d0;margin:0!important;padding:4px!important;font-weight:800;overflow-wrap:anywhere}
    .primaryActions,.secondaryActions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr) minmax(0,1fr);gap:3px}
    .alignmentState{color:#64748b;line-height:1.15;overflow-wrap:anywhere;margin:0!important}.alignmentState[data-ready=true]{color:#166534;font-weight:800}
    .primaryActions button,.secondaryActions button{min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.15;padding:4px 2px}
    #next{background:#166534;color:#fff;font-weight:900}#pause{background:#fee2e2;color:#991b1b}#skipTrainNow,#skipCheck{background:#fff7ed;color:#9a3412}
    #progressWrap,.compact #progressWrap{display:block!important;margin:0}
    #progressText{white-space:normal;line-height:1.15}#progress{height:4px;display:block;margin-top:2px}
    #compactCard{margin:0!important;padding:3px!important}#compactProgress,#compactCard .v6controls{display:none!important}
    #compactName{display:block;overflow-wrap:anywhere;color:#172033}#compactClasses{gap:2px}#compactClasses>div{min-width:0;overflow-wrap:anywhere}
    .scopeCard{background:#f8fafc;border:1px solid #e2e8f0;border-radius:5px;padding:4px}
    .sectionLabel{color:#334155;line-height:1.1}#scopeFilters{gap:1px!important}
    .customDateRow{display:flex;gap:3px;align-items:center;margin:2px 0}.customDateRow input{min-width:0;flex:1;max-width:100%;padding:2px;border:1px solid #cbd5e1;border-radius:3px}.customDateRow button{flex:none}.customDateChip{display:flex;align-items:center;justify-content:space-between;gap:3px;padding:2px 3px;margin:1px 0;background:#e2e8f0;border-radius:3px}.customDateChip button{padding:1px 4px;background:#fff;color:#991b1b}#customDateList{max-height:100px;overflow:auto}#customOnly{margin-top:2px}
    .scopeCard label,.quickToggles label,.focusControls label{display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
    .scopeCard input[type=checkbox],.quickToggles input[type=checkbox],.focusControls input[type=checkbox]{width:11px;height:11px;margin:0;accent-color:#166534;flex:none}
    .scopeToggles,.quickToggles{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
    #scopeSummary,#rotationStatus{line-height:1.2;overflow-wrap:anywhere;margin:0!important}
    .mainMore{border-top:1px solid #e2e8f0;margin:1px 0!important;padding:2px 0;flex:none}
    .mainMore>summary{cursor:pointer;font-weight:800;color:#475569;padding:3px 0}
    .toolGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}
    .toolGrid button{min-width:0;white-space:normal;overflow-wrap:anywhere;text-align:left}
    .focusControls{display:flex;flex-wrap:wrap;align-items:center;gap:3px;margin:4px 0}
    .focusControls>#classFilters,.focusControls>small{flex-basis:100%}
    .compact #mainMore[open] #export,.compact #mainMore[open] #settings,.compact #mainMore[open] #diagnostics,.compact #mainMore[open] #exclusions{display:revert}
    .compact #retry{display:block!important}
    #body[hidden]{display:none!important}#mini{overflow-wrap:anywhere;margin:3px 0}
  `;
  root.append(mainDesign);
  const alertCompact=document.createElement('style');
  alertCompact.textContent='section{padding:6px;border-radius:7px}#saveNext{padding:6px!important;margin-bottom:3px!important}button{padding:3px 5px}strong{margin-bottom:3px}small{margin-top:3px}';
  alertRoot.append(alertCompact);
  if(firstCompactLayout){put(FONT_KEY,fontScales);put(SIZE,size);put(SIDE_SIZE,sideSize);savePrefs();put(COMPACT_LAYOUT,true);}
    // Buttons without an explicit font size follow the panel's base font.
  for(const sr of [root,alertRoot]){const st=document.createElement('style');st.textContent='button:not(.diaryFontControls button),select,input{font-size:inherit}';sr.append(st);}
  if(savedCoachRotation===null){put(COACH_ROTATION_SETTING,coachRotationEnabled);savePrefs();}
  if(migratedCustomScope){saveScope();put(ROTATION_SETTING,rotationEnabled);}
  if(customDates.length===1&&!selectedDays.length){$('customDateInput').value=customDates[0];$('customDatePanel').open=true;}
  updateScopeUI();setCompact(!!prefs.compact);applySize();renderCurrBox(true);draw(true);recoverSavedData(true);setInterval(()=>{try{updateDesktopSignal();}catch{desktopTitle(false);}},250);setInterval(()=>{if(!running)return;try{inspect();}catch(e){$('debug').textContent='Result inspection error: '+e.message;console.warn('IRCTC diary',e);}},500);setInterval(()=>{if(!running)return;try{draw();if(targetKey&&next?.key===targetKey&&target&&(!visible(target)||(exact&&!usableControl(target)))&&!active&&running&&!historyMode){if(!jump(next)&&canAdvance())advance();}else if(next&&!targetKey&&!autoPending&&canAdvance()&&(!scrollError||(scrollRetryAt&&Date.now()>=scrollRetryAt)))advance();position();}catch(e){$('debug').textContent='Diary update error: '+e.message;console.warn('IRCTC diary',e);}},1800);
})();
