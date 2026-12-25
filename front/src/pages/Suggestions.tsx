import { useEffect, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronLeft, MessageSquarePlus, Plus, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useFeedback } from '../Feedback'
import { Loading } from '../Loading'
import { api } from '../operations'
import './suggestions.css'

const categories = { IMPROVEMENT: '사용 개선', BUG: '오류 제보', IDEA: '새 기능' }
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

export function Suggestions({ employee = false }: { employee?: boolean }) {
  const { toast } = useFeedback()
  const [posts, setPosts] = useState<Post[]>([])
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Status | 'ALL'>('ALL')
  const [expanded, setExpanded] = useState<number>()
  const [writing, setWriting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState<Category>('IMPROVEMENT')

  function refresh() {
    setLoading(true)
    setError('')
    setRevision(value => value + 1)
  }

  useEffect(() => {
    let ignore = false
    api<Post[]>('/suggestions')
      .then(data => { if (!ignore) setPosts(data) })
      .catch(() => { if (!ignore) setError('건의를 불러오지 못했어요. 새로고침해 주세요.') })
      .finally(() => { if (!ignore) setLoading(false) })
    return () => { ignore = true }
  }, [revision])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || !title.trim() || !body.trim()) return
    setSaving(true)
    try {
      const id = await api<number>('/suggestions', 'POST', { title: title.trim(), body: body.trim(), category })
      setWriting(false)
      setTitle('')
      setBody('')
      setCategory('IMPROVEMENT')
      setFilter('ALL')
      setExpanded(id)
      toast('건의를 등록했어요.')
      refresh()
    } catch {
      toast('등록하지 못했어요. 입력 내용을 확인하고 다시 시도해 주세요.', true)
    } finally { setSaving(false) }
  }

  async function change(post: Post, status: Status) {
    if (saving || post.status === status) return
    setSaving(true)
    try {
      await api('/suggestions/' + post.id + '/status', 'POST', { previous: post.status, status })
      setPosts(items => items.map(item => item.id === post.id ? { ...item, status } : item))
      toast('처리 상태 변경 · ' + statuses[status])
    } catch {
      toast('상태를 바꾸지 못했어요. 최신 내용을 확인해 주세요.', true)
      refresh()
    } finally { setSaving(false) }
  }

  const shown = posts.filter(post => filter === 'ALL' || post.status === filter)
  return <div className="suggest-board">
    {employee && <Link className="suggest-link" to="/"><ChevronLeft size={17}/>내 근무와 급여</Link>}
    <div className={employee ? 'personal-heading' : 'management-heading'}>
      <h2>건의 게시판</h2>
    </div>
    <div className="suggest-intro">
      <p>{employee ? '내가 올린 건의와 처리 상태를 확인하세요. 사장님도 볼 수 있어요.' : '직원과 사장님이 올린 건의를 모아 보고 처리 상태를 바꿀 수 있어요.'}</p>
      <button type="button" className="suggest-primary" aria-expanded={writing} onClick={() => setWriting(!writing)}>
        {!writing && <Plus size={17}/>}{writing ? '작성 접기' : '건의 쓰기'}
      </button>
    </div>
    {writing && <form className="suggest-form panel" onSubmit={submit}>
      <label>분류<select value={category} onChange={e => setCategory(e.target.value as Category)}>
        {Object.entries(categories).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <label>제목<input required maxLength={80} value={title} onChange={e => setTitle(e.target.value)}
        placeholder="예) 근무표에서 주말이 더 잘 보이면 좋겠어요"/></label>
      <label>내용<textarea required maxLength={1500} rows={5} value={body} onChange={e => setBody(e.target.value)}
        placeholder="어떤 화면에서 무엇이 불편했나요? 개인정보나 비밀번호는 적지 마세요."/></label>
      <div><small>{body.length} / 1,500자</small>
        <button className="suggest-primary" disabled={saving || !title.trim() || !body.trim()}>건의 등록</button>
      </div>
    </form>}
    <div className="suggest-filters" role="group" aria-label="처리 상태별 보기">
      {(['ALL','OPEN','REVIEWING','DONE'] as const).map(key =>
        <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
          {key === 'ALL' ? '전체' : statuses[key]}
          <span>{key === 'ALL' ? posts.length : posts.filter(p => p.status === key).length}</span>
        </button>)}
      <button aria-label="새로고침" disabled={saving || loading} onClick={refresh}><RefreshCw size={16}/></button>
    </div>
    <div className="suggest-list panel">
      {loading ? <Loading label="건의 불러오는 중"/> : error ? <p role="alert">{error}</p> :
        !shown.length ? <div className="suggest-empty"><MessageSquarePlus size={28}/>
          <strong>{filter === 'ALL' ? '아직 등록된 건의가 없어요.' : '이 상태의 건의가 없어요.'}</strong>
          {filter === 'ALL' && <span>불편한 점이나 필요한 기능을 남겨 주세요.</span>}
        </div> : shown.map(post => <div key={post.id} className="suggest-row">
          <button className="suggest-summary" aria-expanded={expanded === post.id}
            onClick={() => setExpanded(expanded === post.id ? undefined : post.id)}>
            <span className={'suggest-status ' + post.status}>{statuses[post.status]}</span>
            <span><strong>{post.title}</strong>
              <small>{categories[post.category]} · {employee ? '' : post.author + ' · '}{date.format(new Date(post.createdAt))}</small>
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
