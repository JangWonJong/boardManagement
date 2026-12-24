import ExcelJS from 'exceljs'
import { paidMinutes, shiftName, type Employee, type Shift, type ShiftPreset } from '../operations'

const headers = ['직원명','근무일','출근','퇴근','휴게시간(분)']
function createSheet(extra:string[] = []) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('근무표',{views:[{state:'frozen',ySplit:1}]})
  sheet.columns = [...headers,...extra].map((header,i) => ({ header,width:i===0||i===5?24:17,style:{numFmt:['@','yyyy-mm-dd','hh:mm','hh:mm','0','@','@','[h]:mm'][i]} }))
  sheet.getRow(1).height = 26
  sheet.getRow(1).eachCell(cell => {
    cell.font = {bold:true,color:{argb:'FFFFFFFF'}}
    cell.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF175541'}}
    cell.alignment = {horizontal:'center',vertical:'middle'}
  })
  return {book,sheet}
}

export async function exportSchedule(month:string, shifts:Shift[], staff:Employee[], presets:ShiftPreset[]) {
  const {book,sheet}=createSheet(['근무 유형','퇴근일 구분','근무시간(휴게 제외)'])
  const names=new Map(staff.map(s=>[s.id,s.name]))
  const time=(clock:string)=>Number(clock.slice(0,2))/24+Number(clock.slice(3,5))/1440
  for(const s of shifts){
    const row=sheet.addRow([names.get(s.staffId)??'',new Date(s.date+'T00:00:00Z'),time(s.start),time(s.end),
      s.breakMinutes,shiftName(s,presets),s.end<=s.start?'익일':'당일',paidMinutes(s)/1440])
    row.height=21
    row.alignment={vertical:'middle',horizontal:'center'}
    if(row.number%2===0) row.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F8F4'}}})
  }
  sheet.autoFilter='A1:H1'
  await saveBook(book,'근무표_'+month+'.xlsx')
}

export async function template() {
  const {book}=createSheet()
  const guide = book.addWorksheet('작성 예시')
  guide.addRow(headers)
  guide.addRow(['김직원','2026-12-01','18:00','23:00',30])
  guide.addRow(['등록된 직원 이름을 사용하고, 한 행에 한 근무씩 첫 번째 시트에 작성하세요.'])
  guide.columns.forEach(col => col.width = 21)
  await saveBook(book,'근무표_등록양식.xlsx')
}

async function saveBook(book:ExcelJS.Workbook,name:string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),10000)
}

function time(v: ExcelJS.CellValue) {
  if (v instanceof Date) return v.getUTCSeconds() ? '' : v.toISOString().slice(11,16)
  if (typeof v === 'number' && v >= 0 && v < 1 && Math.abs(Math.round(v*1440)-v*1440)<0.00001)
    return new Date(Math.round(v*1440)*60000).toISOString().slice(11,16)
  const text = String(v ?? '').trim()
  if (/^0{1,4}$/.test(text)) return '00:00'
  return text.replace(/^(\d{1,2}:\d{2}):00$/, '$1').replace(/^(\d):/,'0$1:')
}

export async function parseExcel(file: File, staff: Employee[]) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 2*1024*1024) throw Error('2MB 이하의 .xlsx 파일을 선택해 주세요.')
  const book = new ExcelJS.Workbook()
  try { await book.xlsx.load(await file.arrayBuffer()) }
  catch { throw Error('엑셀 파일을 읽지 못했습니다. 양식에 맞게 저장해 주세요.') }
  const sheet = book.worksheets[0]
  if (!sheet || headers.some((h,i) => sheet.getCell(1,i+1).text.trim() !== h))
    throw Error('첫 시트의 열 제목과 순서를 확인해 주세요. ' + headers.join(' / '))
  const rows = []
  for (let n=2; n<=sheet.rowCount; n++) {
    const row = sheet.getRow(n)
    if (!row.hasValues) continue
    if (rows.length >= 300) throw Error('한 번에 300건까지 등록할 수 있습니다.')
    const [name,d,a,b,rest] = headers.map((_,i) => row.getCell(i+1).value)
    const person = staff.filter(p => p.name === String(name ?? '').trim())
    if (person.length !== 1) throw Error(n+'행 · 등록된 직원 이름과 일치하지 않거나 동명이인입니다.')
    const date = d instanceof Date ? d.toISOString().slice(0,10) : String(d ?? '').trim()
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)
      throw Error(n+'행 · 근무일은 YYYY-MM-DD 형식으로 작성해 주세요.')
    const start = time(a), end = time(b)
    if (![start,end].every(v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v))) throw Error(n+'행 · 시간을 18:00 형식으로 작성해 주세요.')
    if (!/^\d{1,4}$/.test(String(rest ?? 0).trim())) throw Error(n+'행 · 휴게시간은 분 단위 정수로 작성해 주세요.')
    rows.push({staffId:person[0].id,date,start,end,breakMinutes:Number(rest ?? 0),line:n})
  }
  if (!rows.length) throw Error('첫 시트에 등록할 일정이 없습니다.')
  return rows
}
