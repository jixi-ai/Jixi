import React from 'react'
import {act, renderHook} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {JixiProvider} from '../context'
import {useJixiWorkflow} from '../use-jixi-workflow'
const completion = {outcome: 'input_needed', actionId: 'loop', iterationPath: [{actionId: 'loop', iteration: 2}]}
afterEach(() => vi.unstubAllGlobals())
it('exposes completion and client warnings alongside native business data, and resets them', async () => {
  const response = {result: 'Which customer?', runId: 'run', completion, clientToolInvocations: [], warnings: [{code: 'CLIENT_TOOL_LIVE_DELIVERY_FAILED', invocationId: 'one', message: 'Delivery failed'}]}
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(response)))
  vi.stubGlobal('fetch', fetch)
  const wrapper = ({children}: {children: React.ReactNode}) => <JixiProvider apiKey="test">{children}</JixiProvider>
  const {result} = renderHook(() => useJixiWorkflow<{}, string>('work'), {wrapper})
  await act(async () => {await result.current.run({})})
  expect(result.current.data).toBe('Which customer?')
  expect(result.current.metadata).toEqual(response)
  expect(fetch).toHaveBeenCalledTimes(1)
  act(() => result.current.reset())
  expect(result.current.data).toBeNull()
  expect(result.current.metadata).toBeNull()
})
