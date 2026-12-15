// The dashboard owns this instance. Nothing is stored on window or on the proxy.
function mountMonitor(root, api) {
  let current,
    disposed = false,
    refreshPending = false,
    lines = [],
    reading = false;
  let QMODE = "7d",
    QOFF = 0;
  try {
    if (localStorage.getItem("cpa-qw-mode") === "5h") QMODE = "5h";
  } catch {}
    function lang(){var l=(document.documentElement.lang||'en').toLowerCase();return l.indexOf('zh')===0?'zh':'en';}
  var T={
    en:{qw:'Quota windows',qwTip:'Each bar is one full quota window, drawn from when it opened to when it resets. Lanes ending together compete for the same days.',twoW:'two weeks',threeD:'three days',cur:'current',weekly:'Weekly',fiveH:'5-hour',today:'Today',prev:'Previous',next:'Next',cred:'Credential',lLive:'current window',lNext:'upcoming',lPast:'elapsed',rem:'remaining',l5:'5-hour limit',l7:'Weekly limit',lScoped:'Weekly {m} limit',eyebrow:'Accounts',title:'Every account, at a glance',active:'Active',cool:'Cooling down',limited:'Rate limited',disabled:'Disabled',unavail:'Unavailable',w5:'5-hour window',w7:'7-day window',resets:'resets',in:'in',noq:'No usage observed yet — send a request through this account to see its limits.',ok:'Success',fail:'Failed',added:'Added',tl:'Timeline',tlsub:'When each account\'s limit windows and cooldowns start and end',r24:'24 hours',r7:'7 days',now:'NOW',k5:'5-hour window (fill = used)',k7:'7-day window',kc:'Cooldown',ka:'Requests',kn:'Now',none:'No accounts yet. Add one under OAuth Login.',plan:'plan',ago:'ago',used:'used',cdUntil:'cooling down until',drain:'Draining first',reserve:'Reserve',parked:'Parked',prio:'priority',roleTip:'Set by the drain helper: the account whose weekly allowance is closest to expiring unused is used first (fill-first routing).'},
    zh:{qw:'额度窗口',qwTip:'每个条形代表一个完整的额度窗口，从开启到重置。同时结束的通道会争用相同的日期。',twoW:'两周',threeD:'三天',cur:'当前',weekly:'每周',fiveH:'5 小时',today:'今天',prev:'上一页',next:'下一页',cred:'凭证',lLive:'当前窗口',lNext:'即将到来',lPast:'已过去',rem:'剩余',l5:'5 小时限额',l7:'周限额',lScoped:'{m} 周限额',eyebrow:'账号',title:'账号一览',active:'正常',cool:'冷却中',limited:'已限流',disabled:'已停用',unavail:'不可用',w5:'5 小时窗口',w7:'7 天窗口',resets:'重置',in:'剩余',noq:'暂无用量数据 — 通过此账号发送请求后即可查看额度。',ok:'成功',fail:'失败',added:'添加于',tl:'时间线',tlsub:'各账号额度窗口与冷却的开始和结束时间',r24:'24 小时',r7:'7 天',now:'现在',k5:'5 小时窗口（填充 = 已用）',k7:'7 天窗口',kc:'冷却',ka:'请求',kn:'现在',none:'还没有账号，请在 OAuth 登录中添加。',plan:'套餐',ago:'前',used:'已用',cdUntil:'冷却至',drain:'优先消耗',reserve:'备用',parked:'暂停',prio:'优先级',roleTip:'由消耗助手设置：每周额度即将过期未用的账号会被优先使用（fill-first 路由）。'}
  };
  function t(k){return (T[lang()]||T.en)[k]||k;}
  var COLORS=['#5fa8de','#a78bfa','#f472b6','#34d399','#fbbf24','#60a5fa','#fb7185','#22d3ee'];
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function dur(ms){var neg=ms<0;ms=Math.abs(ms);var m=Math.round(ms/60000),d=Math.floor(m/1440),h=Math.floor(m%1440/60),mm=m%60;var s=d?d+'d '+h+'h':h?h+'h '+mm+'m':mm+'m';return s;}
  function fmtTime(ts,withDay){var d=new Date(ts);var o={hour:'2-digit',minute:'2-digit'};if(withDay){o.weekday='short';}return d.toLocaleString(lang()==='zh'?'zh-CN':undefined,o);}
  var SIGC={};try{SIGC=JSON.parse(localStorage.getItem('cpa-acc-sig')||'{}');}catch(e){}
  function saveSig(n,s){SIGC[n]=s;try{localStorage.setItem('cpa-acc-sig',JSON.stringify(SIGC));}catch(e){}}
  var PROBED={},USAGE={};try{USAGE=JSON.parse(localStorage.getItem('cpa-acc-usage')||'{}');}catch(e){}
  function probe(f){
    /* no live reading from the proxy: ask Anthropic's usage endpoint for this account
       via the proxy's api-call helper (it injects the account token; costs no tokens) */
    if(!api.usage||!current?.connected||!f.auth_index||f.disabled||String(f.provider||f.type)!=='claude')return;
    if(Date.now()-(PROBED[f.name]||USAGE[f.name]?.at||0)<300000)return;PROBED[f.name]=Date.now();
    api.usage({authIndex:f.auth_index,method:'GET',url:'https://api.anthropic.com/api/oauth/usage',
      header:{'User-Agent':'claude-cli/2.1.280 (external, cli)','Authorization':'Bearer $TOKEN$','anthropic-beta':'oauth-2025-04-20','Accept':'application/json'}}).then(r=>{if(disposed||r.statusCode!==200)return;
      var u=typeof r.body==='string'?JSON.parse(r.body):r.body,P='Anthropic-Ratelimit-Unified-',s={},lim=false;
      [['5h','five_hour'],['7d','seven_day']].forEach(function(p){var w=u&&u[p[1]];if(!w||w.utilization==null||!w.resets_at)return;
        var ut=(w.utilization_precise!=null?w.utilization_precise:w.utilization)/100;
        s[P+p[0]+'-Utilization']=String(ut);s[P+p[0]+'-Reset']=String(Math.floor(Date.parse(w.resets_at)/1000));
        s[P+p[0]+'-Status']=ut>=1?'rejected':'allowed';if(ut>=1)lim=true;});
      USAGE[f.name]={at:Date.now(),u:u};try{localStorage.setItem('cpa-acc-usage',JSON.stringify(USAGE));}catch(e){}
      if(!Object.keys(s).length){draw();return;}s[P+'Status']=lim?'rejected':'allowed';
      var live=(f.quota&&f.quota.signals)||{};if(!Object.keys(live).length)saveSig(f.name,s);draw();}).catch(()=>{});
  }
  function sig(f){var s=(f.quota&&f.quota.signals)||{};probe(f);if(Object.keys(s).length){if(JSON.stringify(SIGC[f.name])!==JSON.stringify(s))saveSig(f.name,s);return s;}return SIGC[f.name]||{};}
  function roleOf(f,files){var ps=files.filter(function(x){return !x.disabled&&typeof x.priority==='number'&&x.priority>1;}).map(function(x){return x.priority;});if(typeof f.priority!=='number'||!ps.length)return null;if(f.disabled||f.priority<=1)return ['off',t('parked')];return f.priority===Math.max.apply(null,ps)?['drain',t('drain')]:['reserve',t('reserve')];}
  function windowOf(s,key,hours){var r=parseFloat(s['Anthropic-Ratelimit-Unified-'+key+'-Reset']);if(!r)return null;var end=r*1000;return {start:end-hours*3600e3,end:end,util:Math.max(0,Math.min(1,parseFloat(s['Anthropic-Ratelimit-Unified-'+key+'-Utilization'])||0)),status:s['Anthropic-Ratelimit-Unified-'+key+'-Status']||''};}
  function cooldowns(f){return (f.cooldowns||[]).map(function(c){if(typeof c!=='object'||!c)return null;var e=c.until||c.end||c.expires_at||c.reset_at||c.next_retry||c.retry_at;var s=c.start||c.started_at||c.since||c.at;var eT=e?Date.parse(e)||(+e*(+e<1e12?1000:1)):null;var sT=s?Date.parse(s)||(+s*(+s<1e12?1000:1)):null;if(!eT)return null;return {start:sT||Math.min(Date.now(),eT),end:eT,model:c.model||c.scope||''};}).filter(Boolean);}
  function status(f){
    if(f.disabled)return ['cpa-off',t('disabled')];
    if(f.unavailable||/error|invalid|expired/i.test(f.status||''))return ['cpa-bad',t('unavail')];
    if(cooldowns(f).some(function(c){return c.end>Date.now();}))return ['cpa-warn',t('cool')];
    var s=sig(f);if(s['Anthropic-Ratelimit-Unified-Status']&&s['Anthropic-Ratelimit-Unified-Status']!=='allowed')return ['cpa-warn',t('limited')];
    return ['cpa-ok',t('active')];
  }
  var QC={};
  function qc(n){
    if(QC[n])return QC[n];
    var re=new RegExp('QuotaTimeline-module__'+n+'___[A-Za-z0-9_-]+');
    for(var i=0;i<document.styleSheets.length&&!QC[n];i++){var rules;try{rules=document.styleSheets[i].cssRules;}catch(e){continue;}
      for(var j=0;rules&&j<rules.length;j++){var m=re.exec(rules[j].selectorText||'');if(m){QC[n]=m[0];break;}}}
    return QC[n]||('QuotaTimeline-module__'+n);
  }
  function p2(n){return (n<10?'0':'')+n;}
  function md(ts){var d=new Date(ts);return p2(d.getMonth()+1)+'/'+p2(d.getDate());}
  function hm(ts){var d=new Date(ts);return p2(d.getHours())+':'+p2(d.getMinutes());}
  function wd(ts){return new Date(ts).toLocaleDateString(lang()==='zh'?'zh-CN':'en-US',{weekday:'short'});}
  function limitsOf(f){
    /* remaining % per limit, like the Quota page ("5-hour limit 69%") */
    var u=(USAGE[f.name]||{}).u,out=[];
    if(u&&u.limits&&u.limits.length){u.limits.forEach(function(l){var name=l.kind==='session'?t('l5'):l.kind==='weekly_all'?t('l7'):l.scope&&l.scope.model&&l.scope.model.display_name?t('lScoped').replace('{m}',l.scope.model.display_name):null;
      if(!name||l.percent==null)return;var used=l.percent_precise!=null?l.percent_precise:l.percent;if(l.resets_at&&Date.parse(l.resets_at)<Date.now())used=0;out.push([name,Math.max(0,Math.round(100-used))]);});return out;}
    var s=sig(f);[['5h',t('l5'),5],['7d',t('l7'),168]].forEach(function(k){var w=windowOf(s,k[0],k[2]);if(w)out.push([k[1],Math.max(0,Math.round(100-(w.end<Date.now()?0:w.util*100)))]);});
    return out;
  }
  function liveWin(f,mode){
    var hours=mode==='5h'?5:168,P=hours*3600e3,u=(USAGE[f.name]||{}).u,w=u&&u[mode==='5h'?'five_hour':'seven_day'],end,util;
    if(w&&w.resets_at){end=Date.parse(w.resets_at);util=(w.utilization_precise!=null?w.utilization_precise:w.utilization||0)/100;}
    else{var x=windowOf(sig(f),mode,hours);if(!x)return null;end=x.end;util=x.util;}
    if(end<=Date.now()){end+=Math.ceil((Date.now()-end)/P)*P;util=0;}  // window already rolled over: fresh budget
    return {end:end,start:end-P,util:Math.max(0,Math.min(1,util)),P:P};
  }
  function qwin(files){
    var H=3600e3,D=24*H,now=Date.now(),five=QMODE==='5h',from,cols=[],colMs;
    var d0=new Date();d0.setHours(0,0,0,0);
    if(five){from=d0.getTime()+QOFF*3*D;colMs=6*H;}else{d0.setDate(d0.getDate()-d0.getDay());from=d0.getTime()+QOFF*14*D;colMs=D;}
    var n=five?12:14;
    for(var i=0;i<n;i++){var a=new Date(from);a.setHours(0,0,0,0);var c=five?new Date(a.getTime()+Math.floor(i/4)*D+(i%4)*6*H):new Date(a.getTime()+i*D);c=new Date(c.getFullYear(),c.getMonth(),c.getDate(),c.getHours());cols.push(c.getTime());}
    var to=five?cols[n-1]+6*H:new Date(new Date(cols[n-1]).getFullYear(),new Date(cols[n-1]).getMonth(),new Date(cols[n-1]).getDate()+1).getTime();
    var span=to-from,pct=function(x){return (Math.max(from,Math.min(to,x))-from)/span*100;},today=new Date();today.setHours(0,0,0,0);
    var cell=function(ts,i){var d=new Date(ts),day=d.getHours()===0,wk=d.getDay()===0||d.getDay()===6,td=new Date(ts).setHours(0,0,0,0)===today.getTime();
      return {day:day?1:0,wk:wk?1:0,td:td?1:0};};
    var axis=cols.map(function(ts,i){var c=cell(ts,i);return '<div class="'+qc('axisCell')+'" data-today="'+c.td+'" data-weekend="'+c.wk+'" data-daystart="'+c.day+'">'+(c.day?'<span class="'+qc('axisWeekday')+'">'+esc(wd(ts))+'</span><span class="'+qc('axisDate')+'">'+md(ts)+'</span>':'<span class="'+qc('axisDate')+'">'+hm(ts)+'</span>')+'</div>';}).join('');
    var grid=cols.map(function(ts,i){var c=cell(ts,i);return '<span data-weekend="'+c.wk+'" data-daystart="'+c.day+'"></span>';}).join('');
    var colW=Math.round(colMs/H),colsCss=cols.map(function(){return 'minmax(0, '+colW+'fr)';}).join(' ');
    var endLbl=function(ts){return five?hm(ts):md(ts)+' '+hm(ts);};
    var lanes=files.filter(function(f){return String(f.provider||f.type)==='claude';}).map(function(f,i){
      var email=f.email||f.label||f.name||'account',col=routeActive(f,files,current.strategy)?'var(--line)':'var(--standby)',lw=liveWin(f,QMODE),bars='';
      if(lw){
        var k0=Math.floor((from-lw.end)/lw.P),k1=Math.ceil((to-lw.end)/lw.P)+1;
        for(var k=k0;k<=k1;k++){var e=lw.end+k*lw.P,s=e-lw.P;if(e<=from||s>=to)continue;
          var l=pct(s),w=pct(e)-l,kind=k<0?'windowPast':k===0?'windowLive':'windowNext',rem=Math.round((1-lw.util)*100),lab='',fill='';
          if(k===0){var fe=s+lw.util*lw.P,fw=e>s?(Math.max(from,Math.min(to,fe))-Math.max(from,s))/(Math.min(to,e)-Math.max(from,s))*100:0;fill='<span class="'+qc('windowFill')+'" style="width: '+Math.max(0,Math.min(100,fw)).toFixed(1)+'%;"></span>';lab=rem+'% · '+endLbl(e);}
          else lab=endLbl(e);
          if(w<(k===0?3.2:6))lab='';
          bars+='<div class="'+qc('window')+' '+qc(kind)+'" title="'+esc(email+'\n'+md(s)+' '+hm(s)+' → '+md(e)+' '+hm(e)+(k===0?'\n'+rem+'% '+t('rem'):''))+'" style="left: '+l+'%; width: '+w+'%;">'+fill+(lab?'<span class="'+qc('windowLabel')+'">'+esc(lab)+'</span>':'')+'</div>';}
      }
      var lim=limitsOf(f).map(function(x){return '<span class="'+qc('laneLimit')+'">'+esc(x[0])+' <b>'+x[1]+'%</b></span>';}).join('');
      return '<div class="'+qc('lane')+'" style="--provider-accent: '+col+';"><div class="'+qc('laneHead')+'"><div class="'+qc('laneTop')+'"><span class="'+qc('laneDot')+'"></span><span class="'+qc('laneName')+'" title="'+esc(email)+'">'+esc(email)+'</span><span class="'+qc('lanePeriod')+'">'+(five?'5h':'7d')+'</span></div>'+(lim?'<div class="'+qc('laneLimits')+'">'+lim+'</div>':'')+'</div>'+
        '<div class="'+qc('track')+'"><div class="'+qc('trackGrid')+'">'+grid+'</div>'+(now>=from&&now<to?'<div class="'+qc('nowLine')+'" style="left: '+pct(now)+'%;"></div>':'')+bars+'</div></div>';
    }).join('');
    var range=md(from)+' – '+md(to-1)+' · '+(five?t('threeD'):t('twoW'))+(QOFF===0?' · '+t('cur'):'');
    return '<section class="'+qc('timeline')+'"><header class="'+qc('head')+'"><div><div class="'+qc('titleRow')+'"><h2 class="'+qc('title')+'" title="'+esc(t('qwTip'))+'">'+t('qw')+'</h2></div><p class="'+qc('range')+'">'+range+'</p></div>'+
      '<div class="'+qc('controls')+'"><div class="'+qc('nav')+'"><button type="button" data-qn="-1" aria-label="'+t('prev')+'">‹</button><button type="button" data-qn="0" aria-label="'+t('today')+'"'+(QOFF===0?' disabled':'')+'>'+t('today')+'</button><button type="button" data-qn="1" aria-label="'+t('next')+'">›</button></div>'+
      '<div class="'+qc('modes')+'" role="group"><button type="button" data-qm="7d" aria-pressed="'+!five+'">'+t('weekly')+'</button><button type="button" data-qm="5h" aria-pressed="'+five+'">'+t('fiveH')+'</button></div></div></header>'+
      '<div class="'+qc('chart')+'" style="--timeline-columns: '+colsCss+';"><div class="'+qc('axis')+'"><div class="'+qc('axisLabel')+'">'+t('cred')+'</div><div class="'+qc('axisCells')+'">'+axis+'</div></div>'+lanes+'</div>'+
      '<footer class="'+qc('legend')+'"><span class="'+qc('legendItem')+'"><span class="'+qc('swatch')+' '+qc('swatchLive')+'"></span>'+t('lLive')+'</span><span class="'+qc('legendItem')+'"><span class="'+qc('swatch')+' '+qc('swatchNext')+'"></span>'+t('lNext')+'</span><span class="'+qc('legendItem')+'"><span class="'+qc('swatch')+' '+qc('swatchPast')+'"></span>'+t('lPast')+'</span></footer></section>';
  }

  const copy = (en, zh) => (lang() === "zh" ? zh : en);
  const number = (v) => (Number.isFinite(v) ? v.toLocaleString() : "—");
  const icons = {
    activity: "M2 12h5l3-9 4 18 3-9h5",
    ok: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12l3 3 5-6",
    accounts:
      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7M18 15q4 1 4 5",
    box: "M12 2 22 7.5v10L12 23 2 17.5v-10ZM2 7.5 12 13l10-5.5M12 13v10M7 5l10 5.5",
    clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    cli: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM7 8l4 4-4 4m6 0h4",
    proxy: "M12 2 1 7l11 5 11-5ZM2 12l10 5 10-5M2 17l10 5 10-5",
    warn: "M12 8v5m0 3v.1M10 4a2.3 2.3 0 0 1 4 0l8 14a2 2 0 0 1-2 3H4a2 2 0 0 1-2-3Z",
    pause: "M9 6v12M15 6v12",
    bolt: "M14 2 4 14h7l-1 8 10-13h-7Z",
  };
  const icon = (name) =>
    `<svg class="pm-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
  const timeLabel = (b, i, n) =>
    /^\d\d:\d\d/.test(b.time || "")
      ? b.time.slice(0, 5)
      : "−" + (n - i) * 10 + "m";
  function chart(traffic) {
    const rows = traffic.buckets,
      values = rows.map((b) => b.success + b.failed);
    if (!rows.length)
      return `<div class="pm-empty">${copy("Waiting for request data", "等待请求数据")}</div>`;
    const peak = Math.max(...values),
      step = peak > 80 ? 40 : peak > 20 ? 20 : 4,
      top = Math.max(step, Math.ceil(peak / step) * step);
    const n = rows.length,
      x = (i) => (n === 1 ? 50 : 6 + (92 * i) / (n - 1)),
      y = (i) => 84 - (70 * values[i]) / top;
    let path = "M" + x(0) + " " + y(0);
    for (let i = 1; i < n; i++) {
      const mid = (x(i - 1) + x(i)) / 2;
      path +=
        " C" +
        mid +
        " " +
        y(i - 1) +
        " " +
        mid +
        " " +
        y(i) +
        " " +
        x(i) +
        " " +
        y(i);
    }
    const pic = `<svg class="pm-plot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="pm-shade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--line)" stop-opacity=".23"/><stop offset="1" stop-color="var(--line)" stop-opacity=".025"/></linearGradient></defs>
      <path d="${path} L${x(n - 1)} 84 H${x(0)}Z" fill="url(#pm-shade)"/>
      <path d="${path}" stroke="var(--line)" vector-effect="non-scaling-stroke" stroke-width="2.2" fill="none"/></svg>`;
    const grid = Array.from(
      { length: 5 },
      (_, i) =>
        `<span class="pm-line" style="top:${84 - i * 17.5}%"><span>${(i * top) / 4}</span></span>`,
    ).join("");
    const at = values.indexOf(peak),
      every = Math.max(1, Math.ceil(n / 6));
    const ticks = rows
      .map((r, i) => {
        const tick = i === n - 1 || (!(i % every) && i <= n - 1 - every);
        const label = esc(timeLabel(r, i, n));
        const hint = esc(
          label + " · " + number(r.success) + " ✓ · " + number(r.failed) + " ×",
        );
        return `<div class="pm-sample ${i === at && peak ? "pm-peak" : ""} ${i === n - 1 ? "pm-last" : ""}" style="left:${x(i)}%;--y:${y(i)}%;--shift:${x(i) < 22 ? "0" : x(i) > 78 ? "-100%" : "-50%"}" tabindex="0" aria-label="${hint}">
       <i></i><div class="pm-tip">${hint}</div>
       ${i === at && peak ? `<b>${copy("Peak", "峰值")} · ${number(peak)}</b>` : ""}
       ${tick ? `<small>${label}</small>` : ""}</div>`;
      })
      .join("");
    return `<div class="pm-chart" style="--step:${92 / Math.max(n - 1, 1)}%">${grid}${pic}${ticks}</div>`;
  }
  function requestRow(raw) {
    // Show only access log metadata. Discard free text, headers and URL parameters.
    const stamp = raw.match(/\b\d\d:\d\d:\d\d\b/);
    const hit = raw.match(
      /\b([1-5]\d\d)\s*\|\s*([.\d]+\s*(?:µs|μs|ms|ns|s|m))\s*\|[^|]*\|\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+["']?(\/v\d+(?:beta)?\/[\w./:-]+)/i,
    );
    if (!stamp || !hit) return "";
    const route = hit[4].replace(/\/(resp_|msg_|chatcmpl-|file-)[^/]+/g, "/…");
    return `<div class="pm-event"><time>${stamp[0]}</time><b class="${+hit[1] >= 400 ? "pm-error" : ""}">${hit[1]}</b><span>${hit[3]} <em>${esc(route)}</em></span><time>${esc(hit[2])}</time></div>`;
  }
  function feed(c) {
    const events = lines.length > 0;
    const list = events
      ? lines.join("")
      : c.buckets
          .slice(-5)
          .reverse()
          .map(
            (r, i) =>
              `<div class="pm-event pm-bucket"><time>${esc(timeLabel(r, c.buckets.length - 1 - i, c.buckets.length))}</time><span>${number(r.success + r.failed)}</span><strong>${number(r.success)}</strong><time class="${r.failed ? "pm-error" : ""}">${number(r.failed)}</time></div>`,
          )
          .join("");
    const columns =
      events || !list
        ? ""
        : `<div class="pm-columns"><span>${copy("Time", "时间")}</span><span>${copy("Requests", "请求")}</span><span>${t("ok")}</span><span>${t("fail")}</span></div>`;
    return `<div class="pm-row pm-sub"><strong>${events ? copy("Recent requests", "最近请求") : copy("Recent intervals", "最近时段")}</strong><a href="#/logs">${copy("View logs", "查看日志")} ${icon("arrow")}</a></div>${columns}${list || `<div class="pm-empty">${copy("No activity yet", "暂无活动")}</div>`}`;
  }
  function gauge(signals, key, label) {
    const w = windowOf(signals, key, key === "5h" ? 5 : 168);
    const valid =
      w &&
      w.end > Date.now() &&
      Number.isFinite(
        parseFloat(
          signals["Anthropic-Ratelimit-Unified-" + key + "-Utilization"],
        ),
      );
    const pct = valid ? Math.round(w.util * 100) : null;
    const reset = valid
      ? w.end - Date.now() < 864e5
        ? t("in") + " " + dur(w.end - Date.now())
        : fmtTime(w.end, true)
      : copy("No current data", "暂无当前数据");
    return `<div class="pm-meter ${pct >= 90 ? "pm-high" : pct >= 70 ? "pm-mid" : ""}" title="${valid ? esc(fmtTime(w.end, true)) : ""}">
      <div class="pm-dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45"/><circle r="37" cx="50" cy="50" stroke-dasharray="0.85 3.8" class="pm-ticks"/>
      ${pct ? `<circle r="45" cx="50" cy="50" class="pm-progress" pathLength="100" stroke-dasharray="${pct} 100"/>` : ""}</svg>
      <div><b>${valid ? pct + "<small>%</small>" : "—"}</b><span>${t("used")}</span></div></div>
      <strong>${label}</strong><small>${valid ? t("resets") + " " : ""}${esc(reset)}</small></div>`;
  }
  function accountRole(f, files, strategy) {
    return strategy === "fill-first"
      ? roleOf(
          f,
          files.filter(
            (x) => (x.provider || x.type) === (f.provider || f.type),
          ),
        )
      : null;
  }
  function routeActive(f, files, strategy) {
    const role = accountRole(f, files, strategy);
    return (
      status(f)[0] === "cpa-ok" &&
      role?.[0] !== "off" &&
      (role?.[0] !== "reserve" ||
        !files.some(
          (x) =>
            (x.provider || x.type) === (f.provider || f.type) &&
            x.priority > f.priority &&
            status(x)[0] === "cpa-ok",
        ))
    );
  }
  function account(f, files, total, strategy) {
    const st = status(f),
      active = st[0] === "cpa-ok",
      signals = sig(f);
    const name = String(f.email || f.label || f.name || "Account");
    const provider = String(f.provider || f.type || "").replace(/^./, (c) =>
      c.toUpperCase(),
    );
    const role = accountRole(f, files, strategy);
    const subtitle = [
      provider,
      role?.[1],
      typeof f.priority === "number" ? t("prio") + " " + f.priority : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const series = (f.recent_requests || []).slice(-20),
      counts = series.map(
        (r) => Number(r.success || 0) + Number(r.failed || 0),
      ),
      max = Math.max(1, ...counts);
    const sum = counts.reduce((a, b) => a + b, 0);
    const ratio = total ? (sum * 100) / total : 0;
    const percent =
      ratio > 0 && ratio < 1
        ? "<1"
        : ratio > 99 && ratio < 100
          ? ">99"
          : Math.round(ratio);
    const share = !series.length
      ? copy("No recent data", "暂无近期数据")
      : total && sum <= total
        ? esc(percent) + "% " + copy("of requests", "请求占比")
        : number(sum) + " " + copy("requests", "请求");
    const bars = counts
      .map(
        (v, i) =>
          `<i class="${series[i].failed ? "pm-fail" : ""}" style="height:${Math.max(2, Math.round((v / max) * 20))}px;opacity:${v ? 1 : 0.28}"></i>`,
      )
      .join("");
    const cd = cooldowns(f).find((c) => c.end > Date.now());
    const available = routeActive(f, files, strategy);
    return `<div class="pm-branch ${available ? "pm-on" : ""}">
     <div class="pm-wire"><span>${icon(available ? "bolt" : "pause")}${role?.[0] === "drain" ? copy("Primary", "主用") : role?.[1] || st[1]}</span></div>
     <article class="pm-card">
       <div class="pm-detail">
        <div class="pm-person"><div class="pm-avatar">${esc(name.slice(0, 1).toUpperCase())}</div>
        <div><strong title="${esc(name)}">${esc(name)}</strong><small>${esc(subtitle)}</small></div></div>
        <div class="pm-state ${active ? "pm-good" : "pm-limited"}"><i></i>${st[1]}${cd ? " · " + esc(fmtTime(cd.end, true)) : ""}</div>
        <div class="pm-history" title="${t("ok")}: ${number(f.success)} · ${t("fail")}: ${number(f.failed)}"><strong>${share}</strong><div class="pm-bars">${bars}</div></div>
        <span class="pm-summary">${copy("All time", "累计")} · ${number(f.success)} ${copy("ok", "成功")} · ${number(f.failed)} ${copy("failed", "失败")}</span>
       </div>
       ${gauge(signals, "5h", t("w5"))}${gauge(signals, "7d", t("w7"))}
     </article></div>`;
  }
  function metric(key, label, value, note) {
    return `<div class="pm-metric"><div class="pm-symbol">${icon(key)}</div><div><small>${label}</small><b>${value}</b> <span>${note}</span></div></div>`;
  }
  function update(id, html) {
    const el = root.querySelector("#pm-" + id);
    if (el.previousMarkup !== html) {
      const focused = el.contains(document.activeElement)
        ? Array.from(el.querySelectorAll("button,[tabindex]")).indexOf(
            document.activeElement,
          )
        : -1;
      el.innerHTML = html;
      el.previousMarkup = html;
      if (focused >= 0)
        el.querySelectorAll("button,[tabindex]")[focused]?.focus({
          preventScroll: true,
        });
    }
  }
  // Connect each card to the actual proxy center, even when labels wrap or rows are added.
  function drawWires() {
    const svg = root.querySelector(".pm-paths");
    if (!svg || !svg.clientWidth) return;
    const rect = svg.getBoundingClientRect(),
      mid = rect.height / 2,
      w = rect.width;
    const tracks = Array.from(root.querySelectorAll(".pm-branch")).map(
      (branch) => {
        const card = branch.getBoundingClientRect();
        const end = card.top + card.height / 2 - rect.top;
        const on = branch.classList.contains("pm-on");
        const direction = Math.sign(end - mid),
          radius = Math.min(14, Math.abs(end - mid) / 2);
        const bend = w * 0.24;
        const route =
          radius < 1
            ? "M0 " + mid + " H" + w
            : `M0 ${mid} H${bend - radius} Q${bend} ${mid} ${bend} ${mid + radius * direction} V${end - radius * direction} Q${bend} ${end} ${bend + radius} ${end} H${w}`;
        return `<g stroke="${on ? "var(--accent)" : "var(--standby)"}" stroke-width="2" fill="none"><path d="${route}" ${on ? "" : 'stroke-dasharray="5 5"'}/><path d="M${w * 0.64 - 4} ${end - 4}l5 4-5 4"/><circle cx="${w}" cy="${end}" r="4" fill="var(--paper)"/></g>`;
      },
    );
    svg.innerHTML =
      tracks.join("") +
      `<circle cx="0" cy="${mid}" r="4" fill="var(--paper)" stroke="var(--accent)" stroke-width="2"/>`;
  }
  function draw() {
    if (!current || disposed) return;
    const {
      traffic: c,
      counts,
      connected,
      files: data,
      strategy,
      host,
      version,
      windowLabel,
    } = current;
    const files = (data || [])
      .slice()
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));
    const healthy = files.filter((f) => status(f)[0] === "cpa-ok").length;
    const rate =
      c.successRate == null
        ? "—"
        : c.totalFailure > 0 && c.successRate >= 99.95
          ? ">99.9%"
          : Math.round(c.successRate * 10) / 10 + "%";
    update(
      "heading",
      `<div><h1>${copy("Traffic monitor", "流量监控")}</h1><span class="pm-flag ${connected ? "pm-good" : "pm-limited"}"><i></i>${connected ? copy("Connected", "已连接") : copy("Offline", "离线")}</span>${version ? '<span class="pm-subtle">v' + esc(version.replace(/^v/i, "")) + "</span>" : ""}</div>
      <a href="#/ai-providers">${copy("Manage providers", "管理服务商")} ${icon("arrow")}</a>`,
    );
    update(
      "stats",
      metric(
        "activity",
        copy("Requests handled", "请求总数"),
        connected ? number(c.total) : "—",
        "",
      ) +
        metric(
          "ok",
          copy("Success rate", "成功率"),
          rate,
          number(c.totalFailure) + " " + t("fail"),
        ) +
        metric(
          "accounts",
          copy("Credentials", "凭据"),
          number(counts.credentials),
          data ? healthy + " " + t("active") : "",
        ) +
        metric(
          "box",
          copy("Models", "模型"),
          number(counts.models),
          number(counts.providerKeys) +
            " " +
            copy("provider keys", "服务商密钥"),
        ),
    );
    update(
      "graph",
      `<div class="pm-sub pm-row"><strong><i></i>${copy("Requests / 10 min", "请求 / 10 分钟")}</strong><span>${icon("clock")} ${esc(windowLabel)}</span></div>${chart(c)}`,
    );
    update("feed", feed(c));
    const problem = healthy < files.length;
    const reserveLimited = files.some(
      (f) =>
        accountRole(f, files, strategy)?.[0] === "reserve" &&
        status(f)[1] === t("limited"),
    );
    const info = problem
      ? `<span class="pm-attn">${icon("warn")}${reserveLimited ? copy("Reserve rate limited", "备用账号已限流") : files.length - healthy + " " + copy("inactive", "未激活")}</span>`
      : "";
    update(
      "routing",
      `<div><h2>${copy("Account routing", "账号路由")}</h2>${info}</div><a href="#/routing">${copy("Routing settings", "路由设置")} ${icon("arrow")}</a>`,
    );
    const branches = files
      .map((f) => account(f, files, c.total, strategy))
      .join("");
    update(
      "map",
      files.length
        ? `<div class="pm-sources"><div class="pm-node"><div>${icon("cli")}</div><strong>${copy("CLI requests", "CLI 请求")}</strong><small>${number(c.total)} ${copy("received", "已接收")}</small></div>
      <div class="pm-link">${icon("arrow")}</div><div class="pm-node pm-proxy">${connected ? "<i></i>" : ""}<div>${icon("proxy")}</div><strong>${copy("Local proxy", "本地代理")}</strong><small>${esc(host)}</small></div></div>
      <div class="pm-accounts">${branches}<svg class="pm-paths" aria-hidden="true"></svg></div>`
        : `<p class="pm-empty">${data ? t("none") : copy("Account data unavailable", "账号数据不可用")}</p>`,
    );
    drawWires();
    update(
      "calendar",
      files.some((f) => (f.provider || f.type) === "claude") ? qwin(files) : "",
    );
    root
      .closest('[class*="dashboard-module__page___"]')
      ?.classList.add("pm-ready");
  }
  root.innerHTML = `<div class="pm-row pm-heading" id="pm-heading"></div><section class="pm-overview"><div id="pm-stats"></div><div class="pm-console"><div id="pm-graph"></div><div id="pm-feed"></div></div></section><div class="pm-row pm-heading" id="pm-routing"></div><div id="pm-map"></div><div id="pm-calendar"></div>`;
  const resize = new ResizeObserver(drawWires);
  resize.observe(root.querySelector("#pm-map"));
  function onClick(e) {
    const button = e.target.closest("[data-qm],[data-qn]");
    if (!button) return;
    if (button.dataset.qm) {
      QMODE = button.dataset.qm;
      QOFF = 0;
      try {
        localStorage.setItem("cpa-qw-mode", QMODE);
      } catch {}
    } else {
      const n = +button.dataset.qn;
      QOFF = n ? QOFF + n : 0;
    }
    draw();
  }
  root.addEventListener("click", onClick);
  async function readLogs() {
    if (
      disposed ||
      reading ||
      document.hidden ||
      !current?.connected ||
      !current.logging
    )
      return;
    reading = true;
    try {
      const data = await api.logs();
      lines = data.lines
        .slice(-80)
        .reverse()
        .map(requestRow)
        .filter(Boolean)
        .slice(0, 5);
    } catch {
      lines = [];
    } finally {
      reading = false;
    }
    if (!disposed && current.connected && current.logging)
      update("feed", feed(current.traffic));
  }
  async function reload() {
    if (document.hidden || disposed || !current?.connected || refreshPending)
      return;
    refreshPending = true;
    try {
      await current.refresh();
    } finally {
      refreshPending = false;
    }
  }
  const timer = setInterval(reload, 30000),
    logTimer = setInterval(readLogs, 12000);
  document.addEventListener("visibilitychange", reload);
  return {
    set(next) {
      const start =
        next.logging &&
        next.connected &&
        (!current?.logging || !current?.connected);
      current = next;
      if (!next.logging || !next.connected) lines = [];
      draw();
      if (start) readLogs();
    },
    destroy() {
      disposed = true;
      resize.disconnect();
      clearInterval(timer);
      clearInterval(logTimer);
      document.removeEventListener("visibilitychange", reload);
      root.removeEventListener("click", onClick);
    },
  };
}
