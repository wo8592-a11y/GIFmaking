(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const upload = $("#editor-upload"), input=$("#editor-file"), workspace=$("#editor-workspace");
  let sourceFile=null, sourceInfo=null, frames=[], originalFrames=[], edited=null, currentTool="resize", locked=true, busy=false, previewPending=true, previewFrame=0, playbackFrame=0, previewTimer=null, resultUrl=null, scrubLocked=false;
  let editHistory=[],historyCursor=0;
  let overlayPos={sticker:{x:50,y:50},text:{x:50,y:88}}, overlayRanges={sticker:{start:0,end:100},text:{start:0,end:100}};
  let settings={scaleX:100,scaleY:100,rotate:0,flipX:false,flipY:false,speed:1,reverse:false,filter:"none",invert:false,start:0,end:100};
  const toolNames={resize:"Resize",crop:"Crop",downsize:"Downsizing",format:"Format Convert",rotate:"Rotate",optimize:"Optimize",reverse:"Reverse",speed:"Speed",cut:"Cut",effects:"Filter & Color",sticker:"Sticker",text:"Text"};
  function bytes(n){if(n<1024)return n+" B";let v=n/1024,u="KB";if(v>=1024){v/=1024;u="MB"}return v.toFixed(2)+" "+u}
  function message(t,bad=true){$("#editor-upload-message").textContent=t;$("#editor-upload-message").style.color=bad?"#b42318":"#08734f"}
  async function decode(file){
    if(typeof ImageDecoder!=="function")throw Error("이 브라우저는 GIF 프레임 편집을 지원하지 않습니다. 최신 Chrome 또는 Edge를 이용해 주세요.");
    const dec=new ImageDecoder({data:await file.arrayBuffer(),type:"image/gif"});await dec.tracks.ready;
    const track=dec.tracks.selectedTrack;if(!track)throw Error("GIF 프레임을 읽을 수 없습니다.");
    const out=[];let w=0,h=0;
    for(let i=0;i<track.frameCount;i++){
      const d=await dec.decode({frameIndex:i});const im=d.image;w=im.displayWidth;h=im.displayHeight;
      const c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").drawImage(im,0,0);out.push({canvas:c,delay:Math.max(20,im.duration?im.duration/1000:100)});im.close();
    }
    dec.close();return {frames:out,width:w,height:h};
  }
  function infoHtml(file,info){return [["파일명",file.name],["용량",bytes(file.size)],["해상도",info.width+" × "+info.height],["프레임",info.frames.length+"장"],["재생 시간",(info.frames.reduce((a,f)=>a+f.delay,0)/1000).toFixed(2)+"초"]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}
  function accept(file){
    if(!file)return;if(!(file.type==="image/gif"||/\.gif$/i.test(file.name))){message("GIF 형식이 아닙니다. 편집 가능한 파일 형식은 GIF(.gif)입니다. GIF 파일을 선택해 주세요.");return}
    message("GIF를 불러오는 중입니다.",false);
    decode(file).then(info=>{
      clearResult();
      editHistory=[];historyCursor=0;updateHistoryButtons();
      sourceFile=file;sourceInfo=info;frames=info.frames;originalFrames=info.frames.map(f=>({canvas:f.canvas,delay:f.delay}));edited=null;previewPending=true;previewFrame=0;playbackFrame=0;overlayPos={sticker:{x:50,y:50},text:{x:50,y:88}};overlayRanges={sticker:{start:0,end:100},text:{start:0,end:100}};settings.scaleX=info.width;settings.scaleY=info.height;settings.speed=1;settings.rotate=0;settings.flipX=false;settings.flipY=false;settings.filter="none";settings.invert=false;settings.start=0;settings.end=100;
      $("#editor-original").src=URL.createObjectURL(file);$("#original-info").innerHTML=infoHtml(file,info);
      $("#editor-save-name").value=file.name.replace(/\.gif$/i,"")+"_ed.gif";
      $("#result-panel").hidden=true;$("#editor-upload").hidden=true;workspace.hidden=false;
      $("#original-body").hidden=false;$("#toggle-original").textContent="−";renderTool("resize");
    }).catch(e=>message(e.message||"GIF를 읽지 못했습니다."));
  }
  $("#editor-browse").onclick=()=>input.click();
  input.onchange=()=>{if(input.files.length)accept(input.files[0]);input.value=""};
  ["dragenter","dragover"].forEach(ev=>upload.addEventListener(ev,e=>{e.preventDefault();upload.classList.add("is-over")}));
  ["dragleave","drop"].forEach(ev=>upload.addEventListener(ev,e=>{e.preventDefault();upload.classList.remove("is-over")}));
  upload.addEventListener("drop",e=>{const f=[...e.dataTransfer.files];if(f.length!==1){message("한 번에 GIF 파일 하나만 선택할 수 있습니다.");return}accept(f[0])});
  $("#toggle-original").onclick=()=>{$("#original-body").hidden=!$("#original-body").hidden;$("#toggle-original").textContent=$("#original-body").hidden?"+":"−";if(!$("#original-body").hidden)requestAnimationFrame(updateLivePreview)};
  $("#editor-reset").onclick=()=>{clearTimeout(previewTimer);clearResult();sourceFile=null;sourceInfo=null;frames=[];originalFrames=[];editHistory=[];historyCursor=0;updateHistoryButtons();workspace.hidden=true;upload.hidden=false;message("")};
  $("#result-delete").onclick=clearResult;
  $("#edit-undo").onclick=undoEdit;$("#edit-redo").onclick=redoEdit;$("#edit-reset-all").onclick=resetAllEdits;
  $("#editor-tool-menu").addEventListener("click",e=>{const b=e.target.closest("[data-tool]");if(b)renderTool(b.dataset.tool)});
  $("#editor-tool-panel").addEventListener("input",e=>{previewPending=true;if(currentTool==="cut"&&(e.target.id==="ctl-start"||e.target.id==="ctl-end")){if(e.target.id==="ctl-start"&&Number($("#ctl-start").value)>=Number($("#ctl-end").value)){$("#ctl-end").value=Math.min(100,Number($("#ctl-start").value)+1);$("#out-end").textContent=$("#ctl-end").value+"%"}if(e.target.id==="ctl-end"&&Number($("#ctl-end").value)<=Number($("#ctl-start").value)){$("#ctl-start").value=Math.max(0,Number($("#ctl-end").value)-1);$("#out-start").textContent=$("#ctl-start").value+"%"}settings.start=Number($("#ctl-start").value);settings.end=Number($("#ctl-end").value);updateCutScrub(e.target.id==="ctl-start"?"start":"end")}else if((currentTool==="sticker"||currentTool==="text")&&e.target.id.startsWith("ctl-"+currentTool+"-")&&(e.target.id.endsWith("-start")||e.target.id.endsWith("-end"))){const edge=e.target.id.endsWith("-start")?"start":"end";if(edge==="start"&&Number(e.target.value)>=overlayRanges[currentTool].end){overlayRanges[currentTool].end=Math.min(100,Number(e.target.value)+1);$("#ctl-"+currentTool+"-end").value=overlayRanges[currentTool].end;$("#out-"+currentTool+"-end").textContent=overlayRanges[currentTool].end+"%"}if(edge==="end"&&Number(e.target.value)<=overlayRanges[currentTool].start){overlayRanges[currentTool].start=Math.max(0,Number(e.target.value)-1);$("#ctl-"+currentTool+"-start").value=overlayRanges[currentTool].start;$("#out-"+currentTool+"-start").textContent=overlayRanges[currentTool].start+"%"}overlayRanges[currentTool][edge]=Number(e.target.value);updateOverlayTimeline(currentTool);updateOverlayScrub(currentTool,edge)}else updateLivePreview()});
  $("#editor-tool-panel").addEventListener("change",()=>{previewPending=true;updateLivePreview()});
  window.addEventListener("resize",()=>updateLivePreview());
  function range(label,key,min,max,val,unit=""){return `<label class="field">${label}<output id="out-${key}">${val}${unit}</output><input type="range" id="ctl-${key}" min="${min}" max="${max}" value="${val}"></label>`}
  function panelButtons(){return `<div class="tool-actions"><button class="btn btn--ghost" data-back type="button">Back</button><button class="btn btn--ghost" data-reset-tool type="button" title="현재 도구의 설정만 기본값으로 되돌립니다">이 도구만 초기화</button><button class="btn" data-go type="button">Go!</button></div>`}
  function updateHistoryButtons(){const undo=$("#edit-undo"),redo=$("#edit-redo");if(undo)undo.disabled=historyCursor===0;if(redo)redo.disabled=historyCursor>=editHistory.length}
  function recordHistory(tool,beforeFrames,beforeEdited){editHistory=editHistory.slice(0,historyCursor);editHistory.push({tool,beforeFrames,beforeEdited,afterFrames:frames.map(f=>({canvas:f.canvas,delay:f.delay})),afterEdited:edited});if(editHistory.length>10)editHistory.shift();historyCursor=editHistory.length;updateHistoryButtons();$("#edit-history-status").textContent=`${toolNames[tool]} 편집을 적용했습니다. 되돌리기와 앞으로 가기를 사용할 수 있습니다.`}
  function restoreHistory(entry,after){frames=(after?entry.afterFrames:entry.beforeFrames).map(f=>({canvas:f.canvas,delay:f.delay}));const state=after?entry.afterEdited:entry.beforeEdited;if(state)showResult(state.blob,state.ext,state.title,state.w,state.h);else clearResult();playbackFrame=0;previewFrame=0;previewPending=true;updateLivePreview();startPreviewLoop()}
  function undoEdit(){if(historyCursor===0)return;const entry=editHistory[--historyCursor];restoreHistory(entry,false);updateHistoryButtons();$("#edit-history-status").textContent=`${toolNames[entry.tool]} 편집을 되돌렸습니다.`}
  function redoEdit(){if(historyCursor>=editHistory.length)return;const entry=editHistory[historyCursor++];restoreHistory(entry,true);updateHistoryButtons();$("#edit-history-status").textContent=`${toolNames[entry.tool]} 편집을 다시 적용했습니다.`}
  function resetTool(tool){const canUndo=historyCursor>0&&editHistory[historyCursor-1].tool===tool;if(tool==="resize"){settings.scaleX=sourceInfo.width;settings.scaleY=sourceInfo.height;locked=true}else if(tool==="rotate"){settings.rotate=0;settings.flipX=false;settings.flipY=false}else if(tool==="speed")settings.speed=1;else if(tool==="cut"){settings.start=0;settings.end=100}else if(tool==="effects"){settings.filter="none";settings.invert=false}else if(tool==="sticker"||tool==="text"){overlayRanges[tool]={start:0,end:100};overlayPos[tool]=tool==="sticker"?{x:50,y:50}:{x:50,y:88}}renderTool(tool);if(canUndo){undoEdit();$("#edit-history-status").textContent=`${toolNames[tool]} 설정을 초기화하고 마지막 ${toolNames[tool]} 적용도 되돌렸습니다.`}else{$("#edit-history-status").textContent=`${toolNames[tool]} 설정만 초기화했습니다. 이미 적용된 편집은 위의 되돌리기 버튼으로 취소할 수 있습니다.`}}
  function resetAllEdits(){if(!sourceInfo)return;frames=originalFrames.map(f=>({canvas:f.canvas,delay:f.delay}));settings={scaleX:sourceInfo.width,scaleY:sourceInfo.height,rotate:0,flipX:false,flipY:false,speed:1,reverse:false,filter:"none",invert:false,start:0,end:100};overlayPos={sticker:{x:50,y:50},text:{x:50,y:88}};overlayRanges={sticker:{start:0,end:100},text:{start:0,end:100}};editHistory=[];historyCursor=0;clearResult();playbackFrame=0;previewFrame=0;previewPending=true;renderTool(currentTool);updateHistoryButtons();$("#edit-history-status").textContent="모든 편집을 원본으로 초기화했습니다."}
  function renderTool(tool){
    currentTool=tool;$("#editor-tool-menu").querySelectorAll("button").forEach(b=>b.classList.toggle("is-active",b.dataset.tool===tool));
    let h=`<h4>${toolNames[tool]}</h4>`;
    if(tool==="resize"){
      h+=`<p class="tool-note">원본 ${sourceInfo.width} × ${sourceInfo.height}px · 축별 5%–300%</p>
      ${range("X축 너비","sx",Math.max(1,Math.round(sourceInfo.width*.05)),Math.round(sourceInfo.width*3),settings.scaleX,"px")}
      <div class="lock-row"><span>↔ X</span><button id="ratio-lock" type="button" title="비율 잠금">${locked?"🔒":"🔓"}</button><span>Y ↕</span></div>
      ${range("Y축 높이","sy",Math.max(1,Math.round(sourceInfo.height*.05)),Math.round(sourceInfo.height*3),settings.scaleY,"px")}${panelButtons()}`;
    } else if(tool==="rotate") h+=`<label class="field">회전<select id="rot"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label><label class="check"><input id="flipx" type="checkbox"> 좌우 뒤집기</label><label class="check"><input id="flipy" type="checkbox"> 상하 뒤집기</label>${panelButtons()}`;
    else if(tool==="reverse")h+=`<p>애니메이션 프레임 순서를 반대로 재생합니다.</p>${panelButtons()}`;
    else if(tool==="speed")h+=`<label class="field">재생 속도<select id="speed"><option value=".25">0.25배</option><option value=".5">0.5배</option><option value=".75">0.75배</option><option value="1" selected>1배</option><option value="1.25">1.25배</option><option value="1.5">1.5배</option><option value="2">2배</option><option value="3">3배</option></select></label>${panelButtons()}`;
    else if(tool==="cut")h+=`<div class="cut-filmstrip" id="cut-filmstrip" aria-label="프레임 장면 미리보기"></div><p class="tool-note" id="cut-frame-caption">프레임을 움직여 장면을 확인하세요.</p>${range("시작 지점 (%)","start",0,99,settings.start,"%")}${range("종료 지점 (%)","end",1,100,settings.end,"%")}<p class="tool-note">썸네일을 드래그하거나 구간 슬라이더를 움직여 선택합니다.</p>${panelButtons()}`;
    else if(tool==="downsize")h+=`<p>용량을 줄일 방법을 선택하세요.</p><label class="check"><input type="checkbox" id="ds-size" checked> 가로·세로 크기 축소 (75%)</label><label class="check"><input type="checkbox" id="ds-frames"> 프레임 수 줄이기 (절반)</label><label class="check"><input type="checkbox" id="ds-colors"> 색상 수 줄이기</label>${panelButtons()}`;
    else if(tool==="crop")h+=`<label class="field">비율<select id="crop-ratio"><option value="1">1:1</option><option value="1.333">4:3</option><option value="1.777">16:9</option><option value="0.75">3:4</option><option value="source">원본 비율</option></select></label><label class="field">빈 공간 처리<select id="crop-fill"><option value="cover">이미지 확대해 채우기</option><option value="white">흰색으로 채우기</option><option value="black">검정으로 채우기</option></select></label>${panelButtons()}`;
    else if(tool==="format")h+=`<label class="field">변환 형식<select id="convert-format"><option value="jpg">JPG (첫 프레임)</option><option value="mp4">MP4 동영상</option></select></label><p class="tool-note">JPG는 대표 프레임으로 저장됩니다. MP4는 내장 변환 엔진으로 실제 MP4 파일을 만듭니다.</p>${panelButtons()}`;
    else if(tool==="optimize")h+=`<p>프레임을 다시 인코딩해 팔레트와 불필요한 데이터를 최적화합니다. 원본보다 용량이 커질 수도 있습니다.</p>${panelButtons()}`;
    else if(tool==="effects")h+=`<label class="field">필터<select id="filter"><option value="none">원본</option><option value="grayscale(1)">흑백</option><option value="sepia(1)">세피아</option><option value="contrast(1.35) saturate(1.2)">선명하게</option><option value="blur(1px)">부드럽게</option></select></label><label class="check"><input type="checkbox" id="invert"> 색상 반전</label>${panelButtons()}`;
    else if(tool==="sticker")h+=`<label class="field">스티커 / 이모티콘<input id="sticker" type="text" value="✨" maxlength="8"></label><div class="sticker-picker" aria-label="스티커 목록">${["✨","❤️","😂","😍","🥳","👍","👏","🔥","⭐","💯","🎉","😎","😭","😊","🐱","🌸","☀️","💡"].map(x=>`<button type="button" draggable="true" class="sticker-choice">${x}</button>`).join("")}</div><div class="cut-filmstrip" id="sticker-filmstrip" aria-label="스티커 표시 구간 프레임"></div><p class="tool-note" id="sticker-frame-caption">시작 또는 종료 슬라이더를 움직여 장면을 확인하세요.</p>${range("표시 시작 (%)","sticker-start",0,99,overlayRanges.sticker.start,"%")}${range("표시 종료 (%)","sticker-end",1,100,overlayRanges.sticker.end,"%")}${range("크기","sticker-size",5,60,18,"%")}<p class="tool-note">왼쪽 GIF 미리보기에서 이모티콘을 직접 끌어 위치를 정하세요.</p>${panelButtons()}`;
    else if(tool==="text")h+=`<label class="field">텍스트<input id="overlay-text" type="text" placeholder="GIF에 넣을 문구"></label><label class="field">글자 색상<input id="text-color" type="color" value="#ffffff"></label><div class="cut-filmstrip" id="text-filmstrip" aria-label="텍스트 표시 구간 프레임"></div><p class="tool-note" id="text-frame-caption">시작 또는 종료 슬라이더를 움직여 장면을 확인하세요.</p>${range("표시 시작 (%)","text-start",0,99,overlayRanges.text.start,"%")}${range("표시 종료 (%)","text-end",1,100,overlayRanges.text.end,"%")}${range("글자 크기","text-size",8,80,28,"px")}<p class="tool-note">왼쪽 GIF 미리보기에서 텍스트를 직접 끌어 위치를 정하세요.</p>${panelButtons()}`;
    $("#editor-tool-panel").innerHTML=h;
    const bindRange=(key,fn)=>{const el=$("#ctl-"+key);if(el)el.oninput=()=>{const o=$("#out-"+key);if(o)o.textContent=el.value+((key==="text-size"||key==="sx"||key==="sy")?"px":"%");fn(Number(el.value))}};
    if(tool==="resize"){
      $("#ratio-lock").onclick=()=>{locked=!locked;$("#ratio-lock").textContent=locked?"🔒":"🔓"};
      bindRange("sx",v=>{settings.scaleX=v;if(locked){settings.scaleY=Math.max(1,Math.round(v*sourceInfo.height/sourceInfo.width));$("#ctl-sy").value=settings.scaleY;$("#out-sy").textContent=settings.scaleY+"px"}});bindRange("sy",v=>{settings.scaleY=v;if(locked){settings.scaleX=Math.max(1,Math.round(v*sourceInfo.width/sourceInfo.height));$("#ctl-sx").value=settings.scaleX;$("#out-sx").textContent=settings.scaleX+"px"}});
    }
    if(tool==="rotate"){$("#rot").value=settings.rotate;$("#rot").onchange=e=>settings.rotate=Number(e.target.value);$("#flipx").checked=settings.flipX;$("#flipx").onchange=e=>settings.flipX=e.target.checked;$("#flipy").checked=settings.flipY;$("#flipy").onchange=e=>settings.flipY=e.target.checked}
    if(tool==="speed"){$("#speed").value=settings.speed;$("#speed").onchange=e=>settings.speed=Number(e.target.value)}
    if(tool==="reverse"){}
    if(tool==="cut"){bindRange("start",v=>settings.start=v);bindRange("end",v=>settings.end=v)}
    if(tool==="effects"){$("#filter").value=settings.filter;$("#filter").onchange=e=>settings.filter=e.target.value;$("#invert").checked=settings.invert;$("#invert").onchange=e=>settings.invert=e.target.checked}
    if(tool==="sticker"){bindRange("sticker-size",()=>{});bindRange("sticker-start",v=>overlayRanges.sticker.start=v);bindRange("sticker-end",v=>overlayRanges.sticker.end=v);$("#editor-tool-panel").querySelectorAll(".sticker-choice").forEach(b=>{b.onclick=()=>{$("#sticker").value=b.textContent;previewPending=true;updateLivePreview()};b.ondragstart=e=>e.dataTransfer.setData("text/plain",b.textContent)});$("#sticker").ondragover=e=>e.preventDefault();$("#sticker").ondrop=e=>{e.preventDefault();$("#sticker").value=e.dataTransfer.getData("text/plain");previewPending=true;updateLivePreview()};bindOverlayDrag("sticker")}
    if(tool==="text"){bindRange("text-size",()=>{});bindRange("text-start",v=>overlayRanges.text.start=v);bindRange("text-end",v=>overlayRanges.text.end=v);bindOverlayDrag("text")}
    const back=$("[data-back]",$("#editor-tool-panel"));if(back)back.onclick=()=>{renderTool("resize");$("#editor-tool-menu").querySelectorAll("button").forEach(b=>b.classList.remove("is-active"))};
    const go=$("[data-go]",$("#editor-tool-panel"));if(go)go.onclick=()=>apply(tool);
    const reset=$("[data-reset-tool]",$("#editor-tool-panel"));if(reset)reset.onclick=()=>resetTool(tool);
    previewPending=true;scrubLocked=false;if(tool==="cut")renderFilmstrip();if(tool==="sticker"||tool==="text")renderOverlayFilmstrip(tool);if(tool==="reverse")playbackFrame=frames.length-1;updateLivePreview();startPreviewLoop();
  }
  function bindOverlayDrag(kind){const box=$("#editor-live-stage"),item=$("#editor-live-overlay");item.onpointerdown=e=>{e.preventDefault();item.setPointerCapture(e.pointerId)};item.onpointermove=e=>{if(!item.hasPointerCapture(e.pointerId))return;const r=box.getBoundingClientRect();overlayPos[kind].x=Math.max(0,Math.min(100,(e.clientX-r.left)/r.width*100));overlayPos[kind].y=Math.max(0,Math.min(100,(e.clientY-r.top)/r.height*100));previewPending=true;updateLivePreview()}}
  function updateCutScrub(which){if(!frames.length)return;scrubLocked=true;const pct=Number($("#ctl-"+which).value),raw=pct/100*frames.length;previewFrame=Math.min(frames.length-1,which==="end"?Math.max(0,Math.ceil(raw)-1):Math.floor(raw));const f=frames[previewFrame],caption=$("#cut-frame-caption");caption.innerHTML=`<img class="cut-scrub-preview" src="${f.canvas.toDataURL()}" alt="${previewFrame+1}번째 프레임"><span>${previewFrame+1} / ${frames.length} 프레임</span>`;updateLivePreview()}
  function renderOverlayFilmstrip(tool){const rail=$("#"+tool+"-filmstrip");if(!rail||!frames.length)return;const n=Math.min(24,frames.length),indices=Array.from({length:n},(_,i)=>Math.round(i*(frames.length-1)/Math.max(1,n-1)));rail.innerHTML=indices.map(i=>`<button class="cut-frame" type="button" data-frame="${i}" aria-label="${i+1}번째 프레임"><img src="${frames[i].canvas.toDataURL()}"><span>${i+1}</span></button>`).join("");rail.querySelectorAll(".cut-frame").forEach(b=>{const idx=Number(b.dataset.frame);b.onmouseenter=()=>updateOverlayScrub(tool,"frame",idx);b.onclick=()=>updateOverlayScrub(tool,"frame",idx)});updateOverlayTimeline(tool);updateOverlayScrub(tool,"start")}
  function updateOverlayTimeline(tool){const rail=$("#"+tool+"-filmstrip");if(!rail)return;const {start,end}=overlayRanges[tool];rail.querySelectorAll(".cut-frame").forEach(b=>{const pct=Number(b.dataset.frame)/frames.length*100;b.classList.toggle("is-selected",pct>=start&&pct<end)})}
  function updateOverlayScrub(tool,edge="start",chosen=null){scrubLocked=true;const pct=chosen===null?overlayRanges[tool][edge]:Number(chosen)/frames.length*100,raw=pct/100*frames.length;previewFrame=Math.min(frames.length-1,chosen===null&&edge==="end"?Math.max(0,Math.ceil(raw)-1):Math.floor(raw));const f=frames[previewFrame],caption=$("#"+tool+"-frame-caption");caption.innerHTML=`<img class="cut-scrub-preview" src="${f.canvas.toDataURL()}" alt="${previewFrame+1}번째 프레임"><span>${previewFrame+1} / ${frames.length} 프레임</span>`;updateLivePreview()}
  function updateLivePreview(){if(!frames.length)return;let tool=previewPending?currentTool:"none";const useScrub=tool==="cut"||scrubLocked&&(tool==="sticker"||tool==="text"),idx=Math.max(0,Math.min(useScrub?previewFrame:playbackFrame,frames.length-1)),f=frames[idx],canvas=$("#editor-live-preview"),ctx=canvas.getContext("2d");let w=f.canvas.width,h=f.canvas.height;
    if(tool==="resize"){w=Number($("#ctl-sx")?.value||settings.scaleX);h=Number($("#ctl-sy")?.value||settings.scaleY)}
    if(tool==="rotate"&&[90,270].includes(Number($("#rot")?.value||settings.rotate)))[w,h]=[h,w];
    if(tool==="crop"){const sel=$("#crop-ratio")?.value||"source",ratio=sel==="source"?w/h:Number(sel);if(w/h>ratio)w=Math.round(h*ratio);else h=Math.round(w/ratio)}
    if(tool==="downsize"&&$("#ds-size")?.checked){w=Math.max(2,Math.round(w*.75));h=Math.max(2,Math.round(h*.75))}
    canvas.width=Math.max(1,w);canvas.height=Math.max(1,h);ctx.clearRect(0,0,w,h);
    if(tool==="rotate"){ctx.translate(w/2,h/2);ctx.rotate(Number($("#rot")?.value||settings.rotate)*Math.PI/180);ctx.scale($("#flipx")?.checked||settings.flipX?-1:1,$("#flipy")?.checked||settings.flipY?-1:1);ctx.drawImage(f.canvas,-f.canvas.width/2,-f.canvas.height/2)}
    else if(tool==="crop"){const fill=$("#crop-fill")?.value||"cover";if(fill==="white"||fill==="black"){ctx.fillStyle=fill;ctx.fillRect(0,0,w,h)}const scale=fill==="cover"?Math.max(w/f.canvas.width,h/f.canvas.height):Math.min(w/f.canvas.width,h/f.canvas.height),dw=f.canvas.width*scale,dh=f.canvas.height*scale;ctx.drawImage(f.canvas,(w-dw)/2,(h-dh)/2,dw,dh)}
    else if(tool==="effects"){ctx.filter=$("#filter")?.value||settings.filter;ctx.drawImage(f.canvas,0,0,w,h);ctx.filter="none";if($("#invert")?.checked||settings.invert){const d=ctx.getImageData(0,0,w,h),p=d.data;for(let i=0;i<p.length;i+=4){p[i]=255-p[i];p[i+1]=255-p[i+1];p[i+2]=255-p[i+2]}ctx.putImageData(d,0,0)}}
    else ctx.drawImage(f.canvas,0,0,w,h);
    const stage=$("#editor-live-stage"),overlay=$("#editor-live-overlay"),scale=Math.min((stage.parentElement.clientWidth||w)/w,460/h);stage.style.width=`${w*scale}px`;stage.style.height=`${h*scale}px`;stage.style.aspectRatio=`${w} / ${h}`;
    const isOverlay=tool==="sticker"||tool==="text";overlay.hidden=!isOverlay;if(!isOverlay)overlay.style.display="none";if(isOverlay){overlay.textContent=tool==="sticker"?($("#sticker")?.value||"✨"):($("#overlay-text")?.value||"");overlay.style.left=overlayPos[tool].x+"%";overlay.style.top=overlayPos[tool].y+"%";overlay.style.color=tool==="text"?($("#text-color")?.value||"#fff"):"white";const pct=idx/frames.length*100,{start,end}=overlayRanges[tool];overlay.style.display=overlay.textContent&&pct>=start&&pct<end?"block":"none";overlay.style.fontSize=`${tool==="sticker"?Math.max(16,Math.round(w*Number($("#ctl-sticker-size")?.value||18)/100)):Number($("#ctl-text-size")?.value||28)}px`}
  }
  function startPreviewLoop(){clearTimeout(previewTimer);const tick=()=>{if(!frames.length||workspace.hidden||currentTool==="cut")return;updateLivePreview();const direction=previewPending&&currentTool==="reverse"?-1:1,frame=frames[playbackFrame];playbackFrame=(playbackFrame+direction+frames.length)%frames.length;const speed=previewPending&&currentTool==="speed"?Number($("#speed")?.value||settings.speed):1;previewTimer=setTimeout(tick,Math.max(20,frame.delay/Math.max(.25,speed)))};tick()}
  function renderFilmstrip(){
    const rail=$("#cut-filmstrip"),caption=$("#cut-frame-caption");if(!rail||!frames.length)return;
    const count=Math.min(24,frames.length),indices=Array.from({length:count},(_,i)=>Math.round(i*(frames.length-1)/Math.max(1,count-1)));
    rail.innerHTML=indices.map((idx,i)=>`<button class="cut-frame" type="button" draggable="true" data-frame="${idx}" aria-label="${idx+1}번째 프레임"><img src="${frames[idx].canvas.toDataURL()}"><span>${idx+1}</span></button>`).join("");
    const show=idx=>{previewFrame=idx;const f=frames[idx];caption.innerHTML=`<img class="cut-scrub-preview" src="${f.canvas.toDataURL()}" alt="${idx+1}번째 프레임"><span>${idx+1} / ${frames.length} 프레임</span>`;updateLivePreview()};
    rail.onpointermove=e=>{const b=e.target.closest(".cut-frame");if(b)show(Number(b.dataset.frame))};
    rail.querySelectorAll(".cut-frame").forEach(b=>{const idx=Number(b.dataset.frame);b.onmouseenter=()=>show(idx);b.onclick=()=>show(idx);b.ondragstart=e=>e.dataTransfer.setData("text/plain",String(idx));b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();const from=Number(e.dataTransfer.getData("text/plain"));const pct=Math.round(idx/Math.max(1,frames.length-1)*100);if(from<=idx){settings.start=Math.min(99,Math.round(from/frames.length*100));settings.end=Math.max(settings.start+1,pct)}else{settings.end=Math.max(1,pct);settings.start=Math.min(settings.end-1,Math.round(idx/frames.length*100))}$("#ctl-start").value=settings.start;$("#ctl-end").value=settings.end;$("#out-start").textContent=settings.start+"%";$("#out-end").textContent=settings.end+"%";updateCutScrub("start")}});
    show(Math.min(frames.length-1,Math.floor(settings.start/100*frames.length)));
  }
  async function encode(list,w,h,delayScale=1,colors=128){
    const enc=exports.GIFEncoder();for(let i=0;i<list.length;i++){const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(list[i].canvas,0,0,w,h);
      const data=ctx.getImageData(0,0,w,h).data,pal=exports.quantize(data,colors,{format:"rgb565"}),idx=exports.applyPalette(data,pal,"rgb565");
      enc.writeFrame(idx,w,h,{palette:pal,delay:Math.max(2,Math.round(list[i].delay*delayScale)),repeat:i===0?0:0});if(i%8===0)await new Promise(r=>setTimeout(r,0))}
    enc.finish();return new Blob([enc.bytes()],{type:"image/gif"});
  }
  async function apply(tool){
    if(busy)return;busy=true;const go=$("[data-go]",$("#editor-tool-panel"));if(go){go.disabled=true;go.textContent="처리 중…"}
    const beforeFrames=frames.map(f=>({canvas:f.canvas,delay:f.delay})),beforeEdited=edited;
    try{
      if(tool==="format"){const fmt=$("#convert-format").value;if(fmt==="jpg"){const c=frames[0].canvas;const b=await new Promise(r=>c.toBlob(r,"image/jpeg",.92));showResult(b,"jpg","Converted JPG",c.width,c.height);recordHistory(tool,beforeFrames,beforeEdited);return}else{await convertMp4();recordHistory(tool,beforeFrames,beforeEdited);return}}
      let list=frames.map(f=>({canvas:f.canvas,delay:f.delay}));let w=frames[0].canvas.width,h=frames[0].canvas.height,delayScale=1,colors=128;
      if(tool==="resize"){w=Math.max(2,Math.round(settings.scaleX));h=Math.max(2,Math.round(settings.scaleY))}
      if(tool==="rotate"&&(settings.rotate===90||settings.rotate===270)){[w,h]=[h,w]}
      if(tool==="reverse")list.reverse();
      if(tool==="speed")delayScale=1/settings.speed;
      if(tool==="cut"){const a=Math.floor(list.length*settings.start/100),b=Math.max(a+1,Math.ceil(list.length*settings.end/100));list=list.slice(a,b)}
      if(tool==="downsize"){if($("#ds-frames").checked)list=list.filter((f,i)=>i%2===0);if($("#ds-size").checked){w=Math.max(2,Math.round(w*.75));h=Math.max(2,Math.round(h*.75))}if($("#ds-colors").checked)colors=48}
      if(tool==="crop"){const ratio=$("#crop-ratio").value==="source"?w/h:Number($("#crop-ratio").value);if(w/h>ratio)w=Math.round(h*ratio);else h=Math.round(w/ratio)}
      const sticker=tool==="sticker"?$("#sticker").value:"",stSize=tool==="sticker"?Number($("#ctl-sticker-size").value)/100:0;
      const text=tool==="text"?$("#overlay-text").value:"",textSize=tool==="text"?Number($("#ctl-text-size").value):0;
      const startPct=tool==="sticker"||tool==="text"?overlayRanges[tool].start:0;
      const endPct=tool==="sticker"||tool==="text"?overlayRanges[tool].end:100;
      const posX=tool==="sticker"||tool==="text"?overlayPos[tool].x/100*w:w/2;
      const posY=tool==="sticker"||tool==="text"?overlayPos[tool].y/100*h:h-30;
      const processed=[];
      for(let i=0;i<list.length;i++){
        const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");
        const f=list[i],ratio=w/h;ctx.save();
        if(tool==="rotate"){ctx.translate(w/2,h/2);ctx.rotate(settings.rotate*Math.PI/180);ctx.scale(settings.flipX?-1:1,settings.flipY?-1:1);ctx.drawImage(f.canvas,-f.canvas.width/2,-f.canvas.height/2); }
        else if(tool==="crop"){const fill=$("#crop-fill").value;if(fill==="white"||fill==="black"){ctx.fillStyle=fill;ctx.fillRect(0,0,w,h)}const sc=fill==="cover"?Math.max(w/f.canvas.width,h/f.canvas.height):Math.min(w/f.canvas.width,h/f.canvas.height);const dw=f.canvas.width*sc,dh=f.canvas.height*sc;ctx.drawImage(f.canvas,(w-dw)/2,(h-dh)/2,dw,dh)}
        else if(tool!=="effects") ctx.drawImage(f.canvas,0,0,w,h);
        if(tool==="effects"){ctx.filter=settings.filter;ctx.drawImage(f.canvas,0,0,w,h);ctx.filter="none";if(settings.invert){const d=ctx.getImageData(0,0,w,h),p=d.data;for(let j=0;j<p.length;j+=4){p[j]=255-p[j];p[j+1]=255-p[j+1];p[j+2]=255-p[j+2]}ctx.putImageData(d,0,0)}}
        const pct=(i/list.length)*100;if((sticker||text)&&pct>=startPct&&pct<endPct){ctx.textAlign="center";ctx.textBaseline="middle";if(sticker){ctx.font=`${Math.max(16,Math.round(w*stSize))}px sans-serif`;ctx.fillText(sticker,posX,posY)}if(text){ctx.font=`bold ${textSize}px sans-serif`;ctx.lineWidth=3;ctx.strokeStyle="#123";ctx.strokeText(text,posX,posY);ctx.fillStyle=$("#text-color").value;ctx.fillText(text,posX,posY)}}ctx.restore();processed.push({canvas:c,delay:f.delay})}
      processed.forEach(f=>f.delay=Math.max(20,f.delay*delayScale));
      const blob=await encode(processed,w,h,1,colors);frames=processed;playbackFrame=0;if(tool==="cut"){settings.start=0;settings.end=100;previewFrame=0}previewFrame=Math.min(previewFrame,frames.length-1);previewPending=false;updateLivePreview();showResult(blob,"gif",tool==="resize"?"Resized GIF":toolNames[tool],w,h);recordHistory(tool,beforeFrames,beforeEdited);if(tool==="cut"){renderTool("cut");previewPending=false;updateLivePreview()}
    }catch(e){alert("편집에 실패했습니다: "+(e.message||e))}finally{busy=false;const b=$("[data-go]",$("#editor-tool-panel"));if(b){b.disabled=false;b.textContent="Go!"}}
  }
  async function convertMp4(){
    if(typeof window.convertEditorGifBlobToMp4!=="function")throw Error("MP4 변환 엔진을 사용할 수 없습니다. 폴더의 server.py로 실행한 뒤 다시 시도해 주세요.");
    const w=frames[0].canvas.width,h=frames[0].canvas.height,gif=await encode(frames,w,h,1),blob=await window.convertEditorGifBlobToMp4(gif);
    showResult(blob,"mp4","Converted MP4",w-w%2,h-h%2)
  }
  function showResult(blob,ext,title,w,h){
    edited={blob,ext,title,w,h};if(resultUrl)URL.revokeObjectURL(resultUrl);resultUrl=URL.createObjectURL(blob);const image=$("#editor-result"),video=$("#editor-result-video"),isVideo=ext==="mp4"||ext==="webm";image.hidden=isVideo;video.hidden=!isVideo;if(isVideo){video.src=resultUrl;video.load()}else image.src=resultUrl;$("#result-title").textContent=title;$("#result-info").innerHTML=[["형식",ext.toUpperCase()],["용량",bytes(blob.size)],["해상도",w+" × "+h],["프레임",ext==="gif"?frames.length+"장":"영상"]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");$("#result-panel").hidden=false;$("#editor-save").disabled=false;$("#result-download").onclick=()=>download(blob,`Resized_${sourceFile.name.replace(/\.gif$/i,"")}.${ext}`);
  }
  function clearResult(){if(resultUrl)URL.revokeObjectURL(resultUrl);resultUrl=null;edited=null;$("#result-panel").hidden=true;$("#editor-result").removeAttribute("src");const v=$("#editor-result-video");v.pause();v.removeAttribute("src");v.load();v.hidden=true;$("#editor-result").hidden=false;$("#editor-save").disabled=true}
  async function download(blob,name){if(typeof window.saveBlobToLocation==="function")return window.saveBlobToLocation(blob,name);const a=document.createElement("a"),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),10000);return true}
  $("#editor-save").onclick=()=>{if(!edited)return;let name=$("#editor-save-name").value.trim()||sourceFile.name.replace(/\.gif$/i,"")+"_ed";name=name.replace(/[\\/:*?"<>|]/g,"");name=name.replace(/\.(gif|jpg|mp4|webm)$/i,"")+"."+edited.ext;download(edited.blob,name)};
  document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-page]").forEach(x=>x.classList.toggle("is-active",x===b));$("#create-page").hidden=b.dataset.page!=="create";$("#edit-page").hidden=b.dataset.page!=="edit";window.scrollTo({top:0,behavior:"smooth"})});
})();
