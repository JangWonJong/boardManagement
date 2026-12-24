import { useRef, useState } from 'react'
import { Dice1, Dice2, Dice3, Dice4, Dice5, Dice6 } from 'lucide-react'

// Opposite faces add up to seven. Rotate the selected face toward the viewer.
const faces = [
  {Icon:Dice1, x:90, y:0}, {Icon:Dice2, x:0, y:180},
  {Icon:Dice3, x:0, y:90}, {Icon:Dice4, x:0, y:-90},
  {Icon:Dice5, x:0, y:0}, {Icon:Dice6, x:-90, y:0},
]

export function CafeDie(){
  const cube=useRef<HTMLSpanElement>(null)
  const [result,setResult]=useState({face:4,roll:0})
  function roll(){
    const node=cube.current
    if(!node || node.getAnimations().length) return
    const face=Math.floor(Math.random()*6)
    const {x,y}=faces[face]
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      node.animate([
        { transform:node.style.transform },
        { transform:'translateY(-9px) rotateY(200deg) rotateX(145deg) rotateZ(18deg)',offset:.42 },
        { transform:'translateY(2px) rotateY('+(360-y)+'deg) rotateX('+(360-x)+'deg) rotateZ(-6deg)',offset:.8 },
        { transform:'translateY(0) rotateY('+(360-y)+'deg) rotateX('+(360-x)+'deg) rotateZ(0deg)' },
      ],{duration:620,easing:'ease-out'})
    }
    setResult({face,roll:result.roll+1})
  }
  const {x,y}=faces[result.face]
  return <>
    <button type="button" className="logo cafe-die" onClick={roll} title="주사위 굴리기" aria-label="주사위 굴리기">
      <span aria-hidden="true" ref={cube} className="die-cube" style={{transform:'rotateY('+(-y)+'deg) rotateX('+(-x)+'deg)'}}>
        {faces.map(({Icon,x,y},i)=><Icon key={i} size={28} style={{transform:'rotateX('+x+'deg) rotateY('+y+'deg) translateZ(14px)'}}/>)}
      </span>
    </button>
    <span className="die-announcement" role="status">{result.roll>0 && result.roll+'번째 주사위, '+(result.face+1)+'이 나왔어요.'}</span>
  </>
}
