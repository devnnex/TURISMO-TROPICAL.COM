/* Presentation only: canonical messages are saved whole; words are revealed in the DOM. */
(() => {
  'use strict';
  const scroller=document.getElementById('chatScroll'), list=document.getElementById('messages');
  if(!scroller||!list)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let conversationId=null,follow=true,programmatic=false,scrollFrame=0,lastResponseId=null;
  const nodes=new Map(),animations=new Map(),positions=new Map();
  function formatText(value){
    // Escape every source character before introducing the only supported tag.
    // Links, images, raw HTML and other Markdown remain literal text.
    const escaped=window.TT.esc(String(value??''));
    return escaped.replace(/\*\*([^*\n]{1,1000})\*\*/g,'<strong>$1</strong>');
  }
  const announcer=document.createElement('div');
  announcer.className='chat-sr-only';announcer.setAttribute('role','status');announcer.setAttribute('aria-live','polite');announcer.setAttribute('aria-atomic','true');
  list.setAttribute('aria-live','off');scroller.insertAdjacentElement('afterend',announcer);
  const jump=document.createElement('button');jump.type='button';jump.className='chat-jump-latest';jump.textContent='↓ Ver lo más reciente';jump.hidden=true;jump.setAttribute('aria-label','Ir a la última respuesta');
  document.querySelector('.composer-area')?.insertAdjacentElement('beforebegin',jump);
  function move(top){programmatic=true;scroller.scrollTop=Math.max(0,top);requestAnimationFrame(()=>{programmatic=false;});}
  function scheduleFollow(){if(!follow)return;cancelAnimationFrame(scrollFrame);scrollFrame=requestAnimationFrame(()=>{if(follow)move(scroller.scrollHeight-scroller.clientHeight);});}
  function updateJump(){jump.hidden=follow||scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<65;}
  function scrollListener(){if(!programmatic){follow=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<85;positions.set(conversationId,{top:scroller.scrollTop,follow});}updateJump();}
  scroller.addEventListener('scroll',scrollListener,{passive:true});
  // A deliberate upward gesture stops following immediately, before the scroll event.
  scroller.addEventListener('wheel',event=>{if(event.deltaY<0){follow=false;updateJump();}},{passive:true});
  let touchY=0;scroller.addEventListener('touchstart',e=>{touchY=e.touches[0]?.clientY||0;},{passive:true});
  scroller.addEventListener('touchmove',e=>{if((e.touches[0]?.clientY||0)>touchY+3)follow=false;},{passive:true});
  jump.onclick=()=>{follow=true;move(scroller.scrollHeight);jump.hidden=true;};
  function finish(id,announce=false){const a=animations.get(id);if(!a)return;cancelAnimationFrame(a.frame);a.bubble.innerHTML=formatText(a.full);a.bubble.classList.remove('is-revealing');a.control?.remove();animations.delete(id);if(announce)announcer.textContent='Tropi respondió: '+a.bubble.textContent;}
  function cancelAnimations(){for(const id of [...animations.keys()])finish(id);}
  function reveal(id,bubble,text){
    if(reduced.matches||document.visibilityState!=='visible'||text.length<12)return;
    const words=text.match(/\S+\s*|\s+/g)||[text],visual=document.createElement('span'),sr=document.createElement('span');
    sr.className='chat-sr-only';sr.textContent=text;visual.setAttribute('aria-hidden','true');bubble.replaceChildren(visual,sr);bubble.classList.add('is-revealing');
    visual.textContent = words[0];
    const duration = Math.min(10000, Math.max(280, text.length / 190 * 1000));
    let start = 0, visibleWords = 1;
    const control=document.createElement('button');control.type='button';control.className='chat-show-full';control.textContent='Mostrar respuesta completa';control.onclick=()=>{finish(id,true);scheduleFollow();};bubble.insertAdjacentElement('afterend',control);
    const animation={frame:0,visual,sr,bubble,control,full:text};animations.set(id,animation);
    const tick=now=>{if(!animations.has(id))return;if(!start)start=now;const fraction=Math.min(1,(now-start)/duration),count=Math.max(1,Math.ceil(fraction*words.length));if (count > visibleWords) {
      visual.append(words.slice(visibleWords,count).join(''));
      visibleWords = count;
      scheduleFollow();
    }if(fraction===1){finish(id,true);updateJump();return;}animation.frame=requestAnimationFrame(tick);};
    animation.frame=requestAnimationFrame(tick);
  }
  function render({conversation,section,html,submitted=false,real=false}){
    const nextId=conversation?.id||'welcome:'+section,changed=nextId!==conversationId,previousTop=scroller.scrollTop;
    if(changed){if(conversationId)positions.set(conversationId,{top:previousTop,follow});cancelAnimations();nodes.clear();list.replaceChildren();conversationId=nextId;follow=positions.get(nextId)?.follow??true;}
    if(submitted){cancelAnimations();follow=true;jump.hidden=true;}
    const messages=(conversation?.messages||[]).map(message=>message.role==='assistant'&&!message.text?.trim() ? {...message,text:'¿Puedes contarme un poco más sobre el viaje que tienes en mente?'} : message);
    if(!messages.length){cancelAnimations();list.replaceChildren();nodes.clear();move(0);updateJump();return;}
    let marker=list.querySelector('.chat-context-marker');if(!marker){marker=document.createElement('div');marker.className='chat-context-marker';list.prepend(marker);}marker.textContent=(window.TT?.section(section)?.title||section)+' · Tu conversación';
    const keys=new Set();
    messages.forEach((message,index)=>{
      const id=message.id||`${conversation.id}.m${index}`;keys.add(id);const signature=JSON.stringify([message.role,message.text,message.cta,real]);let cached=nodes.get(id);
      if(cached?.streaming && message.role==='assistant'){
        const bubble=cached.node.querySelector('.message-bubble');
        bubble.innerHTML=formatText(message.text);
        cached.signature=signature;
        cached.streaming=!!message.streaming;
        if(!cached.streaming)announcer.textContent='Tropi respondió: '+bubble.textContent;

      } else if(!cached||cached.signature!==signature){
        if(cached)finish(id);
        const template=document.createElement('template');template.innerHTML=html(message);const node=template.content.firstElementChild;if(!node)return;node.dataset.messageId=id;
        if(cached)cached.node.replaceWith(node);else list.append(node);
        const fresh=!cached&&!changed;
        cached={node,signature,streaming:!!message.streaming};nodes.set(id,cached);
        if(fresh&&real&&!message.streaming&&message.role==='assistant'){lastResponseId=id;reveal(id,node.querySelector('.message-bubble'),String(message.text||''));}
      }
    });
    for(const [id,cached]of nodes)if(!keys.has(id)){finish(id);cached.node.remove();nodes.delete(id);}
    if(changed){const position=positions.get(nextId);if(position&&!position.follow)move(position.top);else scheduleFollow();}
    else if(follow)scheduleFollow();else move(previousTop);
    updateJump();
  }
  function transport(){const real=!!(window.TT_REMOTE?.enabled||window.TT?.sync?.enabled);document.body.classList.toggle('chat-is-connected',real);const button=document.querySelector('[data-action="demo-info"]');if(button)button.textContent=real?'Tu viaje con Turismo Tropical':'Sobre esta experiencia';const row=document.getElementById('typingIndicator');if(row){const text=[...row.childNodes].find(n=>n.nodeType===Node.TEXT_NODE);if(text)text.textContent=real?' Tropi está trabajando y consultando la información…':' Tropi está escribiendo…';}return real;}
  reduced.addEventListener?.('change',()=>{if(reduced.matches)cancelAnimations();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')cancelAnimations();});
  window.addEventListener('tt:sync-state',transport);
  window.addEventListener('pagehide',()=>{cancelAnimations();cancelAnimationFrame(scrollFrame);});
  window.TTChatExperience={render,transport,formatText,submitted(){cancelAnimations();follow=true;},getState:()=>({conversationId,following:follow,animating:animations.size,lastResponseId})};
  transport();
})();
