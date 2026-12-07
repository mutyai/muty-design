//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation -framework CFNetwork
#import <Foundation/Foundation.h>
#import <CFNetwork/CFNetwork.h>

static bool activeProxySettings(NSDictionary *s) {
 for (NSString *key in @[@"HTTPEnable",@"HTTPSEnable",@"SOCKSEnable",@"ProxyAutoConfigEnable",@"ProxyAutoDiscoveryEnable"])
  if ([s[key] boolValue]) return true;
 return false;
}
static bool mutyHasProxy(void) {
 @autoreleasepool {
  NSDictionary *s = [(NSDictionary*)CFNetworkCopySystemProxySettings() autorelease];
  if (activeProxySettings(s)) return true;
  for (NSDictionary *network in [s[@"__SCOPED__"] allValues])
   if (activeProxySettings(network)) return true;
  for (NSDictionary *network in s[@"__SUPPLEMENTAL__"])
   if (activeProxySettings(network)) return true;
  return false;
 }
}
typedef struct { CFArrayRef list; bool done; } PACResult;
static void receivePAC(void *ctx, CFArrayRef proxies, CFErrorRef error) {
 PACResult *r=ctx;
 if (!error && proxies) r->list=CFRetain(proxies);
 r->done=true;
}
static NSArray *resolvePAC(NSDictionary *p, NSURL *url) {
 PACResult result={NULL,false};
 CFStreamClientContext ctx={0,&result,NULL,NULL,NULL};
 CFRunLoopSourceRef src;
 if ([p[(id)kCFProxyTypeKey] isEqual:(id)kCFProxyTypeAutoConfigurationURL])
  src=CFNetworkExecuteProxyAutoConfigurationURL((CFURLRef)p[(id)kCFProxyAutoConfigurationURLKey],(CFURLRef)url,receivePAC,&ctx);
 else
  src=CFNetworkExecuteProxyAutoConfigurationScript((CFStringRef)p[(id)kCFProxyAutoConfigurationJavaScriptKey],(CFURLRef)url,receivePAC,&ctx);
 if (!src) return nil;
 CFStringRef mode=CFSTR("MutyProxyLookup");
 CFRunLoopAddSource(CFRunLoopGetCurrent(),src,mode);
 double end=NSProcessInfo.processInfo.systemUptime+8;
 while (!result.done && NSProcessInfo.processInfo.systemUptime<end)
  CFRunLoopRunInMode(mode,MAX(0,end-NSProcessInfo.processInfo.systemUptime),true);
 CFRunLoopSourceInvalidate(src);CFRelease(src);
 return [(NSArray*)result.list autorelease];
}
static char *mutyProxyRoutes(const char *address) {
 @autoreleasepool {
  NSURL *url=[NSURL URLWithString:[NSString stringWithUTF8String:address]];
  NSDictionary *settings=[(NSDictionary*)CFNetworkCopySystemProxySettings() autorelease];
  if (!url || !settings) return NULL;
  NSArray *list=[(NSArray*)CFNetworkCopyProxiesForURL((CFURLRef)url,(CFDictionaryRef)settings) autorelease];
  NSMutableArray *expanded=[NSMutableArray array], *routes=[NSMutableArray array];
  for (NSDictionary *p in list) {
   id type=p[(id)kCFProxyTypeKey];
   if ([type isEqual:(id)kCFProxyTypeAutoConfigurationURL] || [type isEqual:(id)kCFProxyTypeAutoConfigurationJavaScript]) {
    NSArray *pac=resolvePAC(p,url);
    if (!pac) return NULL;
    for (NSDictionary *route in pac) {
     NSMutableDictionary *marked=[[route mutableCopy] autorelease];
     marked[@"MutyPACRoute"]=@YES; [expanded addObject:marked];
    }
   } else [expanded addObject:p];
  }
  for (NSDictionary *p in expanded) {
   id type=p[(id)kCFProxyTypeKey];
   if ([type isEqual:(id)kCFProxyTypeNone]) { [routes addObject:@""]; continue; }
   // CF's HTTPS proxy key denotes a CONNECT proxy for HTTPS destinations.
   NSString *scheme=[type isEqual:(id)kCFProxyTypeSOCKS]?@"socks5":@"http";
   if ([p[@"MutyPACRoute"] boolValue] && [type isEqual:(id)kCFProxyTypeHTTPS]) scheme=@"https";
   if (![type isEqual:(id)kCFProxyTypeHTTP] && ![type isEqual:(id)kCFProxyTypeHTTPS] && ![type isEqual:(id)kCFProxyTypeSOCKS]) continue;
   NSURLComponents *parts=[NSURLComponents new]; parts.scheme=scheme;
   parts.host=p[(id)kCFProxyHostNameKey]; parts.port=p[(id)kCFProxyPortNumberKey];
   parts.user=p[(id)kCFProxyUsernameKey]; parts.password=p[(id)kCFProxyPasswordKey];
   if (parts.host.length && parts.string) [routes addObject:parts.string];
   [parts release];
  }
  NSData *json=[NSJSONSerialization dataWithJSONObject:routes options:0 error:nil];
  return json?strdup([[[[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding] autorelease] UTF8String]):NULL;
 }
}
*/
import "C"

import (
	"encoding/json"
	"errors"
	"net/url"
	"unsafe"
)

func systemProxyRoutes() proxyRoutes {
	if !bool(C.mutyHasProxy()) {
		return nil
	}
	return func(u *url.URL) ([]string, error) {
		address := C.CString(u.String())
		defer C.free(unsafe.Pointer(address))
		data := C.mutyProxyRoutes(address)
		if data == nil {
			return nil, errors.New("system proxy lookup failed")
		}
		defer C.free(unsafe.Pointer(data))
		var routes []string
		err := json.Unmarshal([]byte(C.GoString(data)), &routes)
		return routes, err
	}
}
