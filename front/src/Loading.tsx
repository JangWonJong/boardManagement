export function Loading({label,compact=false}:{label:string;compact?:boolean}){
  return <div className={compact?'skeleton compact':'skeleton'} role="status" aria-label={label}>
    <span aria-hidden="true"/><span aria-hidden="true"/><span aria-hidden="true"/>
  </div>
}
