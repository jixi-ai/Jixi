import { useCallback, useEffect, useRef, useState } from 'react'
import { JixiError } from '@jixi/js'
import type {
  CreateFileInput,
  JixiFile,
  MoveFileInput,
  UpdateFileInput,
  UploadFileOptions,
  WriteFileInput,
} from '@jixi/js'
import { useJixiClient } from './context'
import type {
  FileMetadataPatch,
  FindFilesInput,
  JixiFilesResult,
  ListFilesOptions,
  PaginatedFilesResponse,
} from './types'

type MetadataFileClient = {
  listFiles(appId: string, options?: ListFilesOptions): Promise<JixiFile[] | PaginatedFilesResponse>
  findFiles(appId: string, input: FindFilesInput): Promise<PaginatedFilesResponse>
  updateFileMetadata(appId: string, fileId: string, patch: FileMetadataPatch): Promise<JixiFile>
}

export function useJixiFiles(appId: string): JixiFilesResult {
  const client = useJixiClient()
  const [files, setFiles] = useState<JixiFile[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<JixiError | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setIsLoading(true)
    setError(null)
    try {
      const result = await fn()
      if (mountedRef.current) setIsLoading(false)
      return result
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof JixiError ? err : new JixiError(String(err), 'unknown'))
        setIsLoading(false)
      }
      return null
    }
  }, [])

  const reload = useCallback(async (options?: ListFilesOptions) => {
    const filesClient = client as unknown as MetadataFileClient
    const result = await run(() =>
      options === undefined ? filesClient.listFiles(appId) : filesClient.listFiles(appId, options)
    )
    if (result && mountedRef.current) setFiles(Array.isArray(result) ? result : result.items)
    return result
  }, [client, appId, run])

  const create = useCallback(async (input: CreateFileInput) => {
    const result = await run(() => client.createFile(appId, input))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const write = useCallback(async (input: WriteFileInput) => {
    const result = await run(() => client.writeFile(appId, input))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const upload = useCallback(async (fileId: string, file: Blob, options?: UploadFileOptions) => {
    const result = await run(() => client.uploadFile(appId, fileId, file, options))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const update = useCallback(async (fileId: string, input: UpdateFileInput) => {
    const result = await run(() => client.updateFile(appId, fileId, input))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const updateMetadata = useCallback(async (fileId: string, patch: FileMetadataPatch) => {
    const filesClient = client as unknown as MetadataFileClient
    const result = await run(() => filesClient.updateFileMetadata(appId, fileId, patch))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const find = useCallback(async (input: FindFilesInput) => {
    const filesClient = client as unknown as MetadataFileClient
    const result = await run(() => filesClient.findFiles(appId, input))
    if (result && mountedRef.current) setFiles(result.items)
    return result
  }, [client, appId, run])

  const move = useCallback(async (fileId: string, input: MoveFileInput = {}) => {
    const result = await run(() => client.moveFile(appId, fileId, input))
    if (result) await reload()
    return result
  }, [client, appId, run, reload])

  const remove = useCallback(async (fileId: string) => {
    const result = await run(() => client.deleteFile(appId, fileId))
    await reload()
    return result
  }, [client, appId, run, reload])

  const reset = useCallback(() => {
    setFiles([])
    setIsLoading(false)
    setError(null)
  }, [])

  return {
    files,
    isLoading,
    error,
    reload,
    create,
    write,
    upload,
    update,
    updateMetadata,
    find,
    move,
    remove,
    reset,
  }
}
