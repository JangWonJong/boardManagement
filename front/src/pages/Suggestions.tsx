import { useEffect, useLayoutEffect, useState, type FormEvent } from 'react'
import { DraftNotice, useDraftGuard, useOwnerDrafts } from '../OwnerDrafts'
import { Mail, Search, ChevronDown, ChevronLeft, MessageSquarePlus, Plus, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useFeedback } from '../Feedback'
import { Loading } from '../Loading'
import { api } from '../operations'
import './suggestions.css'
import {ApiHealth} from './ApiHealth'

const categories = { IMPROVEMENT: '사용성 개선', BUG: '오류 제보', IDEA: '기능 제안' }
const statuses = { OPEN: '접수', REVIEWING: '검토 중', DONE: '완료' }
type Status = keyof typeof statuses
type Category = keyof typeof categories
type Post = {
  id: number
  title: string
  body: string
  author: string
  category: Category
  status: Status
  createdAt: string
}
const date = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric',
})

type MailInfo = { configured: boolean; pending: number; sent: number; failed: number }

export function Suggestions({ employee = false, developer = false }: { employee?: boolean; developer?: boolean }) {
  const [params, setParams] = useSearchParams()
  const [mail, setMail] = useState<MailInfo>()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Category | 'ALL'>('ALL')
  const linkedId = Number(params.get('post')) || undefined
  const { toast,ask } = useFeedback()
  const {items,put}=useOwnerDrafts()
  const draft=items.suggestion as {title:string;body:string;category:Category}|undefined
  const [posts, setPosts] = useState<Post[]>([])
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Status | 'ALL'>(!linkedId && params.get('status')==='OPEN'?'OPEN':'ALL')
  const [expanded, setExpanded] = useState<number | undefined>(linkedId)
  const [writing, setWriting] = useState(!!draft)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState(draft?.title??'')
  const [body, setBody] = useState(draft?.body??'')
  const [category, setCategory] = useState<Category>(draft?.category??'IMPROVEMENT')
  const dirty=!!(title||body||category!=='IMPROVEMENT')
  const [failed,setFailed]=useState(false)
  useDraftGuard('건의 작성',dirty,saving)
  useLayoutEffect(()=>{
    if(!developer)put('suggestion',dirty?{title,body,category}:undefined)
  },[developer,put,dirty,title,body,category])
  function reset(){
    setWriting(false)
    setTitle('')
    setBody('')
    setCategory('IMPROVEMENT')
    setFailed(false)
  }

  function refresh() {
    setLoading(true)
    setError('')
    setRevision(value => value + 1)
  }

  useEffect(() => {
    let ignore = false
    if (developer) {
      api<MailInfo>('/developer/mail')
        .then(data => { if (!ignore) setMail(data) })
        .catch(() => { if (!ignore) setMail(undefined) })
    }
    api<Post[]>('/suggestions')
      .then(data => { if (!ignore) setPosts(data) })
      .catch(() => { if (!ignore) setError('건의를 불러오지 못했어요. 새로고침해 주세요.') })
      .finally(() => { if (!ignore) setLoading(false) })
    return () => { ignore = true }
  }, [revision, developer])

  useEffect(() => {
    if (linkedId && !loading && !error) {
      document.getElementById('suggestion-' + linkedId)?.scrollIntoView({block:'center'})
    }
  }, [linkedId, loading, error])

  function clearLink() {
    if (linkedId || params.has('status')) setParams({}, { replace:true })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || !title.trim() || !body.trim()) return
    setSaving(true)
    try {
      const id = await api<number>('/suggestions', 'POST', { title: title.trim(), body: body.trim(), category })
      reset()
      setFilter('ALL')
      clearLink()
      setExpanded(id)
      toast('건의를 등록했어요.')
      refresh()
    } catch {
      setFailed(true)
      refresh()
    } finally { setSaving(false) }
  }

  async function change(post: Post, status: Status) {
    if (saving || post.status === status) return
    setSaving(true)
    try {
      await api('/suggestions/' + post.id + '/status', 'POST', { previous: post.status, status })
      setPosts(items => items.map(item => item.id === post.id ? { ...item, status } : item))
      toast(post.title+' · '+statuses[status]+' 상태로 변경했어요.')
    } catch {
      toast('상태를 바꾸지 못했어요. 최신 내용을 확인해 주세요.', true)
      refresh()
    } finally { setSaving(false) }
  }

  const matches = posts.filter(post => (kind === 'ALL' || post.category === kind)
    && (post.title + ' ' + post.body).toLowerCase().includes(query.trim().toLowerCase()))
  const shown = matches.filter(post => filter === 'ALL' || post.status === filter)
  return <div className="suggest-board">
    {employee && <Link className="suggest-link" to="/"><ChevronLeft size={17}/>내 근무와 급여</Link>}
    <div className={employee || developer ? 'personal-heading' : 'management-heading'}>
      <h2>{developer ? '건의 관리' : '건의 게시판'}</h2>
    </div>
    {developer ? <>
      <ApiHealth revision={revision}/>
      <div className="dev-delivery">
        <Mail size={19}/>
        <strong>{!mail ? loading ? '메일 설정 확인 중' : '메일 상태 확인 불가' :
          mail.configured ? '새 건의가 접수되면 메일로 알려드려요' : '메일 발송 설정 필요'}</strong>
        {mail?.configured && <span>메일 발송 접수 {mail.sent}건 · 대기 {mail.pending}건 · 실패 {mail.failed}건</span>}
      </div>
      <div className="dev-search">
        <label><Search size={18}/><input aria-label="건의 검색" placeholder="제목이나 내용 검색" type="search" value={query}
          onChange={e=>{clearLink();setQuery(e.target.value)}}/></label>
        <select aria-label="건의 분류" value={kind} onChange={e=>{clearLink();setKind(e.target.value as Category | 'ALL')}}>
          <option value="ALL">모든 분류</option>
          {Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </div>
    </> : <div className="suggest-intro">
      <p>{employee ? '내가 올린 건의만 보여요. 사장님과 개발자도 내용을 확인할 수 있어요.' : '매장의 모든 건의를 확인하고 처리 상태를 변경할 수 있어요.'}</p>
      <button type="button" className="suggest-primary" aria-expanded={writing} onClick={() => setWriting(!writing)}>
        {!writing && <Plus size={17}/>}{writing ? '작성창 접기' : dirty?'이어서 작성':'건의 쓰기'}
      </button>
    </div>}
    {writing && <form className="suggest-form panel" onSubmit={submit} inert={saving}>
      {dirty && <DraftNotice/>}
      <label>분류<select value={category} onChange={e => setCategory(e.target.value as Category)}>
        {Object.entries(categories).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <label>제목<input required maxLength={80} value={title} onChange={e => setTitle(e.target.value)}
        placeholder="예) 근무표에서 주말이 더 잘 보이면 좋겠어요"/></label>
      <label>내용<textarea required maxLength={1500} rows={5} value={body} onChange={e => setBody(e.target.value)}
        placeholder="어떤 화면에서 무엇이 불편했나요? 사장님과 개발자가 확인하니 개인정보나 비밀번호는 적지 마세요."/></label>
      {failed && <p role="alert">등록 결과를 확인할 수 없어요. 중복 등록을 피하려면 아래 목록을 먼저 확인해 주세요. 입력 내용은 유지돼요.</p>}
      <div><small>{body.length} / 1,500자</small>
        {dirty && <button className="secondary" type="button" onClick={async()=>{
          if(await ask({title:'작성 중인 건의를 지울까요?',detail:'이 탭에 임시 보관한 내용이 삭제돼요.',action:'초안 삭제',danger:true}))reset()
        }}>초안 삭제</button>}
        <button className="suggest-primary" disabled={saving || !title.trim() || !body.trim() || (failed && loading)}>{failed?'등록 다시 시도':'건의 등록'}</button>
      </div>
    </form>}
    <div className="suggest-filters" role="group" aria-label="처리 상태별 보기">
      {(['ALL','OPEN','REVIEWING','DONE'] as const).map(key =>
        <button key={key} aria-pressed={filter === key} onClick={() => { clearLink(); setFilter(key) }}>
          {key === 'ALL' ? '전체' : statuses[key]}
          <span>{key === 'ALL' ? matches.length : matches.filter(p => p.status === key).length}</span>
        </button>)}
      <button aria-label="새로고침" disabled={saving || loading} onClick={refresh}><RefreshCw size={16}/></button>
    </div>
    {linkedId && !error && !loading && !posts.some(p => p.id === linkedId) && <p role="status">해당 건의를 찾을 수 없거나 열람 권한이 없어요.</p>}
    <div className="suggest-list panel">
      {loading ? <Loading label="건의 불러오는 중"/> : error ? <p role="alert">{error}</p> :
        !shown.length ? <div className="suggest-empty"><MessageSquarePlus size={28}/>
          <strong>{query || kind !== 'ALL' ? '검색한 조건에 맞는 건의가 없어요.' : filter === 'ALL' ? '아직 등록된 건의가 없어요.' : '선택한 상태에 해당하는 건의가 없어요.'}</strong>
          {!developer && filter === 'ALL' && <span>불편한 점이나 필요한 기능을 남겨 주세요.</span>}
        </div> : shown.map(post => <div key={post.id} id={'suggestion-' + post.id} className="suggest-row">
          <button className="suggest-summary" aria-expanded={expanded === post.id}
            onClick={() => {clearLink();setExpanded(expanded === post.id ? undefined : post.id)}}>
            <span className={'suggest-status ' + post.status}>{statuses[post.status]}</span>
            <span><strong>{post.title}</strong>
              <small>{developer && '#' + post.id + ' · '}{categories[post.category]} · {employee ? '' : post.author + ' · '}{date.format(new Date(post.createdAt))}</small>
            </span>
            <ChevronDown size={17}/>
          </button>
          {expanded === post.id && <div className="suggest-detail">
            <p>{post.body}</p>
            {!employee && <label>처리 상태<select value={post.status} disabled={saving}
              onChange={e => void change(post, e.target.value as Status)}>
              {Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select></label>}
          </div>}
        </div>)}
    </div>
  </div>
}
