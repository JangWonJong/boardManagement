import {ChevronDown, Share, SquarePlus} from 'lucide-react'

const base = import.meta.env.BASE_URL

export function registerCafeApp() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register(base+'cafe-sw.js', {scope:base, updateViaCache:'none'})
    .catch(() => console.warn('오프라인 안내를 준비하지 못했어요. 온라인으로 계속 사용할 수 있어요.'))
}

export function HomeScreenGuide() {
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
  if (!appleMobile || (navigator as Navigator & {standalone?:boolean}).standalone) return null
  return <details className="home-screen-guide">
    <summary>
      <img src={base+'cafe-180.png'} width="34" height="34" alt=""/>
      홈 화면에 추가하는 방법 <ChevronDown size={17} aria-hidden="true"/>
    </summary>
    <ol>
      <li>Safari에서 <Share size={16} aria-hidden="true"/> <b>공유</b>를 눌러요. 안 보이면 메뉴(…)를 열어 보세요.</li>
      <li><SquarePlus size={16} aria-hidden="true"/> <b>홈 화면에 추가</b>를 선택해요.</li>
      <li><b>웹 앱으로 열기</b> 옵션이 있으면 켜고 <b>추가</b>를 눌러요.</li>
    </ol>
    <small>홈 화면의 보드카페 아이콘으로 열어 주세요. 처음에는 다시 로그인해야 할 수 있어요.</small>
  </details>
}
