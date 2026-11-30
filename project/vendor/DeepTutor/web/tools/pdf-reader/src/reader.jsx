import React, {useState,useRef,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {PdfLoader,PdfHighlighter,Highlight,AreaHighlight} from 'react-pdf-highlighter';
import './reader.css';
import {activeSection} from './active-section';
import renderMathInElement from 'katex/contrib/auto-render';
import 'katex/dist/katex.min.css';
class ReaderHighlighter extends PdfHighlighter {
 componentWillUnmount(){
  super.componentWillUnmount();
  this.debouncedScaleValue?.clear?.();
  this.debouncedAfterSelection?.clear?.();
  // 先卸载独立高亮根，再释放页面；否则待提交的高亮会读取已销毁的viewport。
  const roots=Object.values(this.highlightRoots||{}),viewer=this.viewer;
  this.highlightRoots={};
  queueMicrotask(()=>{for(const layer of roots)layer.reactRoot.unmount();viewer?.setDocument(null);});
 }
}
const mounted=new Map();
const clamp=x=>Math.max(0,Math.min(1,x));
function normalized(position,kind){
 const rectangles=kind==='area'?[position.boundingRect]:(position.rects.length?position.rects:[position.boundingRect]);
 return rectangles.map(r=>({page:r.pageNumber||position.pageNumber,x1:clamp(r.x1/r.width),y1:clamp(r.y1/r.height),x2:clamp(r.x2/r.width),y2:clamp(r.y2/r.height)}));
}
function asHighlight(ref){
 const rects=ref.rects.map(r=>({x1:r.x1,y1:r.y1,x2:r.x2,y2:r.y2,width:1,height:1,pageNumber:r.page}));
 const first=rects.filter(r=>r.pageNumber===rects[0].pageNumber);
 return {id:'selection',content:{text:ref.text||''},comment:{text:'',emoji:''},position:{pageNumber:rects[0].pageNumber,
 boundingRect:{...first[0],x1:Math.min(...first.map(r=>r.x1)),y1:Math.min(...first.map(r=>r.y1)),x2:Math.max(...first.map(r=>r.x2)),y2:Math.max(...first.map(r=>r.y2))},rects}};
}
function copyText(text){
 const done=()=>window.dispatchEvent(new Event('pdf-copied'));
 if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(text).then(done,done);
 const area=document.createElement('textarea');area.value=text;area.style.cssText='position:fixed;opacity:0;pointer-events:none';
 document.body.append(area);area.select();try{document.execCommand('copy');}catch(_){}area.remove();done();
}
function Reader({metadata,reference,onAsk}){
 const [mode,setMode]=useState('text'),[scale,setScale]=useState(metadata.resume?.scale||'page-width'),[page,setPage]=useState(metadata.section.page),[tip,setTip]=useState(null),[error,setError]=useState('');
 const [viewerScale,setViewerScale]=useState('page-width');
 const zoom=useRef(scale);
 const modeRef=useRef(mode);modeRef.current=mode;
 const metadataRef=useRef(metadata);metadataRef.current=metadata;
 const highlighter=useRef(null),scrollTo=useRef(null),drag=useRef(null),surface=useRef(null);
 const [touchBox,setTouchBox]=useState(null);
 const [ready,setReady]=useState(false);
 const sourcePage=n=>metadata.page_map?.[n-1] || n;
 const displayPage=n=>metadata.page_map ? metadata.page_map.indexOf(n)+1 : n;
 const mappedReference=reference ? {...reference,rects:reference.rects.map(rect=>({...rect,page:displayPage(rect.page)})).filter(rect=>rect.page>0)} : null;
 const highlights=mappedReference?.rects.length&&reference.document_id===metadata.document_id&&reference.version===metadata.version?[asHighlight(mappedReference)]:[];

 function fitBody(value, preservePosition){
  const viewer=highlighter.current?.viewer;
  const container=viewer?.container;
  const first=viewer?.getPageView(0);
  if(!container?.clientWidth||!first?.viewport)return;
  const containerBox=container.getBoundingClientRect();
  const x=containerBox.left+container.clientWidth/2;
  const y=containerBox.top+container.clientHeight/2;
  const numberedPage=document.elementFromPoint(x,y)?.closest('.page');
  const current=container.contains(numberedPage)?numberedPage:viewer.getPageView(viewer.currentPageNumber-1)?.div;
  const before=current?.getBoundingClientRect();
  const [left,right]=metadataRef.current.horizontal_margins ?? [0,0];
  const baseWidth=first.viewport.width/first.scale;
  const availableWidth=container.clientWidth-12;
  // Retain the former full-screen 70% reading width when the history panel opens.
  const preferredWidth=window.innerWidth>=768 ? (window.innerWidth-12)*.7 : availableWidth;
  const width=value==='page-width' ? Math.min(availableWidth,preferredWidth) : availableWidth*Number(value);
  const nextScale=width/(baseWidth*(1-left-right));
  const freeWidth=Math.max(0,availableWidth-width);
  // Keep the old page alignment where the sidebar fits inside the left margin.
  const inset=value==='page-width' && window.innerWidth>=768
   ? Math.min(freeWidth,Math.max(0,(window.innerWidth-12-width)/2-containerBox.left))
   : freeWidth/2;
  viewer.viewer.style.setProperty('--body-width',`${Math.floor(width)}px`);
  viewer.viewer.style.setProperty('--body-left',`${6+inset-baseWidth*nextScale*left}px`);
  viewer.viewer.style.setProperty('--trim-left',`${left*100}%`);
  viewer.viewer.style.setProperty('--trim-right',`${right*100}%`);
  viewer.viewer.toggleAttribute('data-trim-gutters',width<availableWidth);
  viewer.currentScaleValue=String(nextScale);
  setViewerScale(String(nextScale));
  if(preservePosition&&current&&before?.width&&before.height){
   const after=current.getBoundingClientRect();
   container.scrollLeft+=after.left+(x-before.left)*after.width/before.width-x;
   container.scrollTop+=after.top+(y-before.top)*after.height/before.height-y;
  }
 }

 useEffect(()=>{
  const container=highlighter.current?.viewer?.container;
  if(!metadata.focused||!ready||!container)return;
  let width=0;
  const sync=()=>{
   if(width===container.clientWidth)return;
   const preservePosition=width!==0;
   width=container.clientWidth;
   fitBody(zoom.current,preservePosition);
  };
  sync();
  const observer=new ResizeObserver(sync);
  observer.observe(container);
  return()=>observer.disconnect();
 },[ready,metadata.focused]);
 function jump(target,y=0){
   if(!scrollTo.current||!surface.current?.offsetParent)return;
   scrollTo.current({id:'jump',position:{pageNumber:target,boundingRect:{x1:0,y1:y,x2:.01,y2:y+.002,width:1,height:1},rects:[]},content:{},comment:{text:'',emoji:''}});
 }
 // PDF pagesinit 之后再消费最新导航目标；渲染完成前的请求不会被丢弃。
 useEffect(()=>{
  if(!ready)return;
  const frame=requestAnimationFrame(()=>{
   if(!scrollTo.current||!surface.current?.offsetParent)return;
   if(highlights.length){
    scrollTo.current(highlights[0]);
    // 页尾的小区域不顶到视口顶部，防止下一页占据多数视口后被PDF.js当作当前页。
    const viewer=highlighter.current?.viewer,element=viewer?.getPageView(highlights[0].position.pageNumber-1)?.div;
    if(element)viewer.container.scrollTop=Math.min(viewer.container.scrollTop,Math.max(element.offsetTop,element.offsetTop+element.clientHeight-viewer.container.clientHeight));
   }
   else if(metadata.resume){const target=displayPage(metadata.resume.page);if(target>0){changeScale(metadata.resume.scale||'page-width');jump(target,metadata.resume.y||0);}else jump(metadata.section.page,metadata.section.y);}
   else jump(metadata.section.page,metadata.section.y);
  });
  return()=>cancelAnimationFrame(frame);
 },[ready,metadata.section.id,metadata.section.page,metadata.section.y,metadata.jumpToken,reference]);
 useEffect(()=>{
  if(!ready)return;
  const viewer=highlighter.current?.viewer;
  if(!viewer)return;
  let timer;
  // 页码换算回教材原页，供左侧目录跟随和阅读进度共用。
  const publish=()=>{const m=metadataRef.current;const n=viewer.currentPageNumber;const pageView=viewer.getPageView(n-1);const element=pageView?.div;const y=element?Math.max(0,Math.min(.98,(viewer.container.scrollTop-element.offsetTop)/element.clientHeight)):0;const page=m.page_map?.[n-1]||n;
   window.dispatchEvent(new CustomEvent('pdf-position',{detail:{chapter:m.chapter_id,section:activeSection(m.sections,m.section,page,y),document_id:m.document_id,version:m.version,page,y,scale:viewer.currentScaleValue}}));};
  const queue=()=>{clearTimeout(timer);timer=setTimeout(publish,250);};
  const changed=e=>{setPage(e.pageNumber);queue();};
  viewer.container.addEventListener('scroll',queue,{passive:true});viewer.eventBus.on('scalechanging',queue);queue();
  viewer.eventBus.on('pagechanging',changed);
  setPage(viewer.currentPageNumber);
  return()=>{clearTimeout(timer);viewer.eventBus.off('pagechanging',changed);viewer.eventBus.off('scalechanging',queue);viewer.container.removeEventListener('scroll',queue);};
 },[ready]);
 useEffect(()=>{const close=e=>{if(e.key==='Escape'){setTip(null);setTouchBox(null);highlighter.current?.hideTipAndSelection();}}; document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close);},[]);
 function makeSelection(position,content,hide){
  const text=(content.text||'').trim();
  const kind=content.image?'area':'text';
  const selection={document_id:metadata.document_id,version:metadata.version,kind,rects:normalized(position,kind).map(rect=>({...rect,page:sourcePage(rect.page)})),text:(content.text||'').slice(0,4000)};
  return <div className="pdf-selection-menu" onPointerDown={e=>e.stopPropagation()}>
   {text&&<button type="button" onClick={()=>{copyText(text);hide();setTip(null);window.getSelection()?.removeAllRanges();}}>复制</button>}
   {onAsk&&<button type="button" onClick={()=>{onAsk(selection);hide();window.getSelection()?.removeAllRanges();setTip(null);}}>向 AI 提问</button>}
   <button type="button" onClick={()=>{hide();setTip(null);window.getSelection()?.removeAllRanges();}}>取消</button>
  </div>;
 }
 function changeScale(value){
  zoom.current=value;
  setScale(value);
  if(metadata.focused)fitBody(value,true);
  else if(highlighter.current?.viewer)highlighter.current.viewer.currentScaleValue=value;
 }
 function pointerDown(e){
  if(!onAsk||mode!=='area'||e.pointerType!=='touch')return;
  const element=e.target.closest('.page');if(!element)return;
  e.preventDefault();e.stopPropagation();const box=element.getBoundingClientRect();
  drag.current={box,page:Number(element.dataset.pageNumber),x:e.clientX,y:e.clientY};
  e.currentTarget.setPointerCapture(e.pointerId);setTip(null);
 }
 function pointerMove(e){if(!drag.current)return;e.preventDefault();const d=drag.current;const b=surface.current.getBoundingClientRect();setTouchBox({left:Math.min(d.x,e.clientX)-b.left,top:Math.min(d.y,e.clientY)-b.top,width:Math.abs(d.x-e.clientX),height:Math.abs(d.y-e.clientY)});}
 function pointerUp(e){
  if(!drag.current)return;e.preventDefault();const d=drag.current;drag.current=null;setTouchBox(null);
  const r={page:d.page,x1:clamp((Math.min(d.x,e.clientX)-d.box.left)/d.box.width),y1:clamp((Math.min(d.y,e.clientY)-d.box.top)/d.box.height),x2:clamp((Math.max(d.x,e.clientX)-d.box.left)/d.box.width),y2:clamp((Math.max(d.y,e.clientY)-d.box.top)/d.box.height)};
  if((r.x2-r.x1)*d.box.width<5||(r.y2-r.y1)*d.box.height<5)return;
  setTip({document_id:metadata.document_id,version:metadata.version,kind:'area',rects:[{...r,page:sourcePage(r.page)}],text:''});
 }
 return <div className="pdf-reader" data-document={metadata.document_id} data-focus-body={metadata.focused||undefined}>
  <div className="pdf-toolbar">
   <button type="button" onClick={()=>jump(Math.max(1,page-1))} aria-label="上一页">‹</button>
   <label>页 <input aria-label="PDF 页码" type="number" min="1" max={metadata.page_count} value={page} onChange={e=>{const n=Number(e.target.value);if(n>=1&&n<=metadata.page_count)jump(n);}}/> / {metadata.page_count}</label>
   {metadata.page_map&&<span className="pdf-source-page">原教材第 {sourcePage(page)} 页</span>}
   <button type="button" onClick={()=>jump(Math.min(metadata.page_count,page+1))} aria-label="下一页">›</button>
   <select aria-label="PDF 缩放" value={scale} onChange={e=>changeScale(e.target.value)}>
    <option value="page-width">{metadata.focused?'适合正文':'适合宽度'}</option>
    {metadata.focused&&<option value="0.7">70%</option>}
    {metadata.focused&&<option value="0.8">80%</option>}
    <option value="1">100%</option>
    <option value="1.25">125%</option>
    <option value="1.5">150%</option>
    <option value="2">200%</option>
   </select>
   {onAsk&&<button type="button" aria-pressed={mode==='area'} className={mode==='area'?'active':''} onClick={()=>{setMode(mode==='area'?'text':'area');highlighter.current?.hideTipAndSelection();setTip(null);}}>{mode==='area'?'退出框选':'框选图 / 公式'}</button>}
  </div>
  <div className="pdf-hint" role="status">{error|| (!onAsk?'根据题目独立作答，可使用页码或练习分组切换。':mode==='area'?'拖动框选一页内的图、公式或表格，然后向 AI 提问。':'划选文字向 AI 提问；图和公式可使用框选。')}</div>
  <div className={'pdf-surface '+(mode==='area'?'area-mode':'')} ref={surface} onPointerDownCapture={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={()=>{drag.current=null;setTouchBox(null);}}>
   <PdfLoader key={metadata.document_id} url={metadata.url} workerSrc="/static/pdf-reader/pdf.worker.min.mjs" cMapUrl="/static/pdf-reader/cmaps/" cMapPacked standardFontDataUrl="/static/pdf-reader/standard_fonts/" isEvalSupported={false}
    beforeLoad={<div className="pdf-loading">正在加载原版教材…</div>} onError={()=>setError('PDF 加载失败，请刷新重试')} errorMessage={<div className="pdf-loading">PDF 加载失败，请刷新重试。</div>}>
    {document=><ReaderHighlighter ref={highlighter} pdfDocument={document} pdfScaleValue={metadata.focused?viewerScale:scale} highlights={highlights}
     enableAreaSelection={e=>Boolean(onAsk)&&modeRef.current==='area'&&e.button===0} onSelectionFinished={makeSelection} onScrollChange={()=>{}}
     scrollRef={fn=>{scrollTo.current=fn;setReady(true);}}
     highlightTransform={(highlight,index,setTip,hideTip,viewportToScaled,screenshot,isScrolledTo)=>reference?.kind==='area'?<AreaHighlight key={index} highlight={highlight} onChange={()=>{}}/>:<Highlight key={index} position={highlight.position} comment={highlight.comment} isScrolledTo={isScrolledTo}/>}/>}
   </PdfLoader>
   {touchBox&&<div className="pdf-touch-selection" style={touchBox}/>}
   {tip&&<div className="pdf-touch-menu"><button type="button" onClick={()=>{onAsk(tip);setTip(null);}}>向 AI 提问</button><button type="button" onClick={()=>setTip(null)}>取消</button></div>}
  </div>
 </div>;
}
window.TextbookPDF={
renderMath(element){if(element.closest('.tutor-markdown'))return;renderMathInElement(element,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false},{left:'\\(',right:'\\)',display:false},{left:'\\[',right:'\\]',display:true}],ignoredClasses:['tutor-markdown'],throwOnError:false,trust:false,strict:'ignore'});},
mount(element,metadata,reference,onAsk){let instance=mounted.get(element);if(!instance){instance=createRoot(element);mounted.set(element,instance);}instance.render(<Reader key={metadata.document_id+':'+metadata.version+':'+metadata.url} metadata={metadata} reference={reference} onAsk={onAsk}/>);},
unmount(element){const instance=mounted.get(element);if(instance){instance.unmount();mounted.delete(element);}}
};
window.dispatchEvent(new Event('pdf-reader-ready'));
