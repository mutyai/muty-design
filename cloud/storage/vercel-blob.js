import { BlobNotFoundError, del, head, issueSignedToken, list, presignUrl, put } from '@vercel/blob';

export const vercelBlob = {
  async signedUrl(pathname, operation, restrictions) {
    const token = await issueSignedToken({
      pathname, operations:[operation], validUntil:Date.now()+300000, ...restrictions,
    });
    const {presignedUrl} = await presignUrl(token, {pathname, operation, access:'private', ...restrictions});
    return presignedUrl;
  },
  put(pathname, bytes, options) {
    return put(pathname, bytes, {access:'private',allowOverwrite:true,...options});
  },
  async head(pathname, options) {
    try { return await head(pathname, options); }
    catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  },
  del,
  list,
};
