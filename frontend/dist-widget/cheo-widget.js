(function(){var e=`http://www.w3.org/2000/svg`;function t(e,t){let r=document.createElement(`button`);r.className=`cheo-widget-bubble cheo-widget-bubble--${e} cheo-widget-bubble--pulse`,r.setAttribute(`aria-label`,`Abrir chat de soporte`),r.setAttribute(`type`,`button`);let i=n(`M12 3C6.477 3 2 6.806 2 11.5c0 2.098.884 4.014 2.354 5.5L3 22l5.331-1.55A11.3 11.3 0 0 0 12 20c5.523 0 10-3.806 10-8.5S17.523 3 12 3Z`);return i.classList.add(`cheo-widget-bubble-icon`),r.appendChild(i),r.addEventListener(`click`,()=>{r.classList.remove(`cheo-widget-bubble--pulse`),t()}),r}function n(t){let n=document.createElementNS(e,`svg`);n.setAttribute(`viewBox`,`0 0 24 24`),n.setAttribute(`fill`,`none`),n.setAttribute(`stroke`,`currentColor`),n.setAttribute(`stroke-width`,`2`),n.setAttribute(`stroke-linecap`,`round`),n.setAttribute(`stroke-linejoin`,`round`);let r=document.createElementNS(e,`path`);return r.setAttribute(`d`,t),n.appendChild(r),n}var r={page:null,pageData:null,userId:null,app:null};function i(){return{...r}}function a(e){e.page!==void 0&&(r.page=e.page),e.pageData!==void 0&&(r.pageData=e.pageData),e.userId!==void 0&&(r.userId=e.userId),e.app!==void 0&&(r.app=e.app)}function o(){r.page=null,r.pageData=null,r.userId=null,r.app=null}function s(e,t,n,r,i){let a=new AbortController;return c(e,t,n,r,i,a),a}async function c(e,t,n,r,i,a){try{let o=l(t,n,r),s=await fetch(`${e}/v1/chat/stream`,{method:`POST`,headers:{"Content-Type":`application/json`},body:JSON.stringify(o),signal:a.signal});if(!s.ok){let e=await s.text().catch(()=>`HTTP ${s.status}`);i.onError?.(e);return}if(!s.body){i.onError?.(`La respuesta del servidor estaba vacía.`);return}await u(s.body,i)}catch(e){if(e instanceof DOMException&&e.name===`AbortError`)return;i.onError?.(e instanceof Error?e.message:`Error desconocido en la conexión.`)}}function l(e,t,n){let r={message:e};t&&(r.session_id=t);let i={};return n.page&&(i.page=n.page),n.pageData&&(i.page_data=n.pageData),n.userId&&(i.user_id=n.userId),n.app&&(i.app=n.app),Object.keys(i).length>0&&(r.context=i),r}async function u(e,t){let n=e.getReader(),r=new TextDecoder,i=``;try{for(;;){let{done:e,value:a}=await n.read();if(e)break;i+=r.decode(a,{stream:!0});let o=i.split(/\r?\n\r?\n/);i=o.pop()??``;for(let e of o)e.trim().length===0||e.startsWith(`:`)||d(e,t)}i.trim().length>0&&!i.startsWith(`:`)&&d(i,t)}finally{n.releaseLock()}}function d(e,t){let n=e.split(`
`),r=``,i=[];for(let e of n)e.startsWith(`event:`)?r=e.slice(6).trim():e.startsWith(`data:`)&&i.push(e.slice(5).trim());if(!r||i.length===0)return;let a=i.join(`
`);switch(r){case`session`:{let e=JSON.parse(a);t.onSession?.(e.session_id);break}case`delta`:{let e=JSON.parse(a);t.onDelta?.(typeof e==`string`?e:String(e));break}case`tool`:{let e=JSON.parse(a);t.onTool?.(e);break}case`done`:{let e=JSON.parse(a);t.onDone?.(typeof e==`string`?e:String(e));break}case`error`:{let e=JSON.parse(a);t.onError?.(typeof e==`string`?e:`Error en el stream del servidor.`);break}default:break}}function f(e,t){let n=e.body,r=null,a=!1,o=null,c={bubble:null,text:``,typingEl:null};b(`¡Hola! Soy **Cheo**, tu asistente de soporte. ¿En qué puedo ayudarte?`),e.sendBtn.addEventListener(`click`,l),e.input.addEventListener(`keydown`,e=>{e.key===`Enter`&&!e.shiftKey&&(e.preventDefault(),l())}),e.input.addEventListener(`input`,()=>{p(e.input),E()}),e.onOpen(()=>{requestAnimationFrame(()=>{e.input.focus(),w(!0)})});function l(){let t=e.input.value.trim();!t||a||(e.input.value=``,p(e.input),E(),_(t),u(t))}function u(n){a=!0,E(),e.input.disabled=!0,c.bubble=null,c.text=``,f(),o=s(t,n,r,i(),{onSession(e){r=e},onDelta(e){c.bubble||=(g(),v()),c.text+=e,y(c.bubble,c.text),C()},onTool(e){S(e),C()},onDone(e){c.text!==e&&(c.text=e,c.bubble||=(g(),v()),y(c.bubble,c.text)),d()},onError(e){g(),x(e),d()}})}function d(){a=!1,c.bubble=null,c.text=``,o=null,e.input.disabled=!1,E(),e.input.focus(),C()}function f(){if(c.typingEl)return;let e=document.createElement(`div`);e.className=`cheo-widget-typing`,e.setAttribute(`aria-label`,`Cheo está escribiendo`);for(let t=0;t<3;t++){let t=document.createElement(`span`);t.className=`cheo-widget-typing-dot`,e.appendChild(t)}n.appendChild(e),c.typingEl=e,w(!0)}function g(){c.typingEl&&=(c.typingEl.remove(),null)}function _(e){let t=document.createElement(`div`);t.className=`cheo-widget-msg cheo-widget-msg--user`;let r=document.createElement(`div`);r.className=`cheo-widget-msg-bubble`,r.textContent=e,t.appendChild(r),n.appendChild(t),C()}function v(){let e=document.createElement(`div`);e.className=`cheo-widget-msg cheo-widget-msg--assistant`;let t=document.createElement(`div`);return t.className=`cheo-widget-msg-bubble`,e.appendChild(t),n.appendChild(e),t}function y(e,t){e.innerHTML=h(t)}function b(e){y(v(),e)}function x(e){let t=document.createElement(`div`);t.className=`cheo-widget-msg cheo-widget-msg--assistant cheo-widget-msg--error`;let r=document.createElement(`div`);r.className=`cheo-widget-msg-bubble`,r.textContent=`⚠️ ${e}`,t.appendChild(r),n.appendChild(t)}function S(e){let t=document.createElement(`div`);t.className=`cheo-widget-tool-card`;let r=document.createElement(`div`);r.className=`cheo-widget-tool-header`;let i=document.createElement(`span`);i.className=`cheo-widget-tool-badge`,i.textContent=`⚙`;let a=document.createElement(`span`);a.className=`cheo-widget-tool-name`,a.textContent=e.tool,r.appendChild(i),r.appendChild(a);let o=document.createElement(`div`);o.className=`cheo-widget-tool-preview`,o.textContent=m(e.output),t.appendChild(r),t.appendChild(o),n.appendChild(t)}function C(){n.scrollHeight-n.scrollTop-n.clientHeight<=100&&w(!1)}function w(e){(e||T())&&(n.scrollTop=n.scrollHeight)}function T(){return n.scrollHeight-n.scrollTop-n.clientHeight<=100}function E(){let t=e.input.value.trim().length>0;e.sendBtn.disabled=!t||a}e.element.addEventListener(`cheo:destroy`,()=>{o?.abort()})}function p(e){e.style.height=`auto`,e.style.height=`${Math.min(e.scrollHeight,120)}px`}function m(e){if(e===null)return`(sin resultado)`;if(typeof e==`string`)return e;try{let t=JSON.stringify(e,null,2);return t.length>200?`${t.slice(0,200)}…`:t}catch{return String(e)}}function h(e){return g(e).replace(/`([^`]+)`/g,`<code>$1</code>`).replace(/\*\*([^*]+)\*\*/g,`<strong>$1</strong>`).replace(/\n/g,`<br>`)}function g(e){return e.replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`).replace(/'/g,`&#39;`)}var _=`http://www.w3.org/2000/svg`;function v(e,t){let n=!1,r=[],i=[],a=document.createElement(`div`);a.className=`cheo-widget-backdrop`,a.setAttribute(`aria-hidden`,`true`);let o=document.createElement(`section`);o.className=`cheo-widget-panel cheo-widget-panel--${t}`,o.setAttribute(`role`,`dialog`),o.setAttribute(`aria-label`,`Chat de soporte Cheo`),o.setAttribute(`aria-modal`,`false`);let s=document.createElement(`header`);s.className=`cheo-widget-header`;let c=document.createElement(`div`);c.className=`cheo-widget-header-text`;let l=document.createElement(`span`);l.className=`cheo-widget-header-title`,l.textContent=`Soporte`;let u=document.createElement(`span`);u.className=`cheo-widget-header-subtitle`,u.textContent=`Cheo`,c.appendChild(l),c.appendChild(u);let d=document.createElement(`button`);d.className=`cheo-widget-close-btn`,d.setAttribute(`type`,`button`),d.setAttribute(`aria-label`,`Cerrar chat`);let f=y(`M18 6 6 18M6 6l12 12`);f.classList.add(`cheo-widget-close-icon`),d.appendChild(f),s.appendChild(c),s.appendChild(d);let p=document.createElement(`div`);p.className=`cheo-widget-body`,p.setAttribute(`role`,`log`),p.setAttribute(`aria-live`,`polite`);let m=document.createElement(`footer`);m.className=`cheo-widget-footer`;let h=document.createElement(`textarea`);h.className=`cheo-widget-input`,h.setAttribute(`rows`,`1`),h.setAttribute(`placeholder`,`Escribe tu mensaje...`),h.setAttribute(`aria-label`,`Mensaje`);let g=document.createElement(`button`);g.className=`cheo-widget-send-btn`,g.setAttribute(`type`,`button`),g.setAttribute(`aria-label`,`Enviar mensaje`),g.disabled=!0;let _=y(`M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z`);_.classList.add(`cheo-widget-send-icon`),g.appendChild(_),m.appendChild(h),m.appendChild(g),o.appendChild(s),o.appendChild(p),o.appendChild(m),e.appendChild(a),e.appendChild(o);function v(){if(!n){n=!0,e.classList.add(`cheo-widget-root--open`);for(let e of r)e()}}function b(){if(n){n=!1,e.classList.remove(`cheo-widget-root--open`);for(let e of i)e()}}return d.addEventListener(`click`,b),a.addEventListener(`click`,b),document.addEventListener(`keydown`,e=>{e.key===`Escape`&&n&&b()}),{element:o,backdrop:a,body:p,input:h,sendBtn:g,open:v,close:b,toggle(){n?b():v()},isOpen(){return n},onOpen(e){r.push(e)},onClose(e){i.push(e)}}}function y(e){let t=document.createElementNS(_,`svg`);t.setAttribute(`viewBox`,`0 0 24 24`),t.setAttribute(`fill`,`none`),t.setAttribute(`stroke`,`currentColor`),t.setAttribute(`stroke-width`,`2`),t.setAttribute(`stroke-linecap`,`round`),t.setAttribute(`stroke-linejoin`,`round`);let n=document.createElementNS(_,`path`);return n.setAttribute(`d`,e),t.appendChild(n),t}function b(){return`
/* ════════════════════════════════════════════════════════════════════
   Cheo widget styles
   ════════════════════════════════════════════════════════════════════ */

/* ── CSS custom properties ────────────────────────────────────────────── */

.cheo-widget-root {
  --cheo-primary: #2563eb;
  --cheo-primary-hover: #1d4ed8;
  --cheo-primary-soft: #dbeafe;
  --cheo-bg-body: #f1f5f9;
  --cheo-card: #ffffff;
  --cheo-text: #1e293b;
  --cheo-text-muted: #64748b;
  --cheo-text-inverse: #ffffff;
  --cheo-border: #e2e8f0;
  --cheo-error: #dc2626;
  --cheo-error-bg: #fef2f2;
  --cheo-error-border: #fecaca;
  --cheo-shadow: 0 8px 32px rgba(0, 0, 0, 0.18);
  --cheo-shadow-lg: 0 16px 48px rgba(0, 0, 0, 0.25);
  --cheo-radius: 16px;
  --cheo-radius-sm: 12px;
  --cheo-header-h: 60px;
  --cheo-footer-h: 64px;
  --cheo-transition: 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  --cheo-z: 2147483000;

  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  z-index: var(--cheo-z);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
    "Helvetica Neue", Arial, sans-serif;
  font-size: 15px;
  line-height: 1.5;
  color: var(--cheo-text);
  box-sizing: border-box;
}

.cheo-widget-root *,
.cheo-widget-root *::before,
.cheo-widget-root *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

/* ── Bubble ───────────────────────────────────────────────────────────── */

.cheo-widget-bubble {
  position: fixed;
  width: 64px;
  height: 64px;
  border: none;
  border-radius: 50%;
  background-color: var(--cheo-primary);
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(37, 99, 235, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--cheo-z);
  transition: transform 0.2s ease, box-shadow 0.2s ease, opacity var(--cheo-transition);
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-bubble:hover {
  transform: scale(1.08);
  box-shadow: 0 6px 24px rgba(37, 99, 235, 0.5);
}

.cheo-widget-bubble:active {
  transform: scale(0.95);
}

.cheo-widget-bubble:focus-visible {
  outline: 3px solid var(--cheo-primary-soft);
  outline-offset: 2px;
}

.cheo-widget-bubble--right {
  right: 24px;
  bottom: 24px;
}

.cheo-widget-bubble--left {
  left: 24px;
  bottom: 24px;
}

.cheo-widget-bubble-icon {
  width: 28px;
  height: 28px;
  color: var(--cheo-text-inverse);
  flex-shrink: 0;
}

/* Pulse on first load */
@keyframes cheo-widget-pulse {
  0% {
    transform: scale(0);
    opacity: 0;
  }
  60% {
    transform: scale(1.15);
    opacity: 1;
  }
  100% {
    transform: scale(1);
  }
}

@keyframes cheo-widget-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.5);
  }
  70% {
    box-shadow: 0 0 0 16px rgba(37, 99, 235, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0);
  }
}

.cheo-widget-bubble--pulse {
  animation: cheo-widget-pulse 0.5s ease-out, cheo-widget-ring 1.5s ease-out 0.5s;
}

/* Hide bubble when panel is open */
.cheo-widget-root--open .cheo-widget-bubble {
  opacity: 0;
  pointer-events: none;
  transform: scale(0);
}

/* ── Backdrop (mobile) ────────────────────────────────────────────────── */

.cheo-widget-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background-color: rgba(0, 0, 0, 0.5);
  z-index: calc(var(--cheo-z) + 1);
  opacity: 0;
  visibility: hidden;
  transition: opacity var(--cheo-transition), visibility var(--cheo-transition);
}

.cheo-widget-root--open .cheo-widget-backdrop {
  opacity: 1;
  visibility: visible;
}

/* ── Panel ────────────────────────────────────────────────────────────── */

.cheo-widget-panel {
  position: fixed;
  display: flex;
  flex-direction: column;
  background-color: var(--cheo-bg-body);
  box-shadow: var(--cheo-shadow-lg);
  overflow: hidden;
  z-index: calc(var(--cheo-z) + 2);
  opacity: 0;
  visibility: hidden;
  transform: translateY(40px);
  transition: opacity var(--cheo-transition), transform var(--cheo-transition),
    visibility var(--cheo-transition);
}

.cheo-widget-root--open .cheo-widget-panel {
  opacity: 1;
  visibility: visible;
  transform: translateY(0);
}

/* Desktop panel positioning + sizing */
.cheo-widget-panel--right {
  right: 24px;
  bottom: 24px;
  width: 480px;
  height: 85vh;
  min-height: 600px;
  max-height: 800px;
  border-radius: var(--cheo-radius);
}

.cheo-widget-panel--left {
  left: 24px;
  bottom: 24px;
  width: 480px;
  height: 85vh;
  min-height: 600px;
  max-height: 800px;
  border-radius: var(--cheo-radius);
}

/* Mobile: near full-screen */
@media (max-width: 767px) {
  .cheo-widget-panel,
  .cheo-widget-panel--right,
  .cheo-widget-panel--left {
    left: 0;
    right: 0;
    bottom: 0;
    top: 0;
    width: 100vw;
    height: 100dvh;
    min-height: 0;
    max-height: none;
    border-radius: 0;
  }

  .cheo-widget-bubble,
  .cheo-widget-bubble--right,
  .cheo-widget-bubble--left {
    width: 56px;
    height: 56px;
    right: 16px;
    bottom: 16px;
  }

  .cheo-widget-bubble--left {
    left: 16px;
    right: auto;
  }

  .cheo-widget-bubble-icon {
    width: 24px;
    height: 24px;
  }
}

/* ── Header ───────────────────────────────────────────────────────────── */

.cheo-widget-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--cheo-header-h);
  min-height: var(--cheo-header-h);
  padding: 0 16px;
  background-color: var(--cheo-primary);
  color: var(--cheo-text-inverse);
}

.cheo-widget-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cheo-widget-header-title {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.2;
}

.cheo-widget-header-subtitle {
  font-size: 12px;
  font-weight: 400;
  opacity: 0.85;
  line-height: 1.2;
}

.cheo-widget-close-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background-color: transparent;
  color: var(--cheo-text-inverse);
  cursor: pointer;
  transition: background-color 0.2s ease;
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-close-btn:hover {
  background-color: rgba(255, 255, 255, 0.15);
}

.cheo-widget-close-btn:focus-visible {
  outline: 2px solid var(--cheo-text-inverse);
  outline-offset: 2px;
}

.cheo-widget-close-icon {
  width: 20px;
  height: 20px;
}

/* ── Body ─────────────────────────────────────────────────────────────── */

.cheo-widget-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scroll-behavior: smooth;
}

/* Custom scrollbar */
.cheo-widget-body::-webkit-scrollbar {
  width: 6px;
}

.cheo-widget-body::-webkit-scrollbar-track {
  background: transparent;
}

.cheo-widget-body::-webkit-scrollbar-thumb {
  background-color: var(--cheo-border);
  border-radius: 3px;
}

.cheo-widget-body::-webkit-scrollbar-thumb:hover {
  background-color: var(--cheo-text-muted);
}

.cheo-widget-body {
  scrollbar-width: thin;
  scrollbar-color: var(--cheo-border) transparent;
}

/* ── Messages ─────────────────────────────────────────────────────────── */

.cheo-widget-msg {
  display: flex;
  max-width: 80%;
}

.cheo-widget-msg--user {
  align-self: flex-end;
  justify-content: flex-end;
}

.cheo-widget-msg--assistant {
  align-self: flex-start;
  justify-content: flex-start;
}

.cheo-widget-msg-bubble {
  padding: 10px 14px;
  border-radius: var(--cheo-radius-sm);
  font-size: 14px;
  line-height: 1.5;
  word-wrap: break-word;
  overflow-wrap: break-word;
  word-break: break-word;
}

.cheo-widget-msg--user .cheo-widget-msg-bubble {
  background-color: var(--cheo-primary-soft);
  color: var(--cheo-text);
  border-bottom-right-radius: 4px;
}

.cheo-widget-msg--assistant .cheo-widget-msg-bubble {
  background-color: var(--cheo-card);
  color: var(--cheo-text);
  border: 1px solid var(--cheo-border);
  border-bottom-left-radius: 4px;
}

.cheo-widget-msg--error .cheo-widget-msg-bubble {
  background-color: var(--cheo-error-bg);
  color: var(--cheo-error);
  border: 1px solid var(--cheo-error-border);
  border-radius: var(--cheo-radius-sm);
}

/* Inline elements within messages */
.cheo-widget-msg-bubble strong {
  font-weight: 700;
}

.cheo-widget-msg-bubble code {
  font-family: ui-monospace, "SF Mono", Monaco, "Cascadia Code", monospace;
  font-size: 0.875em;
  background-color: rgba(0, 0, 0, 0.06);
  padding: 2px 5px;
  border-radius: 4px;
}

.cheo-widget-msg-bubble br {
  display: block;
  content: "";
  margin-top: 2px;
}

/* ── Tool cards ───────────────────────────────────────────────────────── */

.cheo-widget-tool-card {
  align-self: stretch;
  width: 100%;
  padding: 10px 12px;
  background-color: var(--cheo-card);
  border: 1px solid var(--cheo-border);
  border-left: 3px solid var(--cheo-primary);
  border-radius: 8px;
  font-size: 12px;
}

.cheo-widget-tool-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.cheo-widget-tool-name {
  font-weight: 600;
  color: var(--cheo-text);
}

.cheo-widget-tool-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  color: var(--cheo-primary);
  flex-shrink: 0;
}

.cheo-widget-tool-preview {
  color: var(--cheo-text-muted);
  font-family: ui-monospace, "SF Mono", Monaco, "Cascadia Code", monospace;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 80px;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── Typing indicator ─────────────────────────────────────────────────── */

.cheo-widget-typing {
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 12px 16px;
  background-color: var(--cheo-card);
  border: 1px solid var(--cheo-border);
  border-radius: var(--cheo-radius-sm);
  border-bottom-left-radius: 4px;
}

.cheo-widget-typing-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--cheo-text-muted);
  animation: cheo-widget-typing-bounce 1.4s infinite ease-in-out;
}

.cheo-widget-typing-dot:nth-child(1) {
  animation-delay: 0s;
}

.cheo-widget-typing-dot:nth-child(2) {
  animation-delay: 0.2s;
}

.cheo-widget-typing-dot:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes cheo-widget-typing-bounce {
  0%, 60%, 100% {
    transform: translateY(0);
    opacity: 0.4;
  }
  30% {
    transform: translateY(-6px);
    opacity: 1;
  }
}

/* ── Footer ───────────────────────────────────────────────────────────── */

.cheo-widget-footer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 10px 12px;
  min-height: var(--cheo-footer-h);
  background-color: var(--cheo-card);
  border-top: 1px solid var(--cheo-border);
}

.cheo-widget-input {
  flex: 1;
  border: 1px solid var(--cheo-border);
  border-radius: var(--cheo-radius-sm);
  padding: 10px 12px;
  font-size: 14px;
  font-family: inherit;
  line-height: 1.5;
  resize: none;
  outline: none;
  background-color: var(--cheo-bg-body);
  color: var(--cheo-text);
  max-height: 120px;
  transition: border-color 0.2s ease;
}

.cheo-widget-input::placeholder {
  color: var(--cheo-text-muted);
}

.cheo-widget-input:focus {
  border-color: var(--cheo-primary);
  background-color: var(--cheo-card);
}

.cheo-widget-input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.cheo-widget-send-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border: none;
  border-radius: var(--cheo-radius-sm);
  background-color: var(--cheo-primary);
  color: var(--cheo-text-inverse);
  cursor: pointer;
  transition: background-color 0.2s ease, opacity 0.2s ease;
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-send-btn:hover {
  background-color: var(--cheo-primary-hover);
}

.cheo-widget-send-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.cheo-widget-send-btn:focus-visible {
  outline: 2px solid var(--cheo-primary);
  outline-offset: 2px;
}

.cheo-widget-send-icon {
  width: 20px;
  height: 20px;
}

/* ── Empty state ──────────────────────────────────────────────────────── */

.cheo-widget-empty {
  text-align: center;
  color: var(--cheo-text-muted);
  font-size: 13px;
  padding: 40px 20px;
}
`}var x=!1,S=null,C=[];function w(e){if(x)return;let n=e.position??`bottom-right`,r=document.createElement(`style`);r.setAttribute(`data-cheo-widget`,``),r.textContent=b(),document.head.appendChild(r);let i=document.createElement(`div`);i.className=`cheo-widget-root cheo-widget-root--${n}`,document.body.appendChild(i),S=v(i,n);let a=t(n,()=>S?.toggle());i.appendChild(a),f(S,e.agentUrl),x=!0}function T(e,t){switch(e){case`init`:w(t[0]);break;case`setContext`:{let e=t[0];a(e);break}case`clearContext`:o();break;case`open`:S?.open();break;case`close`:S?.close();break;case`setUser`:t[0];break;default:break}}var E=(e,...t)=>{if(e===`init`){w(t[0]);for(let{command:e,args:t}of C)T(e,t);C.length=0;return}if(!x){C.push({command:e,args:t});return}T(e,t)};function D(){let e=globalThis;e.Cheo=E}D()})();