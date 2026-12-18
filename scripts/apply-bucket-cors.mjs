// Applies the browser CORS rule to the Tigris bucket (browsers upload and play videos directly).
// Usage: node --env-file=.env.local scripts/apply-bucket-cors.mjs
import { S3Client, PutBucketCorsCommand, GetBucketCorsCommand } from "@aws-sdk/client-s3";

const need = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_ENDPOINT_URL_S3", "S3_REGION", "S3_CORS_ORIGINS"];
const missing = need.filter((name) => !process.env[name]);
if (missing.length) { console.error("Missing env:", missing.join(", ")); process.exit(1); }

const client = new S3Client({
  region: process.env.S3_REGION,
  endpoint: process.env.S3_ENDPOINT_URL_S3,
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY },
});
const origins = process.env.S3_CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
await client.send(new PutBucketCorsCommand({
  Bucket: process.env.S3_BUCKET,
  CORSConfiguration: { CORSRules: [{
    AllowedOrigins: origins,
    AllowedMethods: ["GET", "HEAD", "PUT"],
    AllowedHeaders: ["content-type", "content-length", "range", "x-amz-*"],
    ExposeHeaders: ["ETag", "Content-Length", "Content-Range", "Accept-Ranges"],
    MaxAgeSeconds: 3600,
  }] },
}));
const result = await client.send(new GetBucketCorsCommand({ Bucket: process.env.S3_BUCKET }));
console.log(JSON.stringify(result.CORSRules, null, 2));
