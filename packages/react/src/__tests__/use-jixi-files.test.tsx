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
})
