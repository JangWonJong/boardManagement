// Copy into a private standalone Apps Script. Replace the placeholder before running setup.
const RECIPIENT = 'YOUR_EMAIL_ADDRESS'
const BOARD = 'https://boardmanagement.netlify.app/app/suggestions?post='

function setup() {
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(RECIPIENT)) throw Error('수신 주소를 확인하세요.')
  const props = PropertiesService.getScriptProperties()
  if (!props.getProperty('BOARDGAME_MAIL_SECRET')) {
    props.setProperty('BOARDGAME_MAIL_SECRET', Utilities.getUuid() + Utilities.getUuid())
  }
  props.setProperty('MAIL_TO', RECIPIENT)
  console.log('설정 완료 · 오늘 남은 메일 수신자 수 ' + MailApp.getRemainingDailyQuota())
}

function doPost(e) {
  const reply = value => ContentService.createTextOutput(value)
  if (!e || !e.postData || e.postData.contents.length > 512) return reply('denied')
  let data
  try { data = JSON.parse(e.postData.contents) } catch (_) { return reply('denied') }
  if (!data || typeof data.message !== 'string' || typeof data.signature !== 'string') return reply('denied')
  const match = /^([1-9]\d{0,18})\|(IMPROVEMENT|BUG|IDEA)\|([0-9a-f-]{36})\|(\d{10})$/.exec(data.message)
  if (!match || Math.abs(Date.now()/1000 - Number(match[4])) > 300) return reply('denied')
  const props = PropertiesService.getScriptProperties()
  const secret = props.getProperty('BOARDGAME_MAIL_SECRET')
  const to = props.getProperty('MAIL_TO')
  if (!secret || !to) return reply('denied')
  const expected = Utilities.base64Encode(Utilities.computeHmacSha256Signature(data.message, secret, Utilities.Charset.UTF_8))
  if (data.signature.length !== expected.length) return reply('denied')
  let diff = 0
  for (let i=0; i<expected.length; i++) diff |= expected.charCodeAt(i) ^ data.signature.charCodeAt(i)
  if (diff !== 0) return reply('denied')

  const [, id, category, key] = match
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(3000)) return reply('retry')
  try {
    const marker = 'delivered.' + key
    if (props.getProperty(marker)) return reply('sent:' + key)
    if (MailApp.getRemainingDailyQuota() < 1) return reply('quota')
    const label = { IMPROVEMENT:'사용 개선', BUG:'오류 제보', IDEA:'새 기능' }[category]
    const now = Date.now()
    const previous = props.getProperties()
    for (const name of Object.keys(previous)) {
      if (name.startsWith('delivered.') && now-Number(previous[name]) > 7*86400000) props.deleteProperty(name)
    }
    MailApp.sendEmail({
      to, name:'보드게임 카페 매니저',
      subject:'[보드게임 카페] ' + label + ' 건의 #' + id,
      body:'새 건의가 등록됐어요.\n\n분류 · ' + label +
        '\n개발자 계정으로 로그인하면 해당 글이 열려요.\n' + BOARD + id,
    })
    props.setProperty(marker, String(now))
    return reply('sent:' + key)
  } catch (_) {
    return reply('retry')
  } finally {
    lock.releaseLock()
  }
}
