// Only the fixture window has its frame rate changed. The player and OS are untouched.
export async function testBudget({usePlayer,settle}) {
  const state = () => usePlayer.getState()
  const status = () => document.querySelector('.imm')?.dataset
  const surface = () => status()?.style === 'rings'
    ? document.querySelector('.imm-52hz canvas')
    : document.querySelector('.anc-original-stage')?.shadowRoot?.querySelector('canvas')
  const check = async (tag, expected) => {
    const canvas = surface()
    const d = status()
    const issues = []
    if (Number(d.qualityLevel) !== expected) issues.push('unexpected quality')
    if ((expected === 0 || expected === 1) && canvas?.width < innerWidth * 1.49) issues.push('below requested quality')
    if (expected === 2 && canvas?.width !== innerWidth) issues.push('not at native scale')
    if (expected === 3 && Math.abs(canvas?.width - innerWidth * .75) > 1) issues.push('not at 75%')
    if (document.hidden || !canvas) issues.push('not visible')
    if (document.querySelector('.anc-stage-arriving')) issues.push('first frame not announced')
    if (state().immersiveText.renderScale !== 'hd') issues.push('modified preference')
    await window.fixture.frame('budget-'+tag,{level:d.qualityLevel,scale:d.qualityScale, fps:d.qualityFps, canvas:[canvas?.width,canvas?.height], issues})
  }
  const wait = async (expected,ms) => {
    const start=performance.now()
    while(Number(status()?.qualityLevel)!==expected && performance.now()-start < ms) await settle(100)
    await settle(400)
  }
  const start = performance.now()
  const loading = () => document.querySelector('.anc-stage-arriving')
  const drawn = () => surface()?.width > 0
  await settle(100)
  if (status()?.style !== 'rings' && !drawn() && !loading()?.textContent) throw Error('first frame has no lyric')
  while ((!drawn() || loading()) && performance.now()-start < 30000) await settle(100)
  await settle(750)
  await check('initial',0)
  await window.fixture.rate(24)
  await wait(1,7000)
  await check('detail',1)
  await wait(2,6700)
  await check('native',2)
  await wait(3,7500)
  await check('economy',3)
  state().setImmersiveText({autoQuality:false})
  await settle(700)
  await check('fixed',0)
  state().setImmersiveText({autoQuality:true})
  await wait(1,7300)
  await check('enabled',1)
  await window.fixture.rate(60)
  await wait(0,22000)
  await check('recovered',0)
}
