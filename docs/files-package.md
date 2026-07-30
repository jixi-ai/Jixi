# Jixi Files Package

This guide is for developers using `@jixi/js` or `@jixi/react` to add file management and RAG over uploaded files to their own product. It is a standalone package guide: examples use package methods first, and call out app-scoped methods where the package does not yet expose a `client.files.*` convenience method.

Install the package:

```bash
npm install @jixi/js
```

Create a client:

```ts
import { JixiClient } from '@jixi/js'

const client = new JixiClient({
  apiKey: process.env.JIXI_API_KEY,
})
```

Use a server-side API key from your backend. In browser apps, use a short-lived Jixi session token minted by your backend:

```ts
const client = new JixiClient({
  sessionTokenProvider: async () => {
    const res = await fetch('/api/jixi/session')
    const { token } = await res.json()
    return token
  },
})
```

## How The Package Is Organized

The package has two file APIs:

- `client.files.*`: convenience methods for the app associated with your API key or session token. Use these for most external integrations.
- App-scoped methods such as `client.listFiles(appId)` and `client.getFileChildren(appId, folderId)`: methods that require an explicit app id or expose lower-level file-tree operations.

File records can be `Folder` or `File`. Folders organize the file tree. Files are uploaded, ingested, and then searched.

Important statuses:

- `Processing`: file upload succeeded and ingestion is running.
- `Ready`: ingestion finished and the file can be used by RAG search.
- `Failed`: ingestion could not complete.

There are two different lookup paths:

- `client.files.find()`: fast file-tree lookup for search bars, file pickers, and browse UIs. It does not run RAG.
- `client.files.search()`: semantic RAG search over ingested file content.

## What Can I Upload?

Documents:

```text
.abw, .csv, .cwk, .dbf, .dif, .doc, .docx, .dot, .eml, .epub,
.et, .eth, .fods, .htm, .html, .hwp, .md, .mcw, .msg, .mw,
.odt, .org, .p7s, .pbd, .pdf, .pot, .ppt, .pptm, .pptx,
.prn, .rst, .rtf, .sdp, .sxg, .txt, .tsv, .xls, .xlsx,
.xml, .zabw
```

Images:

```text
.jpg, .jpeg, .png
```

Audio:

```text
.mp3, .wav, .m4a
```

Video:

```text
.mp4, .mov, .webm
```

Images are indexed by visual description and visible text. Audio is indexed by transcript. Video can include transcript, frame descriptions, frame OCR text, and combined video context.

## Upload A File To A Folder Path

Use `client.files.upload()` to place a file in a folder or nested folder path. Missing folders are created for you.

```ts
const uploaded = await client.files.upload(file, {
  path: 'HR/Policies/handbook.pdf',
  allowOverwrite: false,
  waitForIngest: true,
  metadata: {
    department: 'HR',
    reviewed: false,
    searchable: true,
  },
})
```

Path rules:

- `path` is slash-delimited, such as `HR/Policies/handbook.pdf`.
- The final path segment is the file name.
- Empty segments, `.` segments, and `..` segments are rejected.
- If a file already exists at the path and `allowOverwrite=false`, the request fails with `409 Conflict`.
- If a file already exists at the path and `allowOverwrite=true`, Jixi replaces the existing file content and re-ingests it.

`waitForIngest` controls when the call returns:

- `false`: return after upload succeeds and ingestion starts.
- `true`: keep the request open until the file reaches `Ready` or `Failed`, or until the ingest wait times out.

`Processing` means upload succeeded and ingestion is running. `Ready` means the file is searchable.

Response:

```json
{
  "id": "FILE_ID",
  "name": "handbook.pdf",
  "type": "File",
  "parent": "FOLDER_ID",
  "size": 123456,
  "status": "Processing",
  "path": "HR/Policies",
  "metadata": {
    "department": "HR",
    "reviewed": false,
    "searchable": true
  }
}
```

## Write Text, JSON, Or URL Content To A Path

Use `client.files.write()` when you already have content in memory or want Jixi to fetch a remote URL.

Write text:

```ts
const written = await client.files.write({
  path: 'Reports/q2-summary.txt',
  content: 'Quarterly summary...',
  allowOverwrite: false,
  metadata: {
    department: 'Finance',
    searchable: true,
  },
})
```

Write JSON:

```ts
await client.files.write({
  path: 'Cases/1234/metadata.json',
  content: {
    caseId: '1234',
    priority: 'high',
  },
  allowOverwrite: true,
  metadata: {
    caseId: '1234',
    category: 'case-metadata',
  },
})
```

Ingest a remote file:

```ts
await client.files.write({
  path: 'Imports/vendor-report.pdf',
  content: 'https://example.com/vendor-report.pdf',
  fromUrl: true,
  allowOverwrite: true,
  metadata: {
    vendor: 'acme',
    sourceSystem: 'import',
  },
})
```

## Upload Large Files

For large videos, `client.files.upload()` automatically switches to multipart upload when the file is above the multipart threshold. Metadata is preserved during multipart uploads.

```ts
const video = await client.files.upload(videoBlob, {
  path: 'Videos/training-video.mp4',
  allowOverwrite: false,
  waitForIngest: true,
  metadata: {
    program: 'onboarding',
    searchable: true,
  },
})
```

Advanced callers can force multipart upload:

```ts
await client.files.upload(videoBlob, {
  path: 'Videos/training-video.mp4',
  forceMultipart: true,
})
```

## Browse Files

List top-level files and folders:

```ts
const files = await client.files.list()
```

Filter the list by exact metadata values:

```ts
const files = await client.files.list({
  metadata: {
    caseId: '1234',
    searchable: true,
  },
})
```

Paginate high-volume file trees:

```ts
const page = await client.files.list({
  page: 1,
  perPage: 100,
  metadata: {
    searchable: true,
  },
})

for (const file of page.items) {
  console.log(file.name)
}
```

When `page` or `perPage` is provided, list calls return:

```ts
type PaginatedFilesResponse = {
  items: JixiFile[]
  page: number
  perPage: number
  count: number
  totalPages: number
  hasNextPage: boolean
}
```

Without pagination options, list calls return arrays as before. `perPage` defaults to `100` and is capped at `500`.

Get one file:

```ts
const file = await client.files.get('FILE_ID')
```

File responses include `metadata` when it has been set:

```json
{
  "id": "FILE_ID",
  "name": "handbook.pdf",
  "type": "File",
  "status": "Ready",
  "path": "HR/Policies",
  "metadata": {
    "department": "HR",
    "searchable": true
  }
}
```

## Drill Into A Folder

Use `getFileChildren()` when you have a folder id and want the files/folders directly inside it. This is an app-scoped method, so pass the app id explicitly.

```ts
const children = await client.getFileChildren('APP_ID', 'FOLDER_ID')
```

Paginate folder children:

```ts
const page = await client.getFileChildren('APP_ID', 'FOLDER_ID', {
  page: 1,
  perPage: 100,
})

for (const file of page.items) {
  console.log(file.path, file.name)
}
```

Use `getFileHierarchy()` when you want the nested tree in one response:

```ts
const tree = await client.getFileHierarchy('APP_ID')
```

## Find Files And Folders For Browsing

Use `client.files.find()` to power search bars, file pickers, and fast file-tree lookups. This is not RAG search and does not run vector retrieval. It matches file names, folder names, folder path segments, and metadata values according to the fields you enable.

Find by file name, folder name, or metadata value:

```ts
const page = await client.files.find({
  query: 'lab',
  page: 1,
  perPage: 100,
})

for (const file of page.items) {
  console.log(file.path, file.name)
}
```

Restrict the lookup fields:

```ts
const page = await client.files.find({
  query: 'p_123',
  fields: {
    fileName: false,
    folderName: false,
    metadata: true,
  },
  metadataKeys: ['patientId'],
  types: ['File'],
  page: 1,
  perPage: 25,
})
```

`query` uses case-insensitive contains matching. By default, `find` checks file and folder names, folder path segments, and metadata scalar values. Use `fields` to choose which surfaces are checked. Use `metadataKeys` to restrict metadata matching to known keys.

App-scoped equivalent:

```ts
const page = await client.findFiles('APP_ID', {
  query: 'policy',
  fields: { fileName: true, folderName: true },
})
```

## Manage File Metadata

Use metadata for application-specific file attributes such as case IDs, import sources, review state, or whether a file should be included in metadata-scoped RAG search.

Metadata is stored on the file record. Updating metadata does not re-upload, re-ingest, re-chunk, or re-embed file content.

Metadata keys must use letters, numbers, `_`, `:`, or `-`. Values must be strings, numbers, booleans, null, or arrays of those scalar values. Reserved file fields such as `name`, `status`, `folders`, `parent`, and `metadata` cannot be used as metadata keys.

Patch individual metadata keys:

```ts
await client.files.updateMetadata('FILE_ID', {
  set: {
    reviewed: true,
    category: 'policy',
  },
  unset: ['sourceSystem'],
})
```

Set metadata keys:

```ts
await client.files.setMetadata('FILE_ID', {
  searchable: true,
  department: 'HR',
})
```

Unset metadata keys:

```ts
await client.files.unsetMetadata('FILE_ID', ['reviewed'])
```

Replace the full metadata object with the app-scoped update method:

```ts
await client.updateFile('APP_ID', 'FILE_ID', {
  metadata: {
    department: 'HR',
    searchable: true,
    reviewed: false,
  },
})
```

List metadata filters are exact value filters. For typed boolean, number, null, `in`, or `exists` filters, use the structured RAG metadata filter shown below.

## Move Or Rename Files And Folders

Move to an existing folder:

```ts
await client.moveFile('APP_ID', 'FILE_ID', {
  destinationParentId: 'FOLDER_ID',
})
```

Move to a folder path:

```ts
await client.moveFile('APP_ID', 'FILE_ID', {
  destinationPath: ['HR', 'Policies'],
})
```

Rename while moving:

```ts
await client.moveFile('APP_ID', 'FILE_ID', {
  destinationPath: ['HR', 'Policies'],
  name: 'employee-handbook.pdf',
})
```

Moving a file or folder changes where it appears in browse views and how path-based RAG search scopes resolve.

## Update Or Delete Files

Rename a file:

```ts
await client.updateFile('APP_ID', 'FILE_ID', {
  name: 'employee-handbook.pdf',
})
```

Delete a file or folder:

```ts
await client.deleteFile('APP_ID', 'FILE_ID')
```

Deleting a folder also deletes its children.

## Search Uploaded Files With RAG

Use `client.files.search()` for semantic retrieval over ready files. This is RAG search. For search bars or file pickers, use `client.files.find()` instead.

Search all ready files:

```ts
const result = await client.files.search({
  inputText: 'What is the refund policy?',
  maxResults: 5,
  includeSources: true,
})
```

Search specific files or locations:

```ts
const result = await client.files.search({
  inputText: 'What is the refund policy?',
  filePaths: ['Policies/refunds.pdf'],
  maxResults: 5,
  includeSources: true,
})
```

Optionally pre-filter by file metadata before semantic retrieval. This narrows the candidate files before RAG runs, which helps reduce retrieval noise when your app already knows which files are eligible:

```ts
const result = await client.files.search({
  inputText: 'Summarize the lab results',
  metadata: {
    equals: {
      caseId: '1234',
      category: 'lab',
    },
  },
  maxResults: 5,
  includeSources: true,
})
```

Combine a folder-name scope with metadata:

```ts
const result = await client.files.search({
  inputText: 'What changed?',
  folderNames: ['MySubfolder'],
  metadata: {
    equals: {
      searchable: true,
    },
  },
  maxResults: 5,
  includeSources: true,
})
```

Supported metadata RAG filter operators:

```ts
type MetadataFilter = {
  equals?: Record<string, string | number | boolean | null>
  in?: Record<string, Array<string | number | boolean | null>>
  exists?: string[]
}
```

Metadata filters are optional exact filters that narrow the candidate file set before vector search runs. Use them to reduce RAG noise; they are not vectorized, they are not matched semantically, and they do not change how chunks are ranked inside the narrowed file set.

Use exactly one selector:

```ts
type SearchScope =
  | { filePaths: string[] }
  | { fileIds: string[] }
  | { folderNames: string[] }
  | { fileNames: string[] }
```

`metadata` is not a selector. You can combine it with one selector to intersect the candidate set.

Search scope:

- No selector searches every ready file in the app.
- `folderNames` scopes search to files in matching folders. Use this for folder-level RAG, such as searching only `Policies`.
- `filePaths` scopes search to exact file locations, such as `Policies/refunds.pdf`. Use this when users pick files from a folder tree.
- `fileIds` scopes search to known file records. Use this when your app stores Jixi file ids.
- `fileNames` scopes by file name only. Prefer `filePaths` or `fileIds` when duplicate names can exist in different folders.
- Exact folder paths such as `MyFolder/MySubfolder` are not a search selector yet. Use `folderNames: ['MySubfolder']` for folder-level scope today, or use `filePaths`/`fileIds` for exact file selections.

Think of scope as narrowing the available retrieval set: all files, then a folder, then a specific file. Metadata is an additional pre-RAG filter on that set.

## Download Or Preview A File

Get a signed URL:

```ts
const download = await client.getFileDownloadUrl('APP_ID', 'FILE_ID', {
  disposition: 'inline',
  filename: 'handbook.pdf',
  expiresIn: 900,
})
```

Use `inline` for browser preview and `attachment` for download.

Get a video frame preview from chunk metadata:

```ts
const frame = await client.getFileFrameUrl('APP_ID', 'FILE_ID', 'CHUNK_ID', {
  expiresIn: 900,
})
```

## Read Extracted Chunks

Use chunks for citations, custom previews, pagination, and replaying extracted transcript text.

Count chunks:

```ts
const count = await client.getFileChunkCount('APP_ID', 'FILE_ID')
```

List chunks:

```ts
const chunks = await client.listFileChunks('APP_ID', 'FILE_ID', {
  page: 1,
  perPage: 100,
})
```

Get page metadata:

```ts
const pages = await client.getFileChunkPages('APP_ID', 'FILE_ID', {
  perPage: 100,
})
```

Seek forward without page math:

```ts
const next = await client.seekFileChunks('APP_ID', 'FILE_ID', {
  afterSeq: 250,
  limit: 100,
})
```

Fetch every chunk:

```ts
const allChunks = await client.listAllFileChunks('APP_ID', 'FILE_ID')
```

## Method Reference

Prefer `client.files.*` for new externally-facing integrations. These methods use the app associated with your API key or session token:

```ts
await client.files.upload(file, { path: 'HR/Policies/handbook.pdf' })
await client.files.write({ path: 'Reports/q2.txt', content: 'summary' })
await client.files.list({ page: 1, perPage: 100 })
await client.files.get('FILE_ID')
await client.files.find({ query: 'policy' })
await client.files.search({ inputText: 'What is the policy?' })
await client.files.updateMetadata('FILE_ID', { set: { reviewed: true } })
```

Convenience methods:

| Method | Use it for |
| --- | --- |
| `client.files.upload(file, options)` | Upload a local `Blob`/`File` to a folder path, creating missing folders. |
| `client.files.write(input)` | Write text, JSON, or remote URL content to a folder path. |
| `client.files.list(options?)` | List top-level files and folders, optionally filtered by metadata and paginated. |
| `client.files.get(fileId)` | Get one file or folder record. |
| `client.files.find(input)` | Find files/folders for search bars, pickers, and fast lookups. |
| `client.files.search(input)` | Run semantic RAG search over ready files. |
| `client.files.updateMetadata(fileId, patch)` | Patch metadata keys without re-ingesting content. |
| `client.files.setMetadata(fileId, metadata)` | Set metadata keys. |
| `client.files.unsetMetadata(fileId, keys)` | Remove metadata keys. |

Use app-scoped methods when the method needs an app id, a pre-created file id, folder traversal, signed URLs, chunk reads, or a feature not yet exposed on `client.files.*`:

```ts
await client.listFiles('APP_ID', { metadata: { searchable: true } })
await client.getFileChildren('APP_ID', 'FOLDER_ID', { page: 1, perPage: 100 })
await client.getFileHierarchy('APP_ID')
await client.uploadFile('APP_ID', 'FILE_ID', file)
await client.replaceFileContent('APP_ID', 'FILE_ID', file)
await client.moveFile('APP_ID', 'FILE_ID', { destinationPath: ['HR'] })
await client.deleteFile('APP_ID', 'FILE_ID')
```

App-scoped methods:

| Method | Use it for |
| --- | --- |
| `client.listFiles(appId, options?)` | List top-level files/folders for a specific app. |
| `client.getFile(appId, fileId)` | Get one file/folder record from a specific app. |
| `client.getFileChildren(appId, folderId, options?)` | List direct children of a folder, optionally paginated. |
| `client.getFileHierarchy(appId)` | Fetch the nested file/folder tree. |
| `client.createFile(appId, input)` | Create a file or folder record before uploading content. |
| `client.writeFile(appId, input)` | Write content through the app-scoped path API. |
| `client.uploadFile(appId, fileId, file, options?)` | Upload content into an existing file record. |
| `client.replaceFileContent(appId, fileId, file, options?)` | Replace an existing file's content and re-ingest it. |
| `client.updateFile(appId, fileId, input)` | Rename a file/folder or replace its metadata object. |
| `client.updateFileMetadata(appId, fileId, patch)` | Patch metadata keys for a specific app. |
| `client.findFiles(appId, input)` | App-scoped file-tree lookup for browsing UIs. |
| `client.searchFiles(appId, input)` | App-scoped semantic RAG search. |
| `client.moveFile(appId, fileId, input?)` | Move or rename a file/folder. |
| `client.deleteFile(appId, fileId)` | Delete a file/folder. |
| `client.getFileDownloadUrl(appId, fileId, options?)` | Create a signed download or preview URL. |
| `client.getFileFrameUrl(appId, fileId, chunkId, options?)` | Create a signed URL for a video frame preview. |
| `client.getFileChunkCount(appId, fileId)` | Count extracted chunks. |
| `client.listFileChunks(appId, fileId, options?)` | Page through extracted chunks. |
| `client.getFileChunkPages(appId, fileId, options?)` | Read chunk-page metadata. |
| `client.seekFileChunks(appId, fileId, options?)` | Seek through chunks with cursor-style options. |
| `client.listAllFileChunks(appId, fileId)` | Fetch every extracted chunk for a file. |

## React

Install React helpers:

```bash
npm install @jixi/react
```

`@jixi/react` exposes file state through `useJixiFiles`.

```tsx
import { JixiProvider, useJixiFiles } from '@jixi/react'

function FilesView() {
  const { files, reload, find, upload, updateMetadata } = useJixiFiles('APP_ID')

  async function loadSearchableFiles() {
    await reload({
      metadata: { searchable: true },
      page: 1,
      perPage: 100,
    })
  }

  async function findPolicyFiles() {
    await find({
      query: 'policy',
      fields: { fileName: true, folderName: true },
    })
  }

  async function markReviewed(fileId: string) {
    await updateMetadata(fileId, {
      set: { reviewed: true },
    })
  }

  return null
}

export function App() {
  return (
    <JixiProvider apiKey={process.env.NEXT_PUBLIC_JIXI_KEY}>
      <FilesView />
    </JixiProvider>
  )
}
```

Use `reload({ metadata })` to reduce browse lists to files with exact metadata values. Use `find()` for search bars and file pickers. Use `updateMetadata()` to patch metadata without changing file content or re-ingesting the file.

## Common Errors

- `400 Bad Request`: invalid path, invalid find body, invalid metadata, missing file, or malformed body.
- `401 Unauthorized`: missing or invalid API key/session token.
- `403 Forbidden`: token does not have access to the app or write permission is required.
- `404 Not Found`: file or folder id does not exist in the app.
- `409 Conflict`: a file already exists at the path and `allowOverwrite=false`.
- `413 Payload Too Large`: upload exceeded the configured file size limit.
