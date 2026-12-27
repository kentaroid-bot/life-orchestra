'use strict';
const $=s=>document.querySelector(s),start=$('#start'),demo=$('#demo'),again=$('#again'),modes=$('#modes'),
      volume=$('#volume'),sense=$('#sense'),voice=$('#voice'),notice=$('#notice'),badge=$('#badge');
let session=null, score=[], pulses=[],strength=0, n=0;
const mode=()=>$('#modes input:checked').value;
const help=notice.textContent;
modes.onchange=()=>notice.textContent=mode()==='listen'?help:'イヤホン推奨。入力元を開始後に表示します。音量は小さめに。最初の3秒は静かに。';
function gain(){return (+volume.value/100)**1.4*.8}
for(const control of [volume,sense])control.oninput=()=>{
  control.nextElementSibling.value=control.value;
  if(session && session.instrument)session.instrument.output.gain.setTargetAtTime(gain(),session.ctx.currentTime,.025);
};
function displayTime(t){
  const str=x=>String(Math.floor(x)).padStart(2,'0');
  $('#clock').textContent=str(t/60)+':'+str(t%60);
}
function meter(db,gate){
  const percent=d=>100*clamp((d+110)/110)+'%';
  $('#level').style.width=percent(db);$('#threshold').style.left=percent(gate);
}
function controls(){
  document.body.dataset.on=!!session;
  start.querySelector('span').textContent=session?'停止':'マイクで始める';
  start.querySelector('svg').style.display=session?'none':'block';
  demo.disabled=modes.disabled=!!session;
  again.hidden=!!session||!score.length;
}
function release(s){
  if(s.stream)for(const t of s.stream.getTracks()){t.onended=null;t.stop()}
  s.stream=null;
  if(s.src){s.src.disconnect();s.src=null}
  s.detector=null;
}
function end(msg='停止しました。'){
  const s=session;
  session=null;
  if(s){
    release(s);
    if(s.ctx){s.ctx.onstatechange=null;s.ctx.close().catch(()=>{})}
    if(s.phase==='capture' && s.events.length)score=s.events;
  }
  badge.textContent='待機中';$('#input').textContent='入力の強さ';
  meter(-110,-50);strength=0;notice.textContent=msg;
  controls();
}
function playEvent(s,e){
  s.instrument.play(e,voice.value);
  pulses.push({at:performance.now(),power:e.strength});
}
function count(k){n=k;$('#count').textContent=k}
function playback(s,events,kind){
  release(s);
  if(!events.length){end('反応がありませんでした。マイクの位置を変えるか、感度を少し上げて再度お試しください。');return}
  s.phase=kind;s.events=events;s.index=0;s.t0=s.ctx.currentTime;count(0);
  badge.textContent=kind==='demo'?'試聴中':'再演中';
  $('#input').textContent='演奏の強さ';
  notice.textContent=kind==='demo'?'試聴中。人工の信号を演奏しています。楽器を切り替えてみてください。':'マイクを切りました。集めた'+events.length+'個の反応を、最初の一音から再演します。';
  s.offset=events[0].at;
}
function tick(s){
  if(s!==session)return;
  const t=s.ctx.currentTime,dt=Math.max(0,t-s.t0);
  displayTime(dt);
  if(s.phase==='demo'||s.phase==='replay'){
    while(s.index<s.events.length && s.events[s.index].at-s.offset<=dt){
      const e=s.events[s.index++];playEvent(s,e);count(s.index);strength=e.strength;
    }
    meter(-106+strength*90,-50);
    strength*=.94;
    if(dt>s.events.at(-1).at-s.offset+2.8){
      end(s.phase==='demo'?'試聴が終わりました。次はおなかの音で。':'演奏が終わりました。楽器を変えて同じ演奏を聴き直せます。');return;
    }
  }else{
    const calibrating=dt<3, live=mode()==='live';
    const reading=s.detector.read(t,+sense.value,calibrating);
    meter(reading.db,reading.gate);
    strength=clamp((reading.db-reading.gate+20)/42);
    if(calibrating){
      badge.textContent='調整中 '+Math.ceil(3-dt);
    }else{
      const elapsed=dt-3;
      if(s.phase==='calibrate'){
        s.phase=live?'live':'capture';
        badge.textContent=live?'演奏中':'観測中';
        notice.textContent=live?'入力に合わせて演奏中。鳴りすぎるときは感度を下げてください。':'20秒間、反応を集めます。今は音が出ません。';
      }
      displayTime(live?elapsed:Math.ceil(Math.max(0,20-elapsed)));
      if(reading.hit){
        const e=gesture(reading.hit,elapsed,s.prev);
        s.prev=e;count(n+1);
        if(live)playEvent(s,e);
        else{s.events.push(e);pulses.push({at:performance.now(),power:e.strength})}
      }
      if(!n && elapsed>6)notice.textContent='まだ反応がありません。入力の目盛りを見ながら感度や当てる位置を調整できます。';
      if(n===1 && reading.hit)notice.textContent=live?'反応に合わせて演奏しています。':'最初の反応を拾いました。残り時間がゼロになると演奏します。';
      if(!live && elapsed>=20){score=s.events;playback(s,score,'replay')}
    }
  }
  if(s===session)requestAnimationFrame(()=>tick(s));
}
async function begin(kind){
  if(session)return;
  const s=session={phase:'starting',events:[]};
  controls();count(0);displayTime(0);
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    s.ctx=new Audio();
    const running=s.ctx.resume();
    s.instrument=new Instrument(s.ctx,gain());
    if(kind==='mic'){
      if(!navigator.mediaDevices?.getUserMedia){
        end('Safariでこのページを直接開いてください。試聴はマイクなしで使えます。');return;
      }
      badge.textContent='準備中';
      notice.textContent='マイクの許可を確認中。許可すると3秒間、周囲の音を測ります。';
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
      if(s!==session){stream.getTracks().forEach(t=>t.stop());return}
      s.stream=stream;
      const track=stream.getAudioTracks()[0];
      track.onended=()=>{if(session===s)end('マイクが停止しました。もう一度開始できます。')};
      $('#input').textContent=(track.label||'マイク').slice(0,22);
      s.src=s.ctx.createMediaStreamSource(stream);
      s.detector=new Detector(s.ctx);
      s.src.connect(s.detector.node); // The microphone has no path to the speakers.
      score=[];s.phase='calibrate';
      notice.textContent='周囲の音を測っています。お腹に当てたまま静かにお待ちください。';
    }
    await running;
    if(session!==s)return;
    if(s.ctx.state!=='running')await s.ctx.resume();
    if(session!==s)return;
    s.ctx.onstatechange=()=>{
      if(s===session && ['interrupted','suspended'].includes(s.ctx.state))end('演奏が中断されました。画面を開いたまま再開してください。');
    };
    s.t0=s.ctx.currentTime;
    if(kind==='demo'){
      const events=[];let t=0;
      for(let i=0;i<13;i++){
        const gap=.27+Math.random()**2*.99;
        t+=gap;events.push(gesture({brightness:Math.random(),force:.35+Math.random()*.6,gap},t,events.at(-1)));
      }
      playback(s,events,'demo');
    }
    if(kind==='replay')playback(s,score,'replay');
    tick(s);
  }catch(err){
    if(s!==session)return;
    const messages={NotAllowedError:'マイクが許可されていません。SafariのWebサイト設定でマイクを許可して再度お試しください。',NotFoundError:'マイクが見つかりません。試聴はマイクなしで使えます。',NotReadableError:'マイクを使用中のアプリを閉じて再度お試しください。'};
    end(messages[err.name]||'音声を開始できませんでした。Safariで開き直してお試しください。');
  }
}
start.onclick=()=>session?end():begin('mic');
demo.onclick=()=>begin('demo');again.onclick=()=>begin('replay');
function hide(){if(session)end('画面を離れたため停止しました。')}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()});
window.addEventListener('pagehide',hide);
controls();

// A moving score of concentric filaments. No microphone data leaves the page.
const canvas=$('canvas'),pen=canvas.getContext('2d'),quiet=matchMedia('(prefers-reduced-motion: reduce)');
let last=0;
function paint(now){
  requestAnimationFrame(paint);
  if(now-last<(quiet.matches?120:32))return;
  last=now;
  const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(devicePixelRatio,2);
  if(!w||!h)return;
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  }
  pen.setTransform(d,0,0,d,0,0);pen.clearRect(0,0,w,h);
  pen.translate(w/2,h/2);
  const t=quiet.matches?0:now*.00047,r=Math.min(h*.32,w*.22);
  const glow=pen.createRadialGradient(0,0,0,0,0,r*1.48);
  glow.addColorStop(0,'#fb997043');glow.addColorStop(.5,'#bf798225');glow.addColorStop(1,'#bb956700');
  pen.fillStyle=glow;pen.fillRect(-w/2,-h/2,w,h);
  for(let j=0;j<30;j++){
    const q=j/29;
    pen.beginPath();
    for(let i=0;i<=180;i++){
      const u=i*Math.PI/90,a=u+.73*q+t*.26;
      const rad=r*(.36+.64*q+.13*Math.sin(3*u+t+q*4)+(.08+strength*.1)*Math.cos(5*u-t*1.7+q*3)+.05*Math.sin(u*8+t));
      pen.lineTo(Math.cos(a)*rad,Math.sin(a)*rad);
    }
    pen.closePath();
    pen.lineWidth=.92;pen.strokeStyle='hsla('+(q<.68?22+q*30:169+q*9)+',90%,77%,'+(.32+.28*Math.sin(q*7)**2)+')';pen.stroke();
  }
  pulses=pulses.filter(p=>now-p.at<1450);
  for(const p of pulses){
    const u=(now-p.at)/1450;
    pen.beginPath();pen.arc(0,0,r*(.3+u*1.3),0,Math.PI*2);
    pen.strokeStyle='rgba(255,214,170,'+(1-u)*p.power+')';pen.lineWidth=1.7;pen.stroke();
  }
  for(let i=0;i<64;i++){
    const a=i*2.4+t*.17,dist=r*(1.14+.27*Math.sin(i*4.3));
    pen.beginPath();pen.arc(Math.cos(a)*dist,Math.sin(a)*dist,.5+(i%4)*.23,0,Math.PI*2);
    pen.fillStyle=i%2?'#efcf9977':'#a9dfd099';pen.fill();
  }
}
requestAnimationFrame(paint);
