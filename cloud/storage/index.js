let adapter;

export function storageProvider() {
  return process.env.MUTY_STORAGE_PROVIDER || (process.env.MUTY_RUNTIME==='standalone' ? 's3' : 'vercel');
}

export function objectStorage() {
  if (!adapter) {
    const provider=storageProvider();
    if (provider==='s3') adapter=import('./s3.js').then(({createS3Storage})=>createS3Storage());
    else if (provider==='vercel') adapter=import('./vercel-blob.js').then(({vercelBlob})=>vercelBlob);
    else throw Error('Set MUTY_STORAGE_PROVIDER to s3 or vercel.');
  }
  return adapter;
}

export function storageResourceDomains() {
  if (storageProvider()==='vercel') return ['https://*.blob.vercel-storage.com'];
  const endpoint=process.env.MUTY_S3_ENDPOINT;
  if (!endpoint) return ['https://*.amazonaws.com'];
  const url=new URL(endpoint);
  if (process.env.MUTY_S3_FORCE_PATH_STYLE==='0' && process.env.MUTY_S3_BUCKET)
    url.hostname=process.env.MUTY_S3_BUCKET+'.'+url.hostname;
  return [url.origin];
}
