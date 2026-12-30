import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { Window } from 'happy-dom'

// Explicit test dependency; HTML fixtures remain offline and never execute page scripts.
const dom = new Window({ settings: {
  enableJavaScriptEvaluation: false,
  enableCSSFileLoading: false,
  enableImageFileLoading: false,
  disableIframePageLoading: true
} })

// Exercise the exact script sent to the temporary WebView with offline HTML.
const file = new URL('../src/main/platforms/appleNative/MyPlaylists.cs', import.meta.url)
const script = readFileSync(file,'utf8').match(/const string LibraryScript = @"([\s\S]+?)";/)[1].replaceAll('""','"')
const list = '/cn/library/playlists'
const songs = '/tw/library/playlist/p.7q'
const origin = 'https://music.apple.com'
function read(path, content, actual = origin + path, allowSidebar = true) {
  const document = new dom.DOMParser().parseFromString('<body>' + content + '</body>', 'text/html')
  for (const el of document.querySelectorAll('*')) el.getClientRects = () => el.closest('[hidden]') ? [] : [{}]
  const result = runInNewContext(script, { document,location:new URL(actual),URL,
    getComputedStyle: el => ({ visibility:el.style.visibility || 'visible', opacity:el.style.opacity || '1' }) })(path,allowSidebar)
  return JSON.parse(JSON.stringify(result))
}

test('个人歌单只取当前资料库的可见条目，过滤外部链接、重复和无效封面', () => {
  const data = read(list, '<aside><a href="/cn/library/playlist/p.other">侧栏</a></aside><main>' +
    '<li><img src="https://is1-ssl.mzstatic.com/a.jpg?x=1"><a href="/cn/library/playlist/p.7q">晚风</a></li>' +
    '<a href="/cn/library/playlist/p.7q">重复</a><a hidden href="/cn/library/playlist/p.hidden">隐藏</a>' +
    '<a href="https://other.invalid/cn/playlist/p.other">外部</a><a href="/cn/library/playlist/nope">无效</a>' +
    '<li><a href="/cn/playlist/ride/pl.u-f_4"><img src="https://mzstatic.com.bad.invalid/icon">骑行</a></li></main>')
  assert.equal(data.status,'ok')
  assert.deepEqual(data.playlists, [
    {id:'p.7q',name:'晚风',cover:'https://is1-ssl.mzstatic.com/a.jpg'},
    {id:'pl.u-f_4',name:'骑行',cover:''}
  ])
})

test('个人歌单曲目只使用目录曲号，不把专辑号、用户私有编号或站外数据当成歌曲', () => {
  const data = read(songs, '<main><h1>晚风</h1><div class="songs-list-row"><a href="/tw/song/name/12">一</a>' +
    '<a href="/tw/artist/name/3">小桥</a></div><div role="row"><a href="/tw/album/98?i=42">二</a></div>' +
    '<div role="row"><a href="/tw/album/99">三</a></div><div role="row"><a href="/tw/library/song/i.000">四</a></div>' +
    '<div role="row"><a href="https://other.invalid/tw/song/7">五</a></div>' +
    '<div role="row" data-track-id="15"><span data-testid="song-title">六</span></div></main>')
  assert.equal(data.status,'ok')
  assert.equal(data.name,'晚风')
  assert.deepEqual(data.tracks,[{id:'12',title:'一',artist:'小桥',cover:''},{id:'42',title:'二',artist:'',cover:''},
    {id:'15',title:'六',artist:'',cover:''}])
})

test('个人歌单区分登录、空列表、未加载和重定向，限制单次条目', () => {
  assert.equal(read(list,'<button data-testid="sign-in-button"></button>').status,'signin')
  assert.equal(read(list,'<nav><button>登入</button></nav>').status,'signin')
  assert.equal(read(list,'<main><span class="empty-state"></span></main>').status,'empty')
  assert.equal(read(list,'<main>等待</main>'),null)
  assert.equal(read(list,'<main><span class="empty-state"></span></main>',origin + '/cn/login'),null)
  assert.equal(read(list,'<main><span class="empty-state"></span></main>','https://other.invalid' + list),null)
  const cards = Array.from({length:215}, (_,i)=>'<a href="/cn/library/playlist/p.'+i+'">列表</a>')
  assert.equal(read(list,'<main>' + cards.join('') + '</main>').playlists.length,200)
})

test('资料库重定向到首页只检测登录提示，不读取推荐歌单或曲目', () => {
  const home = '<main><a href="/cn/playlist/featured/pl.abc">推荐</a>' +
    '<div role="row"><a href="/cn/song/23">歌曲</a></div></main>' +
    '<nav><a href="/cn/library/playlist/p.fake">侧栏</a></nav>'
  const prompt = '<header><button>登录</button></header>'
  for (const url of ['/cn/home','/tw/','/','/new','/us/browse?l=zh-Hans']) {
    assert.equal(read(list,home,origin + url),null)
    assert.deepEqual(read(list,home + prompt,origin + url),{status:'signin'})
    assert.deepEqual(read(songs,home + prompt,origin + url),{status:'signin'})
  }
  for (const page of ['/cn/home/other','/tw/song/25','/cn/library/songs','/cn/login']) {
    assert.equal(read(list,home + prompt,origin + page),null)
  }
  assert.equal(read(list,prompt,'https://music.apple.com.example.invalid/cn/home'),null)
  const shell = '<div class="navigation"><button>登入</button></div>'
  assert.deepEqual(read(list,shell,origin + '/cn/home'),{status:'signin'})
  assert.equal(read(list,shell + '<button data-testid="account-button"></button>' +
    '<a href="/cn/library/songs">歌曲</a><a href="/cn/library/albums">专辑</a>',origin + '/cn/home'),null)
  assert.equal(read(list,'<header aria-hidden="true"><button>登录</button></header>',origin + '/cn/home'),null)
  assert.equal(read(list,'<button data-testid="sign-in-button" style="opacity:0"></button>',origin + '/cn/home'),null)
})

test('有效资料库内容优先于临时登录按钮，主列表为空且无明确空状态才补侧栏', () => {
  const menu = '<aside><button>登录</button><a href="/tw/library/playlist/p.one">个人</a>' +
    '<a href="/tw/library/playlist/p.one">重复</a><a href="/library/playlist/pl.u-test">收藏</a>' +
    '<a href="/tw/playlist/pl.official">推荐</a><a href="https://other.invalid/cn/library/playlist/p.bad">站外</a>' +
    '<a href="/cn/library/playlist/p.bad%2fpath">无效</a><a hidden href="/cn/library/playlist/p.hide">隐藏</a></aside>'
  const main = '<main><a href="/library/playlist/p.main">我的歌单</a></main>'
  const fallback = [{id:'p.one',name:'个人',cover:''},{id:'pl.u-test',name:'收藏',cover:''}]
  assert.deepEqual(read(list,menu+main,origin + '/tw/library/playlists/?l=zh-Hant').playlists,
    [{id:'p.main',name:'我的歌单',cover:''}])
  assert.deepEqual(read(list,menu + '<main></main>').playlists,fallback)
  assert.deepEqual(read(list,menu,origin + '/library/playlists').playlists,fallback)
  assert.equal(read(list,menu + '<main><div data-testid="empty-library"></div></main>').status,'empty')
  assert.equal(read(list,menu,origin + list,false).status,'signin')
  assert.equal(read(list,'<a href="/cn/library/playlist/p.one">无关</a>'),null)
  assert.equal(read(list,'<nav><a href="/cn/playlist/official/pl.u-test">推荐</a></nav>'),null)
})

test('大陆区从歌曲资料库进入时只取侧栏中的个人歌单，歌曲空状态不代表没有歌单', () => {
  const entry = '/cn/library/songs'
  const nav = '<nav><a href="/cn/library/playlist/p.mine">我的列表</a>' +
    '<a href="/cn/playlist/pl.pop">推荐列表</a></nav>'
  const main = '<main><a href="/cn/library/playlist/p.other">无关</a>' +
    '<span class="empty-state"></span></main>'
  const guest = '<nav><button>登录</button></nav>'
  for (const route of [entry,'/library/songs/']) {
    assert.deepEqual(read(entry,nav+main,origin+route).playlists,[{id:'p.mine',name:'我的列表',cover:''}])
    assert.equal(read(entry,main,origin+route),null)
    assert.equal(read(entry,nav+main,origin+route,false),null)
  }
  assert.deepEqual(read(entry,guest+main,origin+'/cn/home'),{status:'signin'})
  assert.equal(read(entry,nav+main,origin+'/cn/home'),null)
  assert.equal(read(entry,nav+main,origin+'/cn/song/42'),null)
  assert.equal(read(songs,nav+main,origin+entry),null)
})

test('规范化的歌单详情必须仍是同一编号，目录号可与私有曲号并存', () => {
  const rows = '<aside><button>登入</button></aside><main><h1>星夜</h1>' +
    '<div role="row" data-song-id="i.abc" data-catalog-id="42"><span data-testid="song-title">一</span></div>' +
    '<div role="row"><a href="/album/abc/12?i=321">二</a></div>' +
    '<div role="row"><a href="/album/not-an-id?i=15">无效</a></div></main>'
  for (const page of ['/cn/library/playlist/p.7q/','/tw/playlist/slug/p.7q','/library/playlist/p.7q','/playlist/p.7q']) {
    assert.deepEqual(read(songs,rows,origin + page).tracks.map(t=>t.id),['42','321'])
  }
  for (const page of ['/tw/library/playlist/p.7Q','/cn/playlist/p.7q/extra','/tw/library/playlists','/us/playlist/p.7q']) {
    assert.equal(read(songs,rows,origin + page),null)
  }
  const many = Array.from({length:309},(_,i)=>'<div role="row"><a href="/song/'+(i+1)+'">歌</a></div>')
  assert.equal(read(songs,'<main>'+many.join('')+'</main>').tracks.length,300)
})
