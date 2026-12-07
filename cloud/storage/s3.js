import {
  DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import {serviceOrigin} from '../../config/service-origin.js';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';

export function createS3Storage() {
  const bucket=process.env.MUTY_S3_BUCKET;
  if (!bucket) throw Error('Set MUTY_S3_BUCKET to your private bucket name.');
  const endpoint=process.env.MUTY_S3_ENDPOINT ? serviceOrigin(process.env.MUTY_S3_ENDPOINT,{allowLoopback:true}) : undefined;
  const accessKeyId=process.env.MUTY_S3_ACCESS_KEY_ID;
  const secretAccessKey=process.env.MUTY_S3_SECRET_ACCESS_KEY;
  const sessionToken=process.env.MUTY_S3_SESSION_TOKEN || undefined;
  if (Boolean(accessKeyId)!==Boolean(secretAccessKey) || (sessionToken&&!accessKeyId))
    throw Error('Configure both S3 credentials when supplying a static key.');
  const client=new S3Client({
    region:process.env.MUTY_S3_REGION || 'us-east-1',
    endpoint,
    forcePathStyle:process.env.MUTY_S3_FORCE_PATH_STYLE ? process.env.MUTY_S3_FORCE_PATH_STYLE==='1' : !!endpoint,
    credentials:accessKeyId ? {accessKeyId,secretAccessKey,sessionToken} : undefined,
    requestChecksumCalculation:'WHEN_REQUIRED',
    responseChecksumValidation:'WHEN_REQUIRED',
  });
  const object=pathname=>({Bucket:bucket,Key:pathname});
  const run=(command,options)=>client.send(command,options);

  return {
    signedUrl(pathname,operation,restrictions) {
      const target=object(pathname);
      if (operation==='get') return getSignedUrl(client,new GetObjectCommand(target),{expiresIn:300});
      if (operation==='head') return getSignedUrl(client,new HeadObjectCommand(target),{expiresIn:300});
      if (operation!=='put' || !Number.isSafeInteger(restrictions.maximumSizeInBytes)
        || restrictions.maximumSizeInBytes<1 || restrictions.allowedContentTypes?.length!==1) {
        throw Error('S3 uploads require an exact byte length and a content type.');
      }
      const command=new PutObjectCommand({...target,
        ContentLength:restrictions.maximumSizeInBytes,ContentType:restrictions.allowedContentTypes[0],
      });
      return getSignedUrl(client,command,{expiresIn:300,signableHeaders:new Set(['content-type','content-length'])});
    },
    put(pathname,bytes,{contentType,abortSignal}={}) {
      return run(new PutObjectCommand({...object(pathname),Body:bytes,ContentLength:bytes.length,ContentType:contentType}),{abortSignal});
    },
    async head(pathname,options) {
      try {
        const result=await run(new HeadObjectCommand(object(pathname)),options);
        return {pathname,uploadedAt:result.LastModified,size:result.ContentLength,contentType:result.ContentType};
      } catch (error) {
        if (error.$metadata?.httpStatusCode===404) return null;
        throw error;
      }
    },
    async del(pathnames,options) {
      for(let i=0;i<pathnames.length;i+=1000){
        const result=await run(new DeleteObjectsCommand({
          Bucket:bucket,Delete:{Objects:pathnames.slice(i,i+1000).map(Key=>({Key})),Quiet:true},
        }),options);
        if(result.Errors?.length)throw Error('Object storage could not delete every requested file.');
      }
    },
    async list({prefix,cursor,limit}) {
      const result=await run(new ListObjectsV2Command({Bucket:bucket,Prefix:prefix,ContinuationToken:cursor,MaxKeys:limit}));
      return {
        blobs:(result.Contents??[]).map(entry=>({pathname:entry.Key,uploadedAt:entry.LastModified,size:entry.Size})),
        cursor:result.NextContinuationToken,hasMore:result.IsTruncated,
      };
    },
  };
}
