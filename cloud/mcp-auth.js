import { CloudError, adminProjectUrl, cloudUser } from './backend.js';

import {legacyMcpResource,publicMcpResource,workbenchOrigin,usesPublicMcp} from './public-address.js';
const scope = 'openid';
const issuer = () => new URL('/auth/v1', adminProjectUrl()).href;
const browserOrigins = new Set([new URL(legacyMcpResource).origin, workbenchOrigin, 'https://chatgpt.com', 'https://chat.openai.com', 'https://platform.openai.com']);

export function acceptsOrigin(request) {
  const origin = request.headers.get('origin');
  return origin === null || browserOrigins.has(origin);
}

export function protectedResource(request) {
  const resource = usesPublicMcp(request) ? publicMcpResource : legacyMcpResource;
  return {
    resource,
    authorization_servers: [issuer()],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid', 'profile', 'email'],
    resource_name: 'Muty Design',
  };
}

export function challenge(request,invalid = false) {
  const resource = usesPublicMcp(request) ? publicMcpResource : legacyMcpResource;
  const metadata = new URL('/.well-known/oauth-protected-resource'+new URL(resource).pathname, resource);
  return `Bearer resource_metadata="${metadata.href}", scope="${scope}"${invalid ? ', error="invalid_token"' : ''}`;
}

export async function mcpUser(request) {
  const user = await cloudUser(request);
  // Supabase Auth has verified the signature and expiry of this same token.
  const encoded = request.headers.get('authorization').split('.')[1];
  let claims;
  try { claims = JSON.parse(Buffer.from(encoded, 'base64url')); } catch { claims = {}; }
  const scopes = typeof claims.scope === 'string' ? claims.scope.split(/\s+/) : [];
  if (claims.iss !== issuer() || !(claims.aud === publicMcpResource || !usesPublicMcp(request) && claims.aud === legacyMcpResource) || claims.sub !== user.id ||
      claims.role !== 'authenticated' || !claims.client_id || !scopes.includes(scope)) {
    throw new CloudError(401, 'Reconnect to Muty Design to grant access.');
  }
  return user;
}
