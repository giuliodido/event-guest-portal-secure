import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Creates the S3 client for Cloudflare R2. */
export function createR2Client(r2) {
  return new S3Client({
    region: "auto",
    endpoint: r2.endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey },
    // The SDK default would sign a CRC32 of an empty body into presigned PUT URLs.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

/** R2 storage operations, including presigned URLs bound to type and size. */
export function createR2Service(config, client = createR2Client(config.r2)) {
  const Bucket = config.r2.bucket;

  return {
    kind: "r2",
    origin: new URL(config.r2.endpoint).origin,

    presignUpload(key, type, size) {
      const command = new PutObjectCommand({ Bucket, Key: key, ContentType: type, ContentLength: size });
      // Signing both headers binds the URL to the declared MIME type and byte length.
      return getSignedUrl(client, command, {
        expiresIn: config.uploadUrlTtl,
        signableHeaders: new Set(["content-type", "content-length"]),
      });
    },

    presignRead(key) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), {
        expiresIn: config.readUrlTtl,
      });
    },

    // Size is checked before the body is buffered.
    async read(key, maxBytes = Infinity) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        if (head.ContentLength > maxBytes) return null;
        const object = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return Buffer.from(await object.Body.transformToByteArray());
      } catch (error) {
        if (error?.name === "NoSuchKey" || error?.name === "NotFound") return null;
        throw error;
      }
    },

    async write(key, body, type) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: type }));
    },

    // Returns the keys that could not be deleted.
    async remove(keys) {
      const failed = [];
      for (let i = 0; i < keys.length; i += 1000) {
        const result = await client.send(
          new DeleteObjectsCommand({
            Bucket,
            Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
          }),
        );
        failed.push(...(result.Errors || []).map((item) => item.Key));
      }
      return failed;
    },
  };
}
