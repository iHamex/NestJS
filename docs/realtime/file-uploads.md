# File Uploads

A customer attaches a photo of a damaged parcel. A recruiter uploads a CV. An editor drops a 40 MB
video into a post. Each one arrives as bytes that the server must accept, check, store and serve back
safely.

Uploads are the most abused endpoint in a typical API. They accept arbitrary bytes, they consume memory
and disk, and the file name is chosen by the attacker. This chapter accepts a file in NestJS, validates
it, stores it, and serves it through a short-lived link.

## What you will learn

- What a `multipart/form-data` request contains
- How `FileInterceptor()`, `@UploadedFile()` and `MulterModule` work
- Where to set the size limit so an oversized file never lands on disk
- How `ParseFilePipe`, `MaxFileSizeValidator` and `FileTypeValidator` differ from the transport limit
- Why the original file name must never become a storage path
- When to keep bytes on disk and when to use object storage
- How a presigned upload and download work
- How to stop an upload endpoint from being abused
- How to test an upload without a browser

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Multipart** | A request body split into parts, one per file plus the text fields. |
| **Part** | One section of a multipart body, with its own headers and bytes. |
| **Multer** | The Express middleware that parses multipart bodies. |
| **Magic number** | The first bytes of a file that identify its real type. |
| **Object storage** | A service that stores files by key, such as S3 or MinIO. |
| **Presigned URL** | A URL with a signature that allows one operation for a short time. |
| **Key** | The name of an object inside a bucket. |
| **Orphan** | A stored file that no database row points to. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Transport | Multipart bodies, boundaries, fields and files |
| Receiving | `FileInterceptor()`, `FilesInterceptor()`, `@UploadedFile()` |
| Limits | `limits.fileSize`, validators, `413` responses |
| Validation | Size, MIME type, magic numbers, content checks |
| Naming | Random keys, extensions, path traversal |
| Storage | Local disk, object storage, presigned URLs |
| Delivery | Safe download headers, expiry, access checks |
| Abuse | Rate limits, quotas, scanning, re-encoding |
| Testing | Multipart requests in tests, cleanup checks |

## What an upload actually sends

A browser form posts `multipart/form-data`. Each part starts with a boundary line:

```http
POST /files HTTP/1.1
Host: api.example.com
Content-Type: multipart/form-data; boundary=----X9f2

------X9f2
Content-Disposition: form-data; name="folder"

receipts
------X9f2
Content-Disposition: form-data; name="file"; filename="parcel.jpg"
Content-Type: image/jpeg

<binary bytes>
------X9f2--
```

The same request from the command line:

```bash
curl -X POST http://localhost:3000/files \
  -F 'folder=receipts' \
  -F 'file=@./parcel.jpg'
```

```json
{ "key": "receipts/6f1c2a7e-...jpg", "size": 184320 }
```

`-F` sets the multipart type automatically. `-d` would send the bytes as a form field instead, and the
server would see no file.

## Accept one file

```bash
npm i --save @nestjs/platform-express
npm i --save-dev @types/multer
```

```ts title="src/files/files.controller.ts"
import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

@Controller('files')
export class FilesController {
  @Post()
  @UseInterceptors(FileInterceptor('file'))
  upload(@UploadedFile() file: Express.Multer.File) {
    return {
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    };
  }
}
```

```bash
curl -X POST http://localhost:3000/files -F 'file=@./parcel.jpg'
```

```json
{ "originalName": "parcel.jpg", "mimeType": "image/jpeg", "size": 184320 }
```

`FileInterceptor('file')` reads the part named `file` and attaches it to the request. `@UploadedFile()`
hands that object to the handler.

| Method | File field |
|---|---|
| `file.originalname` | The name the client sent |
| `file.mimetype` | The type the client claimed |
| `file.size` | Size in bytes |
| `file.buffer` | The bytes, with memory storage |
| `file.path` | The saved path, with disk storage |

`originalname` and `mimetype` are claims. Nothing has verified them yet.

For several files in one field, use `FilesInterceptor('files', 10)` and `@UploadedFiles()`. For
different fields, use `FileFieldsInterceptor([{ name: 'avatar' }, { name: 'cv' }])`.

## Set the limit before the bytes arrive

```ts title="src/files/files.controller.ts (excerpt)"
@Post()
@UseInterceptors(
  FileInterceptor('file', {
    limits: { fileSize: 5 * 1024 * 1024 },
  }),
)
upload(@UploadedFile() file: Express.Multer.File) {
  return { size: file.size };
}
```

```bash
curl -i -X POST http://localhost:3000/files -F 'file=@./video.mp4'
```

```text
HTTP/1.1 413 Payload Too Large
```

The transport limit stops Multer as soon as the byte count passes 5 MiB. The rest of the body is not
stored, so an attacker cannot fill the disk with one request.

`MaxFileSizeValidator` works differently: it runs after the whole file has been received. Use both.

| Control | When it runs | What it protects |
|---|---|---|
| `limits.fileSize` | During the upload | Memory and disk |
| `MaxFileSizeValidator` | After the upload | Your business rule |
| Reverse proxy limit | Before the application | The whole server |

Set the proxy limit too, so an oversized request never reaches Node.js:

```nginx title="nginx.conf (excerpt)"
client_max_body_size 6m;
```

The proxy value should be slightly larger than the application limit, so the application still returns
its own error for a file just over the line.

## Validate the content, not the claim

```ts title="src/files/files.controller.ts (excerpt)"
import {
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
  UploadedFile,
} from '@nestjs/common';

@Post('avatar')
@UseInterceptors(FileInterceptor('file'))
uploadAvatar(
  @UploadedFile(
    new ParseFilePipe({
      validators: [
        new MaxFileSizeValidator({ maxSize: 2 * 1024 * 1024 }),
        new FileTypeValidator({ fileType: 'image/(png|jpeg)' }),
      ],
    }),
  )
  file: Express.Multer.File,
) {
  return this.files.storeAvatar(file);
}
```

```bash
curl -i -X POST http://localhost:3000/files/avatar -F 'file=@./notes.txt'
```

```text
HTTP/1.1 422 Unprocessable Entity
{"message":"Validation failed (expected type is image/(png|jpeg))","error":"Unprocessable Entity"}
```

`FileTypeValidator` reads the file's magic number by default, so renaming `notes.txt` to `avatar.png`
does not pass. Passing a regular expression matches several types at once.

A magic number is necessary proof, not a guarantee. A file can have a valid image header and still be
malformed, which is why the parser that reads it must run on a server you control.

## Never trust the file name

| Attack | Example name | Result without a guard |
|---|---|---|
| Path traversal | `../../.env` | Writes outside the upload folder |
| Overwrite | `main.js` | Replaces an application file |
| Double extension | `invoice.pdf.exe` | Executed by a careless server |
| Very long name | 5000 characters | Filesystem error or log injection |
| Null byte | `a.jpg%00.exe` | Truncation in old runtimes |

Generate the stored name yourself and keep the client's name in the database if you need to show it:

```ts title="src/files/storage.ts"
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { diskStorage } from 'multer';

export const avatarStorage = diskStorage({
  destination: './uploads/avatars',
  filename: (_req, file, callback) => {
    callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`);
  },
});
```

```ts title="src/files/files.controller.ts (excerpt)"
@Post('avatar')
@UseInterceptors(FileInterceptor('file', { storage: avatarStorage }))
uploadAvatar(@UploadedFile() file: Express.Multer.File) {
  return { key: file.filename };
}
```

`randomUUID()` removes every character the client controls. `extname()` keeps the extension, which is
cosmetic: never decide how to serve a file from it.

Store the directory outside any folder that the web server serves as static files.

## Choose where the bytes live

| Option | Good for | Cost |
|---|---|---|
| Local disk | Development, single server | Lost when the container is replaced |
| Object storage | Production, many servers, large files | Network latency and a new dependency |
| Database column | Tiny files with strict transactional needs | Bloats backups and memory |

A container has no durable disk. [Chapter 33](../infrastructure/docker.md) explained why: a redeploy creates a new container and the
old filesystem is gone. Even a mounted volume ties the files to one host, so a second API instance
cannot serve them.

Object storage separates the bytes from the application. The API stores a key and a bucket name; any
instance can ask the storage service for the file.

## Store large files in object storage

The slow path sends every byte through your API. The fast path lets the browser upload straight to the
storage service with a presigned URL, and the API only records the key.

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant S as Object storage
    B->>A: POST /files/presign {name, type, size}
    A-->>B: uploadUrl, key
    B->>S: PUT uploadUrl (file bytes)
    S-->>B: 200 OK
    B->>A: POST /files/complete {key}
    A-->>B: 201 Created
```

The API signs a URL for exactly one key, one method and a short lifetime:

```ts title="src/files/storage.service.ts"
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';

@Injectable()
export class StorageService {
  private readonly client = new S3Client({ region: process.env.AWS_REGION });
  private readonly bucket = process.env.S3_BUCKET!;

  async presignUpload(contentType: string) {
    const key = `uploads/${randomUUID()}`;

    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: 300 },
    );

    return { key, uploadUrl: url };
  }
}
```

```bash
curl -X PUT "$UPLOAD_URL" \
  -H 'Content-Type: image/jpeg' \
  --upload-file ./parcel.jpg
```

```text
200 OK
ETag: "9f2c1e7a4b3d"
```

The signature is bound to the method, key and content type. A client that changes the key or uploads a
different type receives `403 SignatureDoesNotMatch`.

`expiresIn: 300` gives the client five minutes. A longer window is a longer chance to leak the URL.

## Serve a download safely

Never expose the bucket publicly. Sign a `GetObjectCommand` when the user is allowed to read the file:

```ts title="src/files/storage.service.ts (excerpt)"
async presignDownload(key: string, filename: string) {
  return getSignedUrl(
    this.client,
    new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${filename}"`,
      ResponseContentType: 'application/octet-stream',
    }),
    { expiresIn: 60 },
  );
}
```

```bash
curl -L -o parcel.jpg "$DOWNLOAD_URL"
```

`attachment` makes the browser download instead of render. `application/octet-stream` stops a file
from being interpreted as HTML or JavaScript on your domain.

Two rules protect the download:

- Check ownership before signing, not after. The URL is a capability; anyone who has it can read the
  object until it expires.
- Keep the lifetime short. A link that lives for a week will be forwarded.

An alternative for small public images is a proxy route with a `Cache-Control` header. It costs your
bandwidth, so use it only for images that are genuinely public.

## Protect the upload endpoint

| Control | Why |
|---|---|
| Size limit at the proxy and in Multer | Stops disk and memory exhaustion |
| File count limit | One request cannot send 1000 files |
| Type validation with magic numbers | Rejects renamed executables |
| Rate limit per user | Uploads are expensive |
| Storage quota per account | One account cannot fill the bucket |
| Virus scan or sandbox | Uploaded files are untrusted input |
| Re-encode images | Removes metadata and malformed payloads |
| Random storage keys | No client-controlled paths |

An upload endpoint is also an unauthenticated CPU sink if it processes images. [Chapter 27](../security/application-security.md) covers rate
limiting and quotas; apply them here first, because this route is the cheapest to abuse.

## Process images after upload

An image that is served to other users should be decoded and re-encoded. That strips EXIF metadata,
which often contains GPS coordinates, and rejects files that only look like images.

```ts title="src/files/images.service.ts"
import sharp from 'sharp';

async makeThumbnail(input: Buffer) {
  return sharp(input)
    .rotate()
    .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
}
```

`rotate()` applies the EXIF orientation before the metadata is dropped. Without it, phone photos appear
sideways after re-encoding.

Run this work in a queue, not in the request. [Chapter 31](../messaging/rabbitmq.md) explains why: a slow image job should not hold
the HTTP connection open.

## Test an upload

`supertest` can attach a real file to a request:

```ts title="test/files.e2e-spec.ts (excerpt)"
const app = await NestFactory.create(AppModule);
await app.init();

await request(app.getHttpServer())
  .post('/files/avatar')
  .attach('file', 'test/fixtures/avatar.png')
  .expect(201)
  .expect(({ body }) => {
    expect(body.key).toMatch(/^[0-9a-f-]{36}\.png$/);
  });
```

Then test the refusals, which are the parts that matter:

```ts title="test/files.e2e-spec.ts (excerpt)"
await request(app.getHttpServer())
  .post('/files/avatar')
  .attach('file', 'test/fixtures/notes.txt')
  .expect(422);

await request(app.getHttpServer())
  .post('/files/avatar')
  .attach('file', 'test/fixtures/too-large.png')
  .expect(413);
```

Also assert that the stored name is not the client's name, and that an unauthenticated request is
rejected before Multer writes anything.

## Clean up abandoned files

A presigned upload can succeed and the client can vanish before `POST /files/complete`. The object
exists and no database row points to it.

```ts title="src/files/orphans.service.ts (excerpt)"
@Cron('0 3 * * *')
async removeOrphans() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const stored = await this.storage.listOlderThan(cutoff);

  for (const key of stored) {
    if (!(await this.files.exists(key))) {
      await this.storage.delete(key);
    }
  }
}
```

Delete only objects older than a grace period. A younger one may belong to an upload that is still in
progress.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Only `MaxFileSizeValidator` | The whole file is received before rejection | Set `limits.fileSize` too |
| Trusting `file.mimetype` | A renamed executable passes | Let `FileTypeValidator` read the magic number |
| Using `originalname` as the path | Path traversal or overwrite | Generate a UUID |
| Serving from the upload folder | An uploaded script runs on your domain | Store outside the web root |
| Public bucket | Anyone can read every file | Presign downloads |
| Long-lived download URLs | The link is forwarded | Expire in minutes |
| Upload work in the request | A slow image blocks the connection | Queue the job |
| No cleanup job | Orphans fill the bucket | Delete after a grace period |
| Testing only success | Size and type refusals break silently | Test 413 and 422 |

## Practice

!!! example "Exercise 36.1: Read the body"

    Send one file with `curl -F` and log `file.size`, `file.mimetype` and `file.originalname`. Then send
    the same bytes with `curl -d` and explain why the handler receives no file.

!!! example "Exercise 36.2: Break the limit"

    Upload a 10 MB file with `limits.fileSize` set to 5 MB and record the status and the time to
    rejection. Remove the limit and keep only `MaxFileSizeValidator`, then measure again. Explain the
    difference.

!!! example "Exercise 36.3: Rename a text file"

    Copy `notes.txt` to `avatar.png` and upload it. Confirm that `FileTypeValidator` rejects it. Then
    compare the first bytes of both files with `xxd | head` and describe what the validator read.

!!! example "Exercise 36.4: Presign both ways"

    Generate a presigned PUT, upload with `curl --upload-file`, then generate a presigned GET with
    `ResponseContentDisposition`. Download it and check the file name. Change one character in the
    signature and confirm the request is refused.

## Summary

- A multipart body carries one part per file, each with its own headers.
- `FileInterceptor('file')` and `@UploadedFile()` receive one file.
- `limits.fileSize` rejects during the upload; `MaxFileSizeValidator` runs after it.
- `FileTypeValidator` reads the magic number, so a renamed file fails.
- Never build a path from `originalname`; generate a UUID and keep the display name separately.
- A container has no durable disk, so production files belong in object storage.
- A presigned URL grants one operation on one key for a short time.
- Sign downloads only after an ownership check, and serve them as an attachment.
- Rate limit, quota and scan uploads; re-encode images to strip metadata.
- Test the refusals, not only the successful upload.
- Delete orphaned objects after a grace period.

## Related chapters

- Previous: [Server-Sent Events](streaming.md)
- Next: [AI Integration](../ai/ai-integration.md)
- [Validation](../nestjs/validation.md)
- [Authorization](../security/authorization.md)
- [Security](../security/application-security.md)
- [RabbitMQ](../messaging/rabbitmq.md)
- [Docker](../infrastructure/docker.md)
