import { test } from 'node:test'
import assert from 'node:assert/strict'
import { poolStats, requestCover } from '../src/renderer/src/coverPool.ts'

test('封面池最多六路，当前曲目优先，移出视口可撤回，清理不会重复扣减', () => {
  const calls = []
  const req = (name, top=false) => requestCover(() => calls.push(name), top)
  const first = Array.from({length:6},(_,i)=>req(i))
  const cancel = req('gone')
  const end = req('queue')
  const urgent = req('current',true)
  assert.deepEqual(poolStats(), { active:6, waiting:3 })
  cancel()
  cancel()
  assert.deepEqual(poolStats(), { active:6, waiting:2 })
  first[2]()
  first[2]()
  assert.deepEqual(calls,[0,1,2,3,4,5,'current'])
  urgent()
  assert.deepEqual(calls,[0,1,2,3,4,5,'current','queue'])
  assert.deepEqual(poolStats(), { active:6, waiting:0 })
  end()
  for(const close of first) close()
  assert.deepEqual(poolStats(),{active:0,waiting:0})
})
