import {get} from 'svelte/store'
import {expect, it} from 'vitest'
import {workflowStore} from '../workflowStore'
it('retains the full core response in the workflow store', () => {
  const response = {result: false, runId: 'run', completion: {outcome: 'input_needed' as const, actionId: 'loop', iterationPath: []}}
  const workflow = workflowStore<boolean>()
  workflow.state.set({data: response, loading: false, error: null})
  expect(get(workflow.data)).toEqual(response)
})
