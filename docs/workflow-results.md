# Workflow results and control metadata

`runWorkflow<Input, Output>()` returns the native business output. It preserves false, zero, null, strings and objects, including objects whose own fields are named `result` or `completion`.

Use `runWorkflowWithMetadata<Input, Output>()` when the application needs the run ID, Loop input requests, client actions, delivery warnings or analytics:

```ts
const response = await client.runWorkflowWithMetadata<Input, Output>('support', input)
render(response.result)
if (response.completion?.outcome === 'input_needed') {
  // The outgoing result contains the request for the user.
  showInputRequest(response.result)
}
```

Both methods request the explicit server envelope with `analytics=1`. `runWorkflow()` returns its `result`; `runWorkflowWithMetadata()` returns the envelope. This avoids guessing whether an arbitrary business object is an envelope.

Input-needed completion is successful termination, not an error or a paused worker. Start another ordinary workflow invocation with the reply and relevant context. The SDK does not automatically restart a run.

Client invocations are requests for the application to handle, not proof that an action executed. Deduplicate by `invocationId`. Delivery warnings do not invalidate the recorded invocation. The SDK preserves requests and warnings and never executes client actions automatically. Compacted invocation IDs refer to authorized run history.

## Framework clients

- React: `useJixiWorkflow()` retains native business output in `data` and exposes the envelope in `metadata`. A new run or reset clears metadata. Cancellation and unmount prevent late responses from replacing current state.
- Vue: `useWorkflow<Output>({workflowName: 'support', input})` exposes the envelope in `data.value`; business output is `data.value.result`.
- Svelte: assign a `runWorkflowWithMetadata()` response to `workflowStore<Output>().state` as its `data` field; the derived `data` store retains the envelope.
- Node: `JixiNodeClient` inherits both methods from the core client.

## Streaming

Workflow events include `tool_activity` and `client_tool_invocation`. Exported payload types describe tool activity, sources with Loop occurrence/iteration identities, client invocations, progress messages and terminal completion metadata.

A `workflow_completed` event can include `completion.outcome: 'input_needed'` and its outgoing `result`; transport completion alone does not mean the user's goal is resolved. Preserve the result and completion separately. `responseMessageId` identifies a fully delivered streamed response for deduplication; its absence does not establish that the full result was delivered.

Existing event iterators and React hooks retain these events. Subscribe with `useJixiEventStream(workflowName, 'client_tool_invocation')` to observe that event type, or inspect the accumulated event stream. The SDK never treats an event as authorization to execute a client action.
