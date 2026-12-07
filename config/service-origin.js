// Service endpoints are explicit operator settings. HTTP is only for local development.
export function serviceOrigin(value,{allowLoopback=false}={}) {
  const url=new URL(value);
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if ((url.protocol!=='https:' && !(allowLoopback&&local&&url.protocol==='http:')) ||
      url.username || url.password || url.search || url.hash || url.pathname!=='/') {
    throw Error('Expected a service origin without a path, query, or credentials.');
  }
  return url.origin;
}
