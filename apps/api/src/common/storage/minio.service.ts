/** MinIO 四 bucket 初始化。本批只需可用客户端，模板附件 B5 才实际使用。 */

import { Injectable } from '@nestjs/common';
import { S3Client, CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import {
  createS3ClientOptions,
  loadMinioConfig,
  MINIO_BUCKET_NAMES,
} from '../../config/minio.config';

@Injectable()
export class MinioService {
  private readonly client: S3Client;
  private readonly buckets = loadMinioConfig().buckets;

  constructor() {
    this.client = new S3Client(createS3ClientOptions());
  }

  /** 四个 bucket 幂等初始化；已存在则跳过。 */
  public async initializeBuckets(): Promise<readonly string[]> {
    const result: string[] = [];
    for (const bucket of MINIO_BUCKET_NAMES) {
      const exists = await this.head(bucket);
      if (!exists) {
        await this.client.send(new CreateBucketCommand({ Bucket: bucket }));
      }
      result.push(bucket);
    }
    return result;
  }

  private async head(bucket: string): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    } catch {
      return false;
    }
  }

  public bucketFor(kind: keyof typeof this.buckets): string {
    return this.buckets[kind];
  }
}
