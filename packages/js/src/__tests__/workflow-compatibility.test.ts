import {afterEach, describe, expect, it, vi} from 'vitest'
import {JixiClient} from '../client'
import {createJixiStream} from '../stream'
import type {ClientToolInvocation, ClientToolInvocationData, ToolActivityData, WorkflowCompletedData, WorkflowResponse, WorkflowRunEvent} from '../types'

const completion = {outcome: 'input_needed' as const, actionId: 'loop', iterationPath: [{actionId: 'loop', iteration: 2}]}
const invocation: ClientToolInvocation = {invocationId: 'action-1', toolCallId: 'call', integrationId: 'browser', toolName: 'show', arguments: {id: 1}, workflowId: 'workflow', runId: 'run', stepId: 'step'}
const metadata = {runId: 'run', completion, clientToolInvocations: [invocation], clientToolInvocationIds: ['retained-id'], warnings: [{code: 'CLIENT_TOOL_LIVE_DELIVERY_FAILED' as const, invocationId: 'action-1', message: 'Delivery unavailable'}]}
const client = () => new JixiClient({baseUrl: 'https://example.test', apiKey: 'test'})
function respond(body: unknown) {
  const fetch = vi.fn().mockImplementation(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), {headers: {'Content-Type': 'application/json'}}))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('workflow response compatibility', () => {
  it.each([false, 0, null, 'Which customer?', {result: 'business field', completion: 'business field'}])('keeps native business output %j separate from metadata', async result => {
    const fetch = respond({result, ...metadata})
    expect(await client().runWorkflow('work', {})).toEqual(result)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('analytics')).toBe('1')
  })
  it('returns the full envelope without executing or retrying client actions', async () => {
    const expected: WorkflowResponse<string> = {result: 'Which customer?', ...metadata}
    const fetch = respond(expected)
    expect(await client().runWorkflowWithMetadata<{}, string>('work', {})).toEqual(expected)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('passes tool activity, client actions and input-needed terminal events through SSE intact', async () => {
    const activity: ToolActivityData = {version: 1, source: {runId: 'child', workflowId: 'child-workflow', actionId: 'step', occurrenceId: 'occurrence-2', iterationPath: completion.iterationPath}, tool: {name: 'show'}, state: 'started'}
    const action: ClientToolInvocationData = {invocation}
    const terminal: WorkflowCompletedData = {result: 'Which customer?', ...metadata, responseMessageId: 'response-id'}
    const events: WorkflowRunEvent[] = [
      {type: 'tool_activity', runId: 'run', seq: 1, timestamp: 'now', data: {...activity}},
      {type: 'client_tool_invocation', runId: 'run', seq: 2, timestamp: 'now', data: {...action}},
      {type: 'workflow_completed', runId: 'run', seq: 3, timestamp: 'now', data: {...terminal}},
    ]
    const body = new ReadableStream({start(controller) {controller.enqueue(new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''))); controller.close()}})
    const received = []
    for await (const event of createJixiStream('run', new Response(body))) received.push(event)
    expect(received).toEqual(events)
  })
})
