// S3-compatible storage when configured; otherwise the same objects live in PostgreSQL.
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import type { Core } from "@opencall/core";
import { schema } from "@opencall/db";
import type { ApiConfig } from "./config";

export interface ObjectStore {
  kind: "s3" | "postgres";
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ bytes: Buffer; contentType: string } | null>;
}

export function createStore(core: Core, config: ApiConfig): ObjectStore {
  const { env } = config;
  if (env.STORAGE_ENDPOINT && env.STORAGE_BUCKET && env.STORAGE_ACCESS_KEY && env.STORAGE_SECRET_KEY) {
    const client = new S3Client({
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION ?? "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY },
    });
    const Bucket = env.STORAGE_BUCKET;
    return {
      kind: "s3",
      async put(Key, Body, ContentType) {
        await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
      },
      async get(Key) {
        try {
          const result = await client.send(new GetObjectCommand({ Bucket, Key }));
          return {
            bytes: Buffer.from(await result.Body!.transformToByteArray()),
            contentType: result.ContentType ?? "application/octet-stream",
          };
        } catch (error) {
          if ((error as Error).name === "NoSuchKey") return null;
          throw error;
        }
      },
    };
  }
  return {
    kind: "postgres",
    async put(key, bytes, contentType) {
      await core.db
        .insert(schema.objects)
        .values({ key, bytes, contentType })
        .onConflictDoUpdate({ target: schema.objects.key, set: { bytes, contentType } });
    },
    async get(key) {
      const [row] = await core.db.select().from(schema.objects).where(eq(schema.objects.key, key));
      return row ? { bytes: row.bytes, contentType: row.contentType } : null;
    },
  };
}
