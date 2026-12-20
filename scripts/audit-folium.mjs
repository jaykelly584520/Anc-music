// Generates a capability crosswalk from the upstream 0.8.4 definitions, not a runtime loader.
import { readFileSync,readdirSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const {version}=JSON.parse(readFileSync('package.json','utf8'))
const root=process.argv[2] || '.tools/analysis-folia-084/folia-major-0.8.4'
const upstream='https://github.com/chthollyphile/folia-major/blob/v0.8.4/'
const doc=readFileSync(join(root,'docs/folium/api.md'),'utf8').replaceAll('\r','')
const links=new Map([...doc.matchAll(/^\| `([\w.]+)@1\?` \| `(FoliumSource\w+)`/gm)].map(x=>[x[1],x[2]]))
assert.equal(links.size,15)
const topics = [...doc.matchAll(/^## (?!目录)(.+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map(m=>{
  const sections=[...m[2].matchAll(/^### (.+)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm)].map(s=>({
    name:s[1],members:[...s[2].matchAll(/^\| `([^`]+)`/gm)].map(r=>r[1])
  }))
  return {topic:m[1],sections}
})
const methods=new Map(topics.flatMap(t=>t.sections.map(s=>[s.name,s.members])))
const cases = {
  search:['搜索','歌曲与歌单支持汽水、网易云、酷狗、QQ 音乐等。艺人和专辑视平台数据而定。','src/renderer/src/api.ts'],
  songs:['歌曲详情','汽水保留长整数编号，读取曲目信息。其余音源使用列表或专辑返回的歌曲信息。没有跨平台自动替换。','src/main/platforms/api/qishui.ts'],
  'playback.audio':['站内播放','仅播放本地、NAS、服务器或官方允许的音频地址。实测媒体信息优先，区分试听片段。','src/renderer/src/platformPlayback.ts'],
  'playback.external':['外部播放器','Apple Music 可跳转官方网页。未接管第三方播放器的播放、暂停和时钟。','src/renderer/src/components/PlayerBar.tsx'],
  'playback.surface':['嵌入式播放器','未实现第三方音视频画面接管。内置特效歌词使用当前播放器的时钟。','src/renderer/stage/OriginalStage.jsx'],
  reports:['播放上报','飞牛记录实际开始的歌曲，其他平台未接入统一上报。','src/renderer/src/api.ts'],
  lyrics:['歌词','飞牛、本地与在线候选。汽水优先原曲逐字，翻译按时间对齐。试听缺少片段起点时使用只读歌词。','src/renderer/src/store.ts'],
  auth:['登录','飞牛、扫码、官方网页和自建服务按能力区分。网页未验证时不标记为已验证。','src/main/platforms/index.ts'],
  library:['个人曲库','飞牛主要曲库，自建服务器读取。汽水个人歌单需授权后复测。','src/main/platforms/api/library.ts'],
  catalog:['歌单、专辑和艺人','歌曲、专辑、歌单按平台开放。汽水支持歌单游标翻页及艺人曲目，暂无独立专辑入口。','src/renderer/src/platformLibrary.ts'],
  recommendations:['推荐和电台','飞牛每日推荐和汽水场景电台。未启用第三方推荐偏好写入。','src/renderer/src/pages/Home.tsx'],
  explore:['探索','按现有平台读取首页，汽水读取推荐流。','src/main/platforms/api/qishui.ts'],
  mutations:['收藏和写入','仅开放已支持的飞牛操作。其他平台无统一写入。','src/renderer/src/api.ts'],
  covers:['封面','飞牛和本机封面缓存，远端封面按来源加载。汽水无图电台使用本地矢量图。','src/renderer/src/utils.ts'],
  raw:['原始接口','没有通用第三方请求入口。汽水使用固定模组、方法与服务地址列表。','src/main/platforms/api/foliumQishui.ts']
}
const descriptions={
  fnmusic:'飞牛曲库、搜索、歌词、格式和播放。支持收藏及歌单操作。',
  appleMusic:'Apple Music 榜单、搜索、专辑、官方试听。网页会话与整曲播放权限分开。',
  bodian:'波点的目录与试听。以实际返回为准。',
  qq:'QQ 音乐目录、歌词、网页登录及音频。实际可播范围取决于返回的授权。',
  kugou:'酷狗目录、歌词、登录及授权音频。',
  lxmusic:'未引入自定义脚本音源。',
  spotify:'浏览器打开，未接管播放。',
  ytm:'浏览器打开，未接管播放。',
  qishui:'实验性支持。访客检索、推荐、场景电台、歌单、艺人、音频及歌词。扫码授权后能力需另验。'
}
const sources=[]
for (const f of readdirSync(join(root,'sources'),{withFileTypes:true}).filter(item=>item.isDirectory())) {
  const data=JSON.parse(readFileSync(join(root,'sources',f.name,'mod.json'),'utf8'))
  for (const s of data.sources) sources.push({id:s.id,version:data.version,requires:s.requires,origin:upstream+'sources/'+f.name+'/mod.json'})
}
assert.equal(sources.length,8)
const soda=JSON.parse(readFileSync('vendor/folium-qishui-1.0.2/qishui/mod.json','utf8'))
sources.push({id:'qishui',version:soda.version,requires:soda.sources[0].requires,origin:'https://folium-compound.cielaniska.top/readmes/qishui-1.0.2.md'})
const bridge=readFileSync('src/main/platforms/api/foliumQishui.ts','utf8').split('export interface FoliumCapabilities {')[1].split('\n}')[0]
const anchors = [...bridge.matchAll(/^  '([\w.]+)@1': \{([\s\S]*?)(?=^  '|(?![\s\S]))/gm)].map(m=>({
  name:m[1],methods:[...m[2].matchAll(/\b([a-z]\w*)\(/g)].map(x=>x[1])
}))
const link=(name,url)=>'['+name+']('+url+')'
const output=[
  '# Anc '+version+' 音源接口对照','',
  '对照版本为 '+link('Folia 0.8.4',upstream+'docs/folium/api.md')+'。按该版本的接口定义和每个模组的实际清单生成。清单记录模组声明的能力，不能代替账号、码率或同步实测。','',
  '## 音源与可用范围','',
  '| 上游音源 | 声明的能力 | Anc 当前范围 |','|---|---|---|'
]
for (const s of sources) {
  const capabilities=s.requires.map(n=>cases[n.split('@')[0]][0])
  assert(descriptions[s.id],s.id)
  output.push('| '+link(s.id+' '+s.version,s.origin)+' | '+capabilities.join('、')+' | '+descriptions[s.id]+' |')
}
output.push('','汽水是单独发布的存档模组。网易云使用本项目适配器。Navidrome、Subsonic、Audio Station、Emby 和 Jellyfin 使用本项目的服务器配置。上述自建平台均需要用户自己的服务才能实测。','',
  '## 15 类音源能力','')
let count=0
for (const [name,type] of links) {
  const [label,note,code] = cases[name]
  const all = methods.get(type)
  assert(all?.length,type)
  count+=all.length
  const active=anchors.find(a=>a.name===name)?.methods||[]
  for(const method of active) assert(all.some(x=>x.startsWith(method+'(')||x.startsWith(method+'?(')),method)
  output.push('### '+label+' · '+link(name+'@1',upstream+'docs/folium/api.md#'+type.toLowerCase()),'',
    note+' '+link('查看实现','../'+code),'','上游成员共 '+all.length+' 项。'+all.map(m=>'`'+m+'`').join('、')+'。','')
  if(active.length)output.push('汽水适配器已对接 '+active.join('、')+'。','')
}
output.push('## 其他扩展接口','',
  '音源之外还核对了宿主容器、事件、播放服务、均衡器、渲染质量、视觉调节及扩展注册。Anc 使用自己的播放器和配置管理，不支持直接装入任意 Folium 扩展。','',
  '| 文档章节 | 定义数量 |','|---|---:|',...topics.map(t=>'| '+t.topic+' | '+t.sections.length+' |'),'',
  '参见'+link('对应版本的接口索引',version+'-接口索引.json')+'。音源能力共有 '+count+' 个成员，包含可选属性及不同接口中的同名方法。','')
writeFileSync('docs/'+version+'-接口对照.md',output.join('\n'))
writeFileSync('docs/'+version+'-接口索引.json',JSON.stringify({version:'0.8.4',sources,anchors,topics},null,2)+'\n')
console.log({sources:sources.length,capabilities:links.size,members:count,sections:methods.size,soda:anchors.flatMap(a=>a.methods).length})
