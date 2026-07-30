import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useJixiFiles } from '../use-jixi-files'
import { useJixiClient } from '../context'

vi.mock('../context', () => ({
  useJixiClient: vi.fn(),
}))

const mockUseJixiClient = vi.mocked(useJixiClient)

describe('useJixiFiles', () => {
  it('moves a file and reloads the file list', async () => {
    const client = {
      listFiles: vi.fn().mockResolvedValue([{ id: 'file-1', name: 'renamed.txt', type: 'File' }]),
      createFile: vi.fn(),
      writeFile: vi.fn(),
      uploadFile: vi.fn(),
      updateFile: vi.fn(),
      updateFileMetadata: vi.fn().mockResolvedValue({
        id: 'file-1',
        name: 'renamed.txt',
        type: 'File',
        metadata: { searchable: true },
      }),
      moveFile: vi.fn().mockResolvedValue({
        id: 'file-1',
        name: 'renamed.txt',
        type: 'File',
        parent: 'folder-1',
      }),
      deleteFile: vi.fn(),
    }
    mockUseJixiClient.mockReturnValue(client as unknown as ReturnType<typeof useJixiClient>)

    const { result } = renderHook(() => useJixiFiles('app-1'))

    await act(async () => {
      await expect(result.current.move('file-1', {
        destinationParentId: 'folder-1',
        name: 'renamed.txt',
      })).resolves.toMatchObject({ parent: 'folder-1' })
    })

    expect(client.moveFile).toHaveBeenCalledWith('app-1', 'file-1', {
      destinationParentId: 'folder-1',
      name: 'renamed.txt',
    })
    expect(client.listFiles).toHaveBeenCalledWith('app-1')
    expect(result.current.files).toEqual([{ id: 'file-1', name: 'renamed.txt', type: 'File' }])
  })

  it('reloads with metadata filters and patches file metadata', async () => {
    const client = {
      listFiles: vi.fn().mockResolvedValue([{ id: 'file-1', name: 'a.txt', type: 'File' }]),
      createFile: vi.fn(),
      writeFile: vi.fn(),
      uploadFile: vi.fn(),
      updateFile: vi.fn(),
      updateFileMetadata: vi.fn().mockResolvedValue({
        id: 'file-1',
        name: 'a.txt',
        type: 'File',
        metadata: { searchable: true },
      }),
      moveFile: vi.fn(),
      deleteFile: vi.fn(),
    }
    mockUseJixiClient.mockReturnValue(client as unknown as ReturnType<typeof useJixiClient>)

    const { result } = renderHook(() => useJixiFiles('app-1'))

    await act(async () => {
      await result.current.reload({ metadata: { searchable: true } })
      await expect(result.current.updateMetadata('file-1', {
        set: { searchable: true },
      })).resolves.toMatchObject({ metadata: { searchable: true } })
    })

    expect(client.listFiles).toHaveBeenCalledWith('app-1', {
      metadata: { searchable: true },
    })
    expect(client.updateFileMetadata).toHaveBeenCalledWith('app-1', 'file-1', {
      set: { searchable: true },
    })
  })

  it('stores paginated reload items in files state', async () => {
    const client = {
      listFiles: vi.fn().mockResolvedValue({
        items: [{ id: 'file-1', name: 'a.txt', type: 'File' }],
        page: 2,
        perPage: 5,
        count: 12,
        totalPages: 3,
        hasNextPage: true,
      }),
      createFile: vi.fn(),
      writeFile: vi.fn(),
      uploadFile: vi.fn(),
      updateFile: vi.fn(),
      updateFileMetadata: vi.fn(),
      moveFile: vi.fn(),
      deleteFile: vi.fn(),
    }
    mockUseJixiClient.mockReturnValue(client as unknown as ReturnType<typeof useJixiClient>)

    const { result } = renderHook(() => useJixiFiles('app-1'))

    await act(async () => {
      await expect(result.current.reload({ page: 2, perPage: 5 })).resolves.toMatchObject({
        page: 2,
        perPage: 5,
      })
    })

    expect(client.listFiles).toHaveBeenCalledWith('app-1', {
      page: 2,
      perPage: 5,
    })
    expect(result.current.files).toEqual([{ id: 'file-1', name: 'a.txt', type: 'File' }])
  })

  it('finds files and stores paginated find items in files state', async () => {
    const client = {
      listFiles: vi.fn(),
      findFiles: vi.fn().mockResolvedValue({
        items: [{ id: 'file-1', name: 'lab.pdf', type: 'File' }],
        page: 1,
        perPage: 10,
        count: 1,
        totalPages: 1,
        hasNextPage: false,
      }),
      createFile: vi.fn(),
      writeFile: vi.fn(),
      uploadFile: vi.fn(),
      updateFile: vi.fn(),
      updateFileMetadata: vi.fn(),
      moveFile: vi.fn(),
      deleteFile: vi.fn(),
    }
    mockUseJixiClient.mockReturnValue(client as unknown as ReturnType<typeof useJixiClient>)

    const { result } = renderHook(() => useJixiFiles('app-1'))

    await act(async () => {
      await expect(result.current.find({
        query: 'lab',
        fields: { fileName: true, metadata: true },
      })).resolves.toMatchObject({ count: 1 })
    })

    expect(client.findFiles).toHaveBeenCalledWith('app-1', {
      query: 'lab',
      fields: { fileName: true, metadata: true },
    })
    expect(result.current.files).toEqual([{ id: 'file-1', name: 'lab.pdf', type: 'File' }])
  })
})
