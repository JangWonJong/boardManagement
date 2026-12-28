import { useEffect } from 'react'

// Mobile Safari can shrink the visual viewport without resizing the layout.
export function useMobileInput(){
  useEffect(()=>{
    const viewport=window.visualViewport
    const root=document.documentElement
    let timer=0
    let fullHeight=window.innerHeight
    function update(){
      const input=document.activeElement
      const writing=window.matchMedia('(max-width: 900px)').matches &&
        input instanceof HTMLElement && input.matches('textarea,input:not([type=checkbox],[type=radio],[type=file],[type=hidden])')
      const overlap=writing && viewport && viewport.scale<=1.05 ? Math.max(0,window.innerHeight-viewport.height) : 0
      if(!writing && !root.hasAttribute('data-writing'))fullHeight=window.innerHeight
      root.style.setProperty('--keyboard-space',overlap>100?overlap+'px':'0px')
      root.toggleAttribute('data-writing',writing && (overlap>100 || fullHeight-window.innerHeight>100))
      window.clearTimeout(timer)
      if(!writing)return
      timer=window.setTimeout(()=>{
        if(document.activeElement!==input)return
        const rect=input.getBoundingClientRect()
        const top=viewport?.offsetTop??0
        const bottom=top+(viewport?.height??window.innerHeight)
        if(rect.top<top+65 || rect.bottom>bottom-60)input.scrollIntoView({block:'center',behavior:'instant'})
      },160)
    }
    viewport?.addEventListener('resize',update)
    window.addEventListener('resize',update)
    document.addEventListener('focusin',update)
    document.addEventListener('focusout',update)
    return ()=>{
      window.clearTimeout(timer)
      viewport?.removeEventListener('resize',update)
      window.removeEventListener('resize',update)
      document.removeEventListener('focusin',update)
      document.removeEventListener('focusout',update)
      root.removeAttribute('data-writing')
      root.style.removeProperty('--keyboard-space')
    }
  },[])
}
