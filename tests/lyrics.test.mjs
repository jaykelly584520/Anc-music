import test from 'node:test'
import assert from 'node:assert/strict'
import { parseLyricText, attachTranslation, usableOnlineLyric } from '../src/renderer/src/lyricParse.ts'
import { effectSyllables, lyricRestStart, lyricTiming, timedEffectLines, paceLyricLines, offsetLines } from '../src/renderer/src/lyricTiming.ts'

test('虹光与年轮保留原始空格、逐字时间和曲尾', () => {
  const lines = parse('[00:02.00]Here <00:03.50>now<00:04.00>\n[00:05.00]尾声')
  const [first, last] = timedEffectLines(lines, 10)
  assert.equal(first.words.map(w => w.text).join(''), 'Here now')
  assert.equal(first.words.find(w => w.text === 'now').startTime, 3.5)
  assert.equal(first.endTime, 5)
  assert.equal(last.endTime, 10)
})

const parse = text => parseLyricText(text).lines
test('普通歌词按整句时长推算，短句不会拖到间奏末尾', () => {
  const [line] = parse('[00:02.00]起风了')
  const { native, parts } = lyricTiming(line, 22)
  assert.equal(native, false)
  assert.equal(parts.length, 3)
  assert.ok(parts.at(-1).end < 6)
  assert.ok(lyricTiming(line, 2.4).parts.at(-1).end <= 2.4)
})
test('组合音标、英文与表情不拆散', () => {
  const { parts } = lyricTiming({ time: 0, text: 'Cafe\u0301 👩‍🚀 夜' })
  assert.deepEqual(parts.map(p => p.text), ['Cafe\u0301',' ','👩‍🚀',' ','夜'])
})
test('增强 LRC 的首字可直接使用行时间', () => {
  const [line] = parse('[00:03.00]花<00:03.45>开<00:04.00>')
  assert.deepEqual(line.words, [{text:'花',start:3,end:3.45},{text:'开',start:3.45,end:4}])
  assert.equal(lyricTiming(line).native, true)
})
test('增强 LRC 单个标记与空格', () => {
  const [line] = parse('[00:03.00]Hello <00:04.50>world')
  const { native, parts } = lyricTiming(line)
  assert.equal(native, true)
  assert.equal(parts.at(-1).start, 4.5)
  assert.equal(parts.map(p => p.text).join(''), 'Hello world')
})
test('KRC 相对时间保留停顿与短尾音', () => {
  const [line] = parse('[3000,2200]<0,300,0>你<1000,50,0>好\n[10000,1000]<0,300,0>晚')
  assert.deepEqual(lyricTiming(line).parts, [{text:'你',start:3,end:3.3},{text:'好',start:4,end:4.05}])
})
test('QRC 绝对时间与行首标记形式', () => {
  for (const raw of ['花(3000,300)开(3450,400)','(3000,300,0)花(3450,400,0)开']) {
    const [line] = parse('[3000,1000]' + raw)
    assert.equal(lyricTiming(line).parts.at(-1).start, 3.45)
  }
})
test('不完整的逐字数据回退时保留正文', () => {
  const { native, parts } = lyricTiming({ time:1, text:'晚风', words:[{start:1,end:2,text:'风'}] })
  assert.equal(native,false)
  assert.equal(parts.map(p => p.text).join(''),'晚风')
})
test('多行重复时间与译文匹配', () => {
  const lines = parse('[00:06.00][00:01.00]Night\n[00:06.00]Night')
  assert.deepEqual(lines.map(l => l.time), [1,6])
  const merged = attachTranslation(lines, '[00:01.04]夜\n[00:06.08]夜色')
  assert.deepEqual(merged.map(l => l.translation), ['夜','夜色'])
})
test('特效与普通逐字共用实唱起止，不把停顿算进尾字', () => {
  const [line] = parse('[12000,5000]<0,300,0>今<1500,350,0>天')
  const syllables = effectSyllables(line, 44)
  assert.equal(syllables[0].endTime,12.3)
  assert.equal(syllables[1].startTime,13.5)
  assert.equal(syllables[1].endTime,13.85)
  assert.equal(lyricRestStart(line,44),14.35)
})
test('长前奏提示，原生长音不误报间奏', () => {
  assert.equal(lyricRestStart(undefined,32),0)
  assert.equal(lyricRestStart(undefined,2),null)
  assert.equal(lyricRestStart({time:5,text:'啊',words:[{text:'啊',start:5,end:14}]},15),null)
})
test('在线筛选和磁盘读取都拒绝试听残片、制作名单和时长不符的歌词', () => {
  const partial = '[10000,800]<0,500,0>风\n[18000,700]<0,600,0>月\n[28300,925]<0,900,0>光'
  assert.equal(usableOnlineLyric(partial, 240), false)
  assert.equal(usableOnlineLyric(partial, 31), true)
  assert.equal(usableOnlineLyric(partial, 0), true)
  const rows = '[00:01]River\n[00:16]Something\n[02:47]Light'
  assert.equal(usableOnlineLyric(rows, 180), true)
  assert.equal(usableOnlineLyric(rows, 110), false)
  assert.equal(usableOnlineLyric('[00:04]作曲：甲\n[00:09]演唱：乙\n[02:09]编曲：丙', 155), false)
  assert.equal(usableOnlineLyric('[00:01]тихо\n[00:08]رمل\n[02:45]ฝน', 180), true)
})

test('英文短句后有器乐间隔，估算按近邻速度收尾，保留估算标识', () => {
  const lines = paceLyricLines(parse('[00:01.00]Hold on to the light\n[00:03.30]Take it all away\n[00:05.70]Time for a walk\n[00:08.00]Only you\n[00:16.00]Stand still'))
  const line = lines[3]
  assert.ok(line.endTime < 11 && line.endTime > line.time + 1)
  assert.equal(lyricTiming(line, 16).native, false)
  assert.equal(line.words, undefined)
  assert.equal(paceLyricLines(lines), lines)
  assert.ok(lyricRestStart(line, 16) < 11.5)
})
test('多语言快切与回拖，普通、特效、年轮和虹光使用相同时间', () => {
  const lines = paceLyricLines(parse('[00:01.00]朝霞\n[00:01.45]花开\n[00:01.90]ここにいるよ\n[00:04.50]바람 소리\n[00:07]Keep the stars bright\n[00:18]夕阳下'))
  const native = timedEffectLines(lines, 28)
  for (const i of [3,4,0,1,2,1,5,4]) {
    const until = lines[i+1]?.time ?? 28
    const basic = lyricTiming(lines[i],until).parts.filter(p=>p.text.trim())
    const toTuple = list => list.filter(p=>p.text.trim()).map(p=>[p.text,p.startTime,p.endTime])
    const times = basic.map(p=>[p.text,p.start,p.end])
    assert.deepEqual(toTuple(effectSyllables(lines[i],until)), times)
    assert.deepEqual(toTuple(native[i].words), times)
    assert.ok(basic.at(-1).end <= until)
  }
})
test('歌词偏移同时平移估算结束与原生词时标，不累计偏移', () => {
  const source = paceLyricLines(parse('[00:03]向前\n[00:05.00]你<00:05.50>好<00:06.00>'))
  const shifted = offsetLines(source, -.25)
  assert.equal(shifted[0].endTime, source[0].endTime - .25)
  assert.equal(shifted[1].words[1].start, 5.25)
  assert.equal(source[1].words[1].start, 5.5)
  assert.deepEqual(offsetLines(source,0),source)
})
test('原生拖音和停顿不被近邻句速压缩，异常倒序词回退整句', () => {
  const original = parse('[00:00]望<00:01>向<00:02>远<00:05>方<00:21>\n[00:23]再见')
  const paced = paceLyricLines(original)
  assert.equal(paced[0], original[0])
  assert.equal(lyricTiming(paced[0],23).parts.at(-1).end,21)
  const bad = {time:2,text:'落日',words:[{start:4,end:5,text:'落'},{start:2,end:3,text:'日'}]}
  assert.equal(lyricTiming(bad,6).native,false)
})
test('TTML 保留按词起止、词间留白和行结束，识别毫秒与属性乱序', () => {
  const lines = parse('<tt><p begin="9s" dur="2s">最后一行</p><p end="00:05.500" begin="2s"><span begin="2000ms" end="2.4s">Hold</span> <span begin="3s" dur="900ms">on</span></p></tt>')
  assert.deepEqual(lines.map(l=>[l.time,l.endTime]),[[2,5.5],[9,11]])
  assert.equal(lines[0].text,'Hold on')
  assert.deepEqual(lines[0].words,[{text:'Hold',start:2,end:2.4},{text:'on',start:3,end:3.9}])
  assert.equal(lyricTiming(lines[0]).native,true)
  const [partial] = parse('<tt><p begin="3.2s" end="4.7s">前<span begin="4s" end="4.5s">后</span></p></tt>')
  assert.equal(partial.text,'前后')
  assert.equal(partial.words,undefined)
})
test('VTT、毫秒时间行和 LRC 的空白时间行保留原始收尾', () => {
  const [vtt] = parse('WEBVTT\r\n\r\n00:00:01.050 --> 00:00:02.450\r\n落叶\r\n\r\n')
  assert.equal(vtt.endTime,2.45)
  assert.equal(lyricTiming(vtt,9).parts.at(-1).end,2.45)
  assert.equal(parse('[1000,500]故乡')[0].endTime,1.5)
  const rest = parse('[00:10]一盏光\n[00:12.45]\n[00:18]夜归人')
  assert.equal(rest.length,2)
  assert.equal(rest[0].endTime,12.45)
  assert.equal(paceLyricLines(rest)[0].endTime,12.45)
})

test('特效分组保留词尾与表情', () => {
  const syllables = effectSyllables({time:0,text:'Day 🌅 夜'},5)
  assert.deepEqual(syllables.map(s=>s.text), ['Day','🌅','夜'])
  assert.equal(syllables[0].endsWithSpace,true)
})
