import {siteOrigin, legacyMcpOrigin} from './site-config.js';

export const workbenchOrigin = siteOrigin;
export const workbenchUrl = workbenchOrigin + '/';
export const designServicePath = '/design';
export const designServiceUrl = workbenchOrigin + designServicePath;
export const publicMcpResource = designServiceUrl + '/api/mcp';
export const legacyMcpResource = legacyMcpOrigin + '/api/mcp';

export function usesPublicMcp(request) {
  const url = new URL(request.url);
  return [designServicePath+'/api/mcp', '/.well-known/oauth-protected-resource'+designServicePath+'/api/mcp'].includes(url.pathname) || url.searchParams.get('public') === '1';
}
