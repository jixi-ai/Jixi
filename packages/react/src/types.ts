import type {
  JixiError,
  EventStreamOptions,
  RunWorkflowOptions,
  WorkflowResponse,
  WorkflowRunEvent,
  WorkflowRunEventType,
  ContentChunkData,
  SessionTokenProvider,
  AudioStreamEvent,
  AudioStreamOptions,
  CreateFileInput,
  FileChunkQuery,
  JixiFile,
  JixiFileChunk,
  MoveFileInput,
  UpdateFileInput,
  UploadFileOptions,
  WriteFileInput,
} from '@jixi/js'
import type { ReactNode } from 'react'

export type JixiProviderProps = {
  children: ReactNode
  baseUrl?: string
  apiKey?: string
  sessionTokenProvider?: SessionTokenProvider
  appId?: string
  timeoutMs?: number
  tokenTtlMs?: number
}

export type JixiWorkflowResult<TIn, TOut> = {
  run: (input: TIn) => Promise<void>
  data: TOut | null
  metadata: WorkflowResponse<TOut> | null
  isLoading: boolean
  error: JixiError | null
  reset: () => void
}

export type JixiStreamResult<TIn> = {
  run: (input: TIn) => Promise<void>
  events: WorkflowRunEvent[]
  latestMessage: string | null
  contentChunks: ContentChunkData[]
  isStreaming: boolean
  isComplete: boolean
  error: JixiError | null
  reset: () => void
  cancel: () => void
}

export type JixiRunEventsResult = {
  events: WorkflowRunEvent[]
  latestMessage: string | null
  contentChunks: ContentChunkData[]
  isStreaming: boolean
  isComplete: boolean
  error: JixiError | null
  reset: () => void
  cancel: () => void
}

export type JixiEventStreamResult<TIn> = {
  run: (input: TIn) => Promise<void>
  event: WorkflowRunEvent | null
  isStreaming: boolean
  error: JixiError | null
  reset: () => void
  cancel: () => void
}

export type JixiTextStreamResult<TIn> = {
  run: (input: TIn) => Promise<void>
  text: string
  isDone: boolean
  isStreaming: boolean
  isComplete: boolean
  error: JixiError | null
  reset: () => void
  cancel: () => void
}

export type { WorkflowResponse, RunWorkflowOptions, WorkflowRunEvent, WorkflowRunEventType, ContentChunkData }

export type JixiAudioStreamResult = {
  start: () => Promise<void>
  sendAudio: (buf: ArrayBuffer | Uint8Array) => void
  flush: () => void
  finalize: () => void
  cancel: () => void
  reset: () => void
  events: AudioStreamEvent[]
  transcript: string
  interimText: string
  sessionId: string | null
  fileId: string | null
  isStreaming: boolean
  isComplete: boolean
  error: JixiError | null
}

export type JixiAudioSessionEventsResult = {
  events: AudioStreamEvent[]
  transcript: string
  interimText: string
  sessionId: string | null
  fileId: string | null
  isStreaming: boolean
  isComplete: boolean
  error: JixiError | null
  reset: () => void
  cancel: () => void
}

export type { AudioStreamEvent, AudioStreamOptions, EventStreamOptions }

export type FileCustomMetadataScalar = string | number | boolean | null
export type FileCustomMetadataValue = FileCustomMetadataScalar | FileCustomMetadataScalar[]
export type FileCustomMetadata = Record<string, FileCustomMetadataValue>

export interface FileMetadataPatch {
  set?: FileCustomMetadata
  unset?: string[]
}

export interface ListFilesOptions {
  metadata?: Record<string, FileCustomMetadataScalar>
  page?: number
  perPage?: number
}

export type PaginatedListFilesOptions = ListFilesOptions & (
  | { page: number }
  | { perPage: number }
)

export type PaginatedFilesResponse = {
  items: JixiFile[]
  page: number
  perPage: number
  count: number
  totalPages: number
  hasNextPage: boolean
}

export type FindFilesFields = {
  fileName?: boolean
  folderName?: boolean
  metadata?: boolean
}

export interface FindFilesInput {
  query: string
  fields?: FindFilesFields
  metadataKeys?: string[]
  types?: Array<'File' | 'Folder'>
  parentId?: string
  page?: number
  perPage?: number
}

export type JixiFilesResult = {
  files: JixiFile[]
  isLoading: boolean
  error: JixiError | null
  reload: (options?: ListFilesOptions) => Promise<JixiFile[] | PaginatedFilesResponse | null>
  create: (input: CreateFileInput) => Promise<JixiFile | null>
  write: (input: WriteFileInput) => Promise<JixiFile | null>
  upload: (fileId: string, file: Blob, options?: UploadFileOptions) => Promise<JixiFile | null>
  update: (fileId: string, input: UpdateFileInput) => Promise<JixiFile | null>
  updateMetadata: (fileId: string, patch: FileMetadataPatch) => Promise<JixiFile | null>
  find: (input: FindFilesInput) => Promise<PaginatedFilesResponse | null>
  move: (fileId: string, input?: MoveFileInput) => Promise<JixiFile | null>
  remove: (fileId: string) => Promise<unknown>
  reset: () => void
}

export type JixiFileResult = {
  file: JixiFile | null
  isLoading: boolean
  error: JixiError | null
  reload: () => Promise<JixiFile | null>
  reset: () => void
}

export type JixiFileChunksResult = {
  chunks: JixiFileChunk[]
  isLoading: boolean
  error: JixiError | null
  reload: () => Promise<JixiFileChunk[] | null>
  reset: () => void
}

export type {
  CreateFileInput,
  FileChunkQuery,
  JixiFile,
  JixiFileChunk,
  MoveFileInput,
  UpdateFileInput,
  UploadFileOptions,
  WriteFileInput,
}
