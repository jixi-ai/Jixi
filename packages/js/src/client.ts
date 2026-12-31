import { TokenManager } from './token-manager'
import { _request } from './request'
import { createEventStream, createJixiStream, type EventStreamOptions } from './stream'
import { JixiError } from './errors'
import { AudioStream } from './audio-stream'
import { AudioHttpStream } from './audio-http-stream'
import type {
  JixiClientConfig,
  RunWorkflowOptions,
  WorkflowResponse,
  AudioStreamOptions,
  AudioStreamEvent,
  CreateFileInput,
  FileCustomMetadata,
  FileChunkQuery,
  FileChunkSeekQuery,
  FileDownloadUrlOptions,
  FileFrameUrlOptions,
  FindFilesInput,
  FileIngestWaitOptions,
  FileMetadataPatch,
  JixiFile,
  JixiFileChunk,
  JixiFileIngestEvent,
  ListFilesOptions,
  MoveFileInput,
  PaginatedFilesResponse,
  PaginatedListFilesOptions,
  SearchFilesInput,
  UpdateFileInput,
  UploadFileOptions,
  WriteFileAtPathInput,
  WriteFileInput,
} from './types'
import type { JixiStream } from './stream'

export interface AudioSessionEventStream extends AsyncIterable<AudioStreamEvent> {
  readonly sessionId: string
  cancel(): void
}

export interface FileEventStream extends AsyncIterable<JixiFileIngestEvent> {
  cancel(): void
}

export interface SdkFilesClient {
  list(): Promise<JixiFile[]>
  list(options: PaginatedListFilesOptions): Promise<PaginatedFilesResponse>
  list(options?: ListFilesOptions): Promise<JixiFile[] | PaginatedFilesResponse>
  get(fileId: string): Promise<JixiFile>
  upload(file: Blob, options: UploadFileOptions & { path: string }): Promise<JixiFile>
  write(input: WriteFileAtPathInput): Promise<JixiFile>
  search<T = unknown>(input: SearchFilesInput): Promise<T>
  find(input: FindFilesInput): Promise<PaginatedFilesResponse>
  updateMetadata(fileId: string, patch: FileMetadataPatch): Promise<JixiFile>
  setMetadata(fileId: string, metadata: FileCustomMetadata): Promise<JixiFile>
  unsetMetadata(fileId: string, keys: string[]): Promise<JixiFile>
}

type AudioSessionResponse = {
  sessionId: string
  fileId: string
  ingestUrl: string
  finalizeUrl: string
  eventsUrl: string
}

export class JixiClient {
  private readonly tokenManager: TokenManager
  private readonly config: JixiClientConfig
  readonly files: SdkFilesClient

  constructor(config: JixiClientConfig = {}) {
    if (!config.apiKey && !config.sessionTokenProvider) {
      throw new TypeError(
        'JixiClient requires apiKey or sessionTokenProvider. Use @jixi/node to mint browser session tokens, or set JIXI_API_KEY for server-side usage.',
      )
    }
    this.config = { ...config, baseUrl: config.baseUrl ?? 'https://api.jixi.ai' }
    this.tokenManager = new TokenManager(this.config)
    this.files = this._createFilesClient()
  }

  async runWorkflow<TIn, TOut>(
    workflowName: string,
    input: TIn,
    options?: RunWorkflowOptions
  ): Promise<TOut> {
    return (await this.runWorkflowWithMetadata<TIn, TOut>(workflowName, input, options)).result
  }

  /** Keep completion, client-action requests and delivery warnings alongside business data. */
  async runWorkflowWithMetadata<TIn, TOut>(
    workflowName: string,
    input: TIn,
    options?: RunWorkflowOptions,
  ): Promise<WorkflowResponse<TOut>> {
    let token = await this.tokenManager.getToken()
    // Request an explicit envelope so business objects containing `result` stay unambiguous.
    const requestUrl = new URL(this._buildUrl(`/wf/${workflowName}`, options))
    requestUrl.searchParams.set('analytics', '1')
    const url = requestUrl.toString()
    const body = JSON.stringify(input)

    try {
      return await _request<WorkflowResponse<TOut>>(url, { method: 'POST', body }, {
        workflowName,
        timeoutMs: this.config.timeoutMs ?? 30_000,
        externalSignal: options?.signal,
        token,
      })
    } catch (err) {
      if (err instanceof JixiError && err.code === 'auth_failed') {
        this.tokenManager.invalidate()
        token = await this.tokenManager.getToken()
        return _request<WorkflowResponse<TOut>>(url, { method: 'POST', body }, {
          workflowName,
          timeoutMs: this.config.timeoutMs ?? 30_000,
          externalSignal: options?.signal,
          token,
        })
      }
      throw err
    }
  }

  async runWorkflowStream<TIn>(
    workflowName: string,
    input: TIn,
    options?: RunWorkflowOptions
  ): Promise<JixiStream> {
    let token = await this.tokenManager.getToken()
    const streamUrl = this._buildUrl(`/wf/${workflowName}/stream`, options)
    const body = JSON.stringify(input)

    let runId: string
    try {
      const result = await _request<{ runId: string }>(streamUrl, { method: 'POST', body }, {
        workflowName,
        timeoutMs: this.config.timeoutMs ?? 30_000,
        externalSignal: options?.signal,
        token,
      })
      runId = result.runId
    } catch (err) {
      if (err instanceof JixiError && err.code === 'auth_failed') {
        this.tokenManager.invalidate()
        token = await this.tokenManager.getToken()
        const result = await _request<{ runId: string }>(streamUrl, { method: 'POST', body }, {
          workflowName,
          timeoutMs: this.config.timeoutMs ?? 30_000,
          externalSignal: options?.signal,
          token,
        })
        runId = result.runId
      } else {
        throw err
      }
    }

    return this._getWorkflowRunEventsWithToken(workflowName, runId, token, options)
  }

  async getWorkflowRunEvents(
    workflowName: string,
    runId: string,
    options?: RunWorkflowOptions & EventStreamOptions,
  ): Promise<JixiStream> {
    const token = await this.tokenManager.getToken()
    return this._getWorkflowRunEventsWithToken(workflowName, runId, token, options)
  }

  async startAudioStream(appId: string, options?: AudioStreamOptions & { transport?: 'websocket' }): Promise<AudioStream>
  async startAudioStream(appId: string, options: AudioStreamOptions & { transport: 'http' }): Promise<AudioHttpStream>
  async startAudioStream(appId: string, options: AudioStreamOptions & { transport: 'auto' }): Promise<AudioStream | AudioHttpStream>
  async startAudioStream(appId: string, options?: AudioStreamOptions): Promise<AudioStream | AudioHttpStream>
  async startAudioStream(appId: string, options?: AudioStreamOptions): Promise<AudioStream | AudioHttpStream> {
    const transport = options?.transport ?? 'websocket'
    if (transport === 'http') return this.startAudioStreamHttp(appId, options)

    try {
      return await this._startAudioStreamWebSocket(appId, options)
    } catch (err) {
      if (transport !== 'auto') throw err
      return this.startAudioStreamHttp(appId, options)
    }
  }

  async startAudioStreamHttp(
    appId: string,
    options?: AudioStreamOptions & EventStreamOptions,
  ): Promise<AudioHttpStream> {
    const token = await this.tokenManager.getToken()
    const {
      transport: _transport,
      signal: _signal,
      dedupe: _dedupe,
      lastSeenSeq: _lastSeenSeq,
      ...sessionOptions
    } = options ?? {}
    const session = await _request<AudioSessionResponse>(
      `${this._baseUrl()}/applications/${appId}/aiStream/audio/sessions`,
      { method: 'POST', body: JSON.stringify(sessionOptions) },
      {
        workflowName: `audio:${appId}`,
        timeoutMs: this.config.timeoutMs ?? 30_000,
        externalSignal: options?.signal,
        token,
      },
    )

    const response = await this._fetchEventStream(
      this._absoluteUrl(session.eventsUrl),
      token,
      options?.signal,
      { workflowName: `audio:${appId}`, sessionId: session.sessionId },
    )

    return new AudioHttpStream(
      {
        appId,
        baseUrl: this._baseUrl(),
        getToken: () => this.tokenManager.getToken(),
        invalidateToken: () => this.tokenManager.invalidate(),
        timeoutMs: this.config.timeoutMs ?? 30_000,
        signal: options?.signal,
        ...session,
      },
      response,
      options,
    )
  }

  async getAudioSessionEvents(
    appId: string,
    sessionId: string,
    options?: Pick<AudioStreamOptions, 'signal'> & EventStreamOptions,
  ): Promise<AudioSessionEventStream> {
    const token = await this.tokenManager.getToken()
    const response = await this._fetchEventStream(
      `${this._baseUrl()}/applications/${appId}/aiStream/audio/sessions/${sessionId}/events`,
      token,
      options?.signal,
      { workflowName: `audio:${appId}`, sessionId },
    )
    const events = createEventStream<AudioStreamEvent>(response, options)

    return {
      sessionId,
      cancel: () => events.cancel(),
      [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
    }
  }

  async listFiles(appId: string): Promise<JixiFile[]>
  async listFiles(
    appId: string,
    options: PaginatedListFilesOptions,
  ): Promise<PaginatedFilesResponse>
  async listFiles(
    appId: string,
    options?: ListFilesOptions,
  ): Promise<JixiFile[] | PaginatedFilesResponse>
  async listFiles(
    appId: string,
    options?: ListFilesOptions,
  ): Promise<JixiFile[] | PaginatedFilesResponse> {
    return this._requestJson(`/applications/${appId}/aiFiles${listFilesQueryString(options)}`, {
      method: 'GET',
    }, `files:${appId}`)
  }

  async getFile(appId: string, fileId: string): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}`, {
      method: 'GET',
    }, `file:${fileId}`)
  }

  async getFileHierarchy<T = unknown>(appId: string): Promise<T> {
    return this._requestJson(`/applications/${appId}/aiFiles/hierarchy`, {
      method: 'GET',
    }, `files:${appId}:hierarchy`)
  }

  async getFileChildren(appId: string, folderId: string): Promise<JixiFile[]>
  async getFileChildren(
    appId: string,
    folderId: string,
    options: PaginatedListFilesOptions,
  ): Promise<PaginatedFilesResponse>
  async getFileChildren(
    appId: string,
    folderId: string,
    options?: ListFilesOptions,
  ): Promise<JixiFile[] | PaginatedFilesResponse>
  async getFileChildren(
    appId: string,
    folderId: string,
    options?: ListFilesOptions,
  ): Promise<JixiFile[] | PaginatedFilesResponse> {
    return this._requestJson(`/applications/${appId}/aiFiles/children/${folderId}${listFilesQueryString(options)}`, {
      method: 'GET',
    }, `files:${appId}:children`)
  }

  async createFile(appId: string, input: CreateFileInput): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, `files:${appId}:create`)
  }

  async writeFile(appId: string, input: WriteFileInput): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles/write`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, `files:${appId}:write`)
  }

  async uploadFile(
    appId: string,
    fileId: string,
    file: Blob,
    options?: UploadFileOptions,
  ): Promise<JixiFile> {
    if (shouldUseMultipartUpload(file, options)) {
      return this._uploadFileMultipart(appId, fileId, file, 'upload', options)
    }
    const form = new FormData()
    form.append('file', file, options?.filename ?? inferBlobName(file))
    if (options?.metadata) form.append('metadata', JSON.stringify(options.metadata))
    const uploaded = await this._requestRawJson<JixiFile>(`/applications/${appId}/aiFiles/${fileId}/upload`, {
      method: 'POST',
      body: form,
    }, `files:${appId}:upload`)
    return this._maybeWaitForFileIngest(appId, fileId, uploaded, options)
  }

  async uploadFileData(
    appId: string,
    fileId: string,
    fileData: string,
    options?: FileIngestWaitOptions,
  ): Promise<JixiFile> {
    const uploaded = await this._requestJson<JixiFile>(`/applications/${appId}/aiFiles/${fileId}/uploadFileData`, {
      method: 'POST',
      body: JSON.stringify({ fileData }),
    }, `files:${appId}:uploadData`)
    return this._maybeWaitForFileIngest(appId, fileId, uploaded, options)
  }

  async replaceFileContent(
    appId: string,
    fileId: string,
    file: Blob,
    options?: UploadFileOptions,
  ): Promise<JixiFile> {
    if (shouldUseMultipartUpload(file, options)) {
      return this._uploadFileMultipart(appId, fileId, file, 'replace', options)
    }
    const form = new FormData()
    form.append('file', file, options?.filename ?? inferBlobName(file))
    if (options?.metadata) form.append('metadata', JSON.stringify(options.metadata))
    const replaced = await this._requestRawJson<JixiFile>(`/applications/${appId}/aiFiles/${fileId}/replaceContent`, {
      method: 'POST',
      body: form,
    }, `files:${appId}:replace`)
    return this._maybeWaitForFileIngest(appId, fileId, replaced, options)
  }

  async replaceFileContentData(
    appId: string,
    fileId: string,
    fileData: string,
    options?: FileIngestWaitOptions,
  ): Promise<JixiFile> {
    const replaced = await this._requestJson<JixiFile>(`/applications/${appId}/aiFiles/${fileId}/replaceContentData`, {
      method: 'POST',
      body: JSON.stringify({ fileData }),
    }, `files:${appId}:replaceData`)
    return this._maybeWaitForFileIngest(appId, fileId, replaced, options)
  }

  async updateFile(appId: string, fileId: string, input: UpdateFileInput): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }, `file:${fileId}:update`)
  }

  async updateFileMetadata(appId: string, fileId: string, patch: FileMetadataPatch): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/metadata`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }, `file:${fileId}:metadata`)
  }

  async searchFiles<T = unknown>(appId: string, input: SearchFilesInput): Promise<T> {
    return this._requestJson(`/applications/${appId}/search`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, `files:${appId}:search`)
  }

  async findFiles(appId: string, input: FindFilesInput): Promise<PaginatedFilesResponse> {
    return this._requestJson(`/applications/${appId}/aiFiles/find`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, `files:${appId}:find`)
  }

  async moveFile(appId: string, fileId: string, input: MoveFileInput = {}): Promise<JixiFile> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/move`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, `file:${fileId}:move`)
  }

  async deleteFile(appId: string, fileId: string): Promise<unknown> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}`, {
      method: 'DELETE',
    }, `file:${fileId}:delete`)
  }

  async getFileDownloadUrl(
    appId: string,
    fileId: string,
    options?: FileDownloadUrlOptions,
  ): Promise<unknown> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/downloadUrl`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }, `file:${fileId}:downloadUrl`)
  }

  async getFileFrameUrl(
    appId: string,
    fileId: string,
    chunkId: string,
    options?: FileFrameUrlOptions,
  ): Promise<unknown> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/chunks/${chunkId}/frameUrl`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }, `file:${fileId}:frameUrl`)
  }

  async getFileChunkCount(appId: string, fileId: string): Promise<unknown> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/chunks/count`, {
      method: 'GET',
    }, `file:${fileId}:chunkCount`)
  }

  async getFileChunkPages(
    appId: string,
    fileId: string,
    options?: Pick<FileChunkQuery, 'perPage'>,
  ): Promise<unknown> {
    const query = new URLSearchParams()
    if (options?.perPage) query.set('perPage', String(options.perPage))
    return this._requestJson(
      `/applications/${appId}/aiFiles/${fileId}/chunks/pages${queryString(query)}`,
      { method: 'GET' },
      `file:${fileId}:chunkPages`,
    )
  }

  async listFileChunks(
    appId: string,
    fileId: string,
    options?: FileChunkQuery,
  ): Promise<JixiFileChunk[]> {
    const query = new URLSearchParams()
    if (options?.page) query.set('page', String(options.page))
    if (options?.perPage) query.set('perPage', String(options.perPage))
    return this._requestJson(
      `/applications/${appId}/aiFiles/${fileId}/chunks${queryString(query)}`,
      { method: 'GET' },
      `file:${fileId}:chunks`,
    )
  }

  async seekFileChunks(
    appId: string,
    fileId: string,
    options?: FileChunkSeekQuery,
  ): Promise<JixiFileChunk[]> {
    const query = new URLSearchParams()
    if (options?.limit) query.set('limit', String(options.limit))
    if (options?.afterSeq !== undefined) query.set('afterSeq', String(options.afterSeq))
    if (options?.afterId) query.set('afterId', options.afterId)
    return this._requestJson(
      `/applications/${appId}/aiFiles/${fileId}/chunks/seek${queryString(query)}`,
      { method: 'GET' },
      `file:${fileId}:chunkSeek`,
    )
  }

  async listAllFileChunks(appId: string, fileId: string): Promise<JixiFileChunk[]> {
    return this._requestJson(`/applications/${appId}/aiFiles/${fileId}/chunks/all`, {
      method: 'GET',
    }, `file:${fileId}:chunksAll`)
  }

  async getFileEvents(
    appId: string,
    options?: Pick<AudioStreamOptions, 'signal'> & EventStreamOptions,
  ): Promise<FileEventStream> {
    const token = await this.tokenManager.getToken()
    const response = await this._fetchEventStream(
      `${this._baseUrl()}/applications/${appId}/aiFiles/events/stream`,
      token,
      options?.signal,
      { workflowName: `files:${appId}` },
    )
    const events = createEventStream<JixiFileIngestEvent>(response, options)
    return {
      cancel: () => events.cancel(),
      [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
    }
  }

  private _createFilesClient(): SdkFilesClient {
    const list = ((options?: ListFilesOptions) =>
      this.listSdkFiles(options)) as SdkFilesClient['list']
    return {
      list,
      get: (fileId) => this.getSdkFile(fileId),
      upload: (file, options) => this.uploadFileAtPath(file, options),
      write: (input) => this.writeFileAtPath(input),
      search: (input) => this.searchSdkFiles(input),
      find: (input) => this.findSdkFiles(input),
      updateMetadata: (fileId, patch) => this.updateSdkFileMetadata(fileId, patch),
      setMetadata: (fileId, metadata) => this.updateSdkFileMetadata(fileId, { set: metadata }),
      unsetMetadata: (fileId, keys) => this.updateSdkFileMetadata(fileId, { unset: keys }),
    }
  }

  async listSdkFiles(): Promise<JixiFile[]>
  async listSdkFiles(
    options: PaginatedListFilesOptions,
  ): Promise<PaginatedFilesResponse>
  async listSdkFiles(options?: ListFilesOptions): Promise<JixiFile[] | PaginatedFilesResponse>
  async listSdkFiles(options?: ListFilesOptions): Promise<JixiFile[] | PaginatedFilesResponse> {
    return this._requestJson(`/sdk/files${listFilesQueryString(options)}`, {
      method: 'GET',
    }, 'files:sdk')
  }

  async getSdkFile(fileId: string): Promise<JixiFile> {
    return this._requestJson(`/sdk/files/${fileId}`, {
      method: 'GET',
    }, `files:sdk:${fileId}`)
  }

  async uploadFileAtPath(
    file: Blob,
    options: UploadFileOptions & { path: string },
  ): Promise<JixiFile> {
    if (shouldUseMultipartUpload(file, options)) {
      return this._uploadFileAtPathMultipart(file, options)
    }
    const form = new FormData()
    form.append('file', file, options.filename ?? inferBlobName(file))
    form.append('path', options.path)
    if (options.allowOverwrite !== undefined) form.append('allowOverwrite', String(options.allowOverwrite))
    if (options.waitForIngest !== undefined) form.append('waitForIngest', String(options.waitForIngest))
    if (options.metadata) form.append('metadata', JSON.stringify(options.metadata))
    return this._requestRawJson<JixiFile>('/sdk/files/upload', {
      method: 'POST',
      body: form,
    }, 'files:sdk:upload')
  }

  async writeFileAtPath(input: WriteFileAtPathInput): Promise<JixiFile> {
    return this._requestJson('/sdk/files/write', {
      method: 'POST',
      body: JSON.stringify(input),
    }, 'files:sdk:write')
  }

  async searchSdkFiles<T = unknown>(input: SearchFilesInput): Promise<T> {
    return this._requestJson('/sdk/files/search', {
      method: 'POST',
      body: JSON.stringify(input),
    }, 'files:sdk:search')
  }

  async findSdkFiles(input: FindFilesInput): Promise<PaginatedFilesResponse> {
    return this._requestJson('/sdk/files/find', {
      method: 'POST',
      body: JSON.stringify(input),
    }, 'files:sdk:find')
  }

  async updateSdkFileMetadata(fileId: string, patch: FileMetadataPatch): Promise<JixiFile> {
    return this._requestJson(`/sdk/files/${fileId}/metadata`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }, `files:sdk:${fileId}:metadata`)
  }

  private async _startAudioStreamWebSocket(appId: string, options?: AudioStreamOptions): Promise<AudioStream> {
    if (typeof WebSocket === 'undefined') {
      throw new JixiError(
        'WebSocket is not available. Audio streaming requires a WebSocket-capable environment.',
        'unknown',
      )
    }

    const token = await this.tokenManager.getToken()
    const wsUrl = this._buildWsUrl(`/applications/${appId}/aiStream/audio`, token)

    return new Promise<AudioStream>((resolve, reject) => {
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      const stream = new AudioStream(ws)
      let settled = false

      const settle = (fn: () => void) => {
        if (settled) return
        settled = true
        fn()
      }

      ws.onopen = () => {
        const { transport: _transport, signal: _signal, ...startOptions } = options ?? {}
        ws.send(JSON.stringify({ type: 'start', ...startOptions }))
      }

      ws.onmessage = (ev: MessageEvent) => {
        if (typeof ev.data !== 'string') return
        let event: AudioStreamEvent
        try {
          event = JSON.parse(ev.data) as AudioStreamEvent
        } catch {
          return
        }

        stream._push(event)

        if (!settled) {
          if (event.type === 'session_started') {
            stream.sessionId = event.sessionId
            stream.fileId = (event.data as { fileId: string }).fileId
            settle(() => resolve(stream))
          } else if (event.type === 'session_failed') {
            settle(() =>
              reject(
                new JixiError(
                  ((event.data as { error?: string }).error) ?? 'session_failed',
                  'server_error',
                ),
              ),
            )
          }
        }
      }

      ws.onclose = (ev: CloseEvent) => {
        if (!settled) {
          const code = ev.code === 4001 ? 'auth_failed' : 'stream_interrupted'
          settle(() =>
            reject(new JixiError(`WebSocket closed before session started (${ev.code})`, code)),
          )
        }
        stream._done()
      }

      ws.onerror = () => {
        // onerror is always followed by onclose in browsers; _done() called there
        if (!settled) {
          settle(() =>
            reject(new JixiError('WebSocket connection error', 'stream_interrupted')),
          )
        }
      }
    })
  }

  private _buildUrl(path: string, options?: RunWorkflowOptions): string {
    const url = new URL(`${this._baseUrl()}${path}`)
    if (options?.environment) url.searchParams.set('environment', options.environment)
    if (options?.versionId) url.searchParams.set('versionId', options.versionId)
    if (options?.draft) url.searchParams.set('draft', 'true')
    if (options?.force) url.searchParams.set('force', 'true')
    return url.toString()
  }

  private _buildWsUrl(path: string, token: string): string {
    const base = this._baseUrl()
      .replace(/^https:\/\//, 'wss://')
      .replace(/^http:\/\//, 'ws://')
    const url = new URL(`${base}${path}`)
    url.searchParams.set('token', token)
    return url.toString()
  }

  private _baseUrl(): string {
    return this.config.baseUrl!.replace(/\/$/, '')
  }

  private async _getWorkflowRunEventsWithToken(
    workflowName: string,
    runId: string,
    token: string,
    options?: RunWorkflowOptions & EventStreamOptions,
  ): Promise<JixiStream> {
    const response = await this._fetchEventStream(
      `${this._baseUrl()}/wf/${workflowName}/runs/${runId}/events`,
      token,
      options?.signal,
      { workflowName, runId },
    )
    return createJixiStream(runId, response, options)
  }

  private async _fetchEventStream(
    url: string,
    token: string,
    signal: AbortSignal | undefined,
    context: { workflowName?: string; runId?: string; sessionId?: string },
  ): Promise<Response> {
    const response = await fetch(url, {
      headers: {
        'Accept': 'text/event-stream',
        'Authorization': `Bearer ${token}`,
      },
      signal,
    })

    if (!response.ok) {
      const code = response.status === 401 ? 'auth_failed'
        : response.status >= 500 ? 'server_error'
        : 'unknown'
      throw new JixiError(
        `Events request failed: ${response.status} ${response.statusText}`,
        code,
        { status: response.status, workflowName: context.workflowName, runId: context.runId },
      )
    }

    return response
  }

  private async _requestJson<T>(
    path: string,
    init: RequestInit,
    workflowName: string,
  ): Promise<T> {
    let token = await this.tokenManager.getToken()
    const url = `${this._baseUrl()}${path}`
    try {
      return await _request<T>(url, init, {
        workflowName,
        timeoutMs: this.config.timeoutMs ?? 30_000,
        token,
      })
    } catch (err) {
      if (err instanceof JixiError && err.code === 'auth_failed') {
        this.tokenManager.invalidate()
        token = await this.tokenManager.getToken()
        return _request<T>(url, init, {
          workflowName,
          timeoutMs: this.config.timeoutMs ?? 30_000,
          token,
        })
      }
      throw err
    }
  }

  private async _uploadFileMultipart(
    appId: string,
    fileId: string,
    file: Blob,
    mode: 'upload' | 'replace',
    options?: UploadFileOptions,
  ): Promise<JixiFile> {
    const filename = options?.filename ?? inferBlobName(file)
    let key = ''
    let uploadId = ''

    try {
      const start = await this._requestJson<{
        key: string
        uploadId: string
        partSize: number
      }>(
        `/applications/${appId}/aiFiles/${fileId}/uploads/multipart/start`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename,
            contentType: file.type || 'application/octet-stream',
            mode,
            metadata: options?.metadata,
          }),
        },
        `files:${appId}:multipartStart`,
      )

      key = start.key
      uploadId = start.uploadId
      const partSize = start.partSize
      const partCount = Math.ceil(file.size / partSize)
      const uploadedParts: Array<{ partNumber: number; etag: string }> = []
      const batchSize = 8

      for (let firstPart = 1; firstPart <= partCount; firstPart += batchSize) {
        const partNumbers = Array.from(
          { length: Math.min(batchSize, partCount - firstPart + 1) },
          (_, i) => firstPart + i,
        )
        const signed = await this._requestJson<{
          urls: Array<{ partNumber: number; url: string }>
        }>(
          `/applications/${appId}/aiFiles/${fileId}/uploads/multipart/part-urls`,
          {
            method: 'POST',
            body: JSON.stringify({ key, uploadId, partNumbers }),
          },
          `files:${appId}:multipartPartUrls`,
        )

        const batch = await Promise.all(
          signed.urls.map(async ({ partNumber, url }) => {
            const startByte = (partNumber - 1) * partSize
            const body = file.slice(startByte, Math.min(file.size, startByte + partSize))
            const response = await fetch(url, { method: 'PUT', body })
            if (!response.ok) {
              throw new JixiError(
                `Multipart upload part ${partNumber} failed: ${response.status} ${response.statusText}`,
                response.status >= 500 ? 'server_error' : 'unknown',
                { status: response.status, workflowName: `files:${appId}:multipartPart` },
              )
            }
            const etag = response.headers.get('ETag') ?? response.headers.get('etag')
            if (!etag) {
              throw new JixiError(
                `Multipart upload part ${partNumber} did not return an ETag`,
                'unknown',
                { workflowName: `files:${appId}:multipartPart` },
              )
            }
            return { partNumber, etag }
          }),
        )
        uploadedParts.push(...batch)
      }

      const completed = await this._requestJson<JixiFile>(
        `/applications/${appId}/aiFiles/${fileId}/uploads/multipart/complete`,
        {
          method: 'POST',
          body: JSON.stringify({
            key,
            uploadId,
            parts: uploadedParts.sort((a, b) => a.partNumber - b.partNumber),
            mode,
          }),
        },
        `files:${appId}:multipartComplete`,
      )
      return this._maybeWaitForFileIngest(appId, fileId, completed, options)
    } catch (err) {
      if (key && uploadId) {
        await this._requestJson(
          `/applications/${appId}/aiFiles/${fileId}/uploads/multipart`,
          {
            method: 'DELETE',
            body: JSON.stringify({ key, uploadId }),
          },
          `files:${appId}:multipartAbort`,
        ).catch(() => undefined)
      }
      throw err
    }
  }

  private async _uploadFileAtPathMultipart(
    file: Blob,
    options: UploadFileOptions & { path: string },
  ): Promise<JixiFile> {
    let fileId = ''
    let key = ''
    let uploadId = ''

    try {
      const start = await this._requestJson<{
        file: JixiFile
        key: string
        uploadId: string
        partSize: number
      }>(
        '/sdk/files/uploads/multipart/start',
        {
          method: 'POST',
          body: JSON.stringify({
            path: options.path,
            contentType: file.type || 'application/octet-stream',
            allowOverwrite: options.allowOverwrite,
            metadata: options.metadata,
          }),
        },
        'files:sdk:multipartStart',
      )

      fileId = String(start.file.id ?? start.file._id ?? '')
      key = start.key
      uploadId = start.uploadId
      const partSize = start.partSize
      const partCount = Math.ceil(file.size / partSize)
      const uploadedParts: Array<{ partNumber: number; etag: string }> = []
      const batchSize = 8

      for (let firstPart = 1; firstPart <= partCount; firstPart += batchSize) {
        const partNumbers = Array.from(
          { length: Math.min(batchSize, partCount - firstPart + 1) },
          (_, i) => firstPart + i,
        )
        const signed = await this._requestJson<{
          urls: Array<{ partNumber: number; url: string }>
        }>(
          `/sdk/files/${fileId}/uploads/multipart/part-urls`,
          {
            method: 'POST',
            body: JSON.stringify({ key, uploadId, partNumbers }),
          },
          'files:sdk:multipartPartUrls',
        )

        const batch = await Promise.all(
          signed.urls.map(async ({ partNumber, url }) => {
            const startByte = (partNumber - 1) * partSize
            const body = file.slice(startByte, Math.min(file.size, startByte + partSize))
            const response = await fetch(url, { method: 'PUT', body })
            if (!response.ok) {
              throw new JixiError(
                `Multipart upload part ${partNumber} failed: ${response.status} ${response.statusText}`,
                response.status >= 500 ? 'server_error' : 'unknown',
                { status: response.status, workflowName: 'files:sdk:multipartPart' },
              )
            }
            const etag = response.headers.get('ETag') ?? response.headers.get('etag')
            if (!etag) {
              throw new JixiError(
                `Multipart upload part ${partNumber} did not return an ETag`,
                'unknown',
                { workflowName: 'files:sdk:multipartPart' },
              )
            }
            return { partNumber, etag }
          }),
        )
        uploadedParts.push(...batch)
      }

      const completed = await this._requestJson<JixiFile>(
        `/sdk/files/${fileId}/uploads/multipart/complete`,
        {
          method: 'POST',
          body: JSON.stringify({
            key,
            uploadId,
            parts: uploadedParts.sort((a, b) => a.partNumber - b.partNumber),
          }),
        },
        'files:sdk:multipartComplete',
      )
      return this._maybeWaitForSdkFileIngest(fileId, completed, options)
    } catch (err) {
      if (fileId && key && uploadId) {
        await this._requestJson(
          `/sdk/files/${fileId}/uploads/multipart`,
          {
            method: 'DELETE',
            body: JSON.stringify({ key, uploadId }),
          },
          'files:sdk:multipartAbort',
        ).catch(() => undefined)
      }
      throw err
    }
  }

  private async _maybeWaitForSdkFileIngest(
    fileId: string,
    file: JixiFile,
    options?: FileIngestWaitOptions,
  ): Promise<JixiFile> {
    if (!options?.waitForIngest) return file
    if (file.status === 'Ready') return file
    if (file.status === 'Failed') {
      throw new JixiError('File ingestion failed', 'server_error', {
        workflowName: `files:sdk:${fileId}:waitForIngest`,
      })
    }

    const timeoutMs = Math.max(0, options.waitTimeoutMs ?? 5 * 60 * 1000)
    const pollIntervalMs = Math.max(1, options.waitPollIntervalMs ?? 2000)
    const deadline = Date.now() + timeoutMs

    while (Date.now() <= deadline) {
      await sleep(Math.min(pollIntervalMs, Math.max(0, deadline - Date.now())))
      const current = await this.getSdkFile(fileId)
      if (current.status === 'Ready') return current
      if (current.status === 'Failed') {
        throw new JixiError('File ingestion failed', 'server_error', {
          workflowName: `files:sdk:${fileId}:waitForIngest`,
        })
      }
    }

    throw new JixiError('File ingestion timed out', 'timeout', {
      workflowName: `files:sdk:${fileId}:waitForIngest`,
      durationMs: timeoutMs,
    })
  }

  private async _maybeWaitForFileIngest(
    appId: string,
    fileId: string,
    file: JixiFile,
    options?: FileIngestWaitOptions,
  ): Promise<JixiFile> {
    if (!options?.waitForIngest) return file
    if (file.status === 'Ready') return file
    if (file.status === 'Failed') {
      throw new JixiError('File ingestion failed', 'server_error', {
        workflowName: `file:${fileId}:waitForIngest`,
      })
    }

    const timeoutMs = Math.max(0, options.waitTimeoutMs ?? 5 * 60 * 1000)
    const pollIntervalMs = Math.max(1, options.waitPollIntervalMs ?? 2000)
    const deadline = Date.now() + timeoutMs

    while (Date.now() <= deadline) {
      await sleep(Math.min(pollIntervalMs, Math.max(0, deadline - Date.now())))
      const current = await this.getFile(appId, fileId)
      if (current.status === 'Ready') return current
      if (current.status === 'Failed') {
        throw new JixiError('File ingestion failed', 'server_error', {
          workflowName: `file:${fileId}:waitForIngest`,
        })
      }
    }

    throw new JixiError('File ingestion timed out', 'timeout', {
      workflowName: `file:${fileId}:waitForIngest`,
      durationMs: timeoutMs,
    })
  }

  private async _requestRawJson<T>(
    path: string,
    init: RequestInit,
    workflowName: string,
  ): Promise<T> {
    let token = await this.tokenManager.getToken()
    try {
      return await this._rawJson<T>(path, init, workflowName, token)
    } catch (err) {
      if (err instanceof JixiError && err.code === 'auth_failed') {
        this.tokenManager.invalidate()
        token = await this.tokenManager.getToken()
        return this._rawJson<T>(path, init, workflowName, token)
      }
      throw err
    }
  }

  private async _rawJson<T>(
    path: string,
    init: RequestInit,
    workflowName: string,
    token: string,
  ): Promise<T> {
    const response = await fetch(`${this._baseUrl()}${path}`, {
      ...init,
      headers: {
        'Authorization': `Bearer ${token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    })

    if (!response.ok) {
      const code = response.status === 401 ? 'auth_failed'
        : response.status >= 500 ? 'server_error'
        : 'unknown'
      throw new JixiError(
        `Request failed: ${response.status} ${response.statusText}`,
        code,
        { status: response.status, workflowName },
      )
    }

    const text = await response.text()
    if (!text) return undefined as T
    try {
      return JSON.parse(text) as T
    } catch {
      return text as T
    }
  }

  private _absoluteUrl(pathOrUrl: string): string {
    if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl
    return `${this._baseUrl()}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`
  }
}

function inferBlobName(file: Blob): string {
  return typeof (file as File).name === 'string' && (file as File).name
    ? (file as File).name
    : 'file'
}

function shouldUseMultipartUpload(file: Blob, options?: UploadFileOptions): boolean {
  if (options?.forceMultipart) return true
  const threshold = options?.multipartThresholdBytes ?? 250 * 1024 * 1024
  if (file.size < threshold) return false
  const filename = options?.filename ?? inferBlobName(file)
  const name = filename.toLowerCase()
  const type = file.type.toLowerCase()
  return type.startsWith('video/') || name.endsWith('.mp4') || name.endsWith('.mov')
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function queryString(params: URLSearchParams): string {
  const value = params.toString()
  return value ? `?${value}` : ''
}

function listFilesQueryString(options?: ListFilesOptions): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(options?.metadata ?? {})) {
    if (value === null) continue
    params.set(`metadata.${key}`, String(value))
  }
  if (options?.page !== undefined) params.set('page', String(options.page))
  if (options?.perPage !== undefined) params.set('perPage', String(options.perPage))
  return queryString(params)
}
