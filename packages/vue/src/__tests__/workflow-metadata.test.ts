import {expect, it, vi} from 'vitest'
import {useWorkflow} from '../useWorkflow'
const {runWorkflowWithMetadata} = vi.hoisted(() => ({runWorkflowWithMetadata: vi.fn()}))
vi.mock('../provide', () => ({injectJixi: () => ({runWorkflowWithMetadata})}))
it('uses the core metadata API and retains completion and delivery warnings', async () => {
  const response = {result: false, runId: 'run', completion: {outcome: 'input_needed', actionId: 'loop', iterationPath: []}, warnings: [{code: 'CLIENT_TOOL_LIVE_DELIVERY_FAILED', invocationId: 'one', message: 'Delivery failed'}]}
  runWorkflowWithMetadata.mockResolvedValue(response)
  const workflow = useWorkflow<boolean>({workflowName: 'work', input: {customer: 1}, options: {draft: true}})
  await workflow.run()
  expect(workflow.data.value).toEqual(response)
  expect(workflow.error.value).toBeNull()
  expect(runWorkflowWithMetadata).toHaveBeenCalledTimes(1)
  expect(runWorkflowWithMetadata).toHaveBeenCalledWith('work', {customer: 1}, {draft: true})
})
