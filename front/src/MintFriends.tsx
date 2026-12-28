import { useState } from 'react'
import { Heart } from 'lucide-react'
import './mint-friends.css'

export function MintFriends() {
  const [greeting, setGreeting] = useState(0)
  return <button type="button" className="mint-friends" aria-label="주사위와 미플에게 인사하기"
    onClick={() => setGreeting(n => n + 1)}>
    <span key={greeting} aria-hidden="true" className={greeting ? 'greeting' : undefined}>
      <span className="mint-die"/>
      <span className="mint-meeple"/>
      {greeting > 0 && <Heart fill="currentColor"/>}
    </span>
  </button>
}
