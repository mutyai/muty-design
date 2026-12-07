//go:build desktop && darwin

package main

/*
#cgo CFLAGS: -fblocks -x objective-c
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <stdlib.h>

@interface MutySettingsNavigation : NSObject <WKNavigationDelegate>
@property(nonatomic, retain) NSURL *start;
@end

@implementation MutySettingsNavigation
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
 NSURL *url = action.request.URL;
 BOOL allowed = action.targetFrame.isMainFrame &&
  [url.scheme isEqualToString:self.start.scheme] && [url.host isEqualToString:self.start.host] &&
  [url.port isEqualToNumber:self.start.port] && [url.path isEqualToString:self.start.path];
 decision(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
@end

static void showSettingsWindow(const char *target, const char *title) {
 dispatch_sync(dispatch_get_main_queue(), ^{
  @autoreleasepool {
   static NSWindow *window;
   static WKWebView *view;
   static MutySettingsNavigation *navigation;
   if (!window) {
    NSRect frame = NSMakeRect(0, 0, 620, 630);
    window = [[NSWindow alloc] initWithContentRect:frame
     styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable
     backing:NSBackingStoreBuffered defer:NO];

    window.minSize = NSMakeSize(390, 460);
    window.releasedWhenClosed = NO;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    view = [[WKWebView alloc] initWithFrame:frame configuration:config];
    [config release];
    navigation = [MutySettingsNavigation new];
    view.navigationDelegate = navigation;
    window.contentView = view;
    [window center];
   }
   window.title = [NSString stringWithUTF8String:title];
   navigation.start = [NSURL URLWithString:[NSString stringWithUTF8String:target]];
   [view loadRequest:[NSURLRequest requestWithURL:navigation.start]];
   [NSApp activateIgnoringOtherApps:YES];
   [window makeKeyAndOrderFront:nil];
  }
 });
}
*/
import "C"

import "unsafe"

func showSettings(url string) {
	target := C.CString(url)
	defer C.free(unsafe.Pointer(target))
	title := C.CString(desktopText("connector.connector_settings") + " · Muty Connector")
	defer C.free(unsafe.Pointer(title))
	C.showSettingsWindow(target, title)
}
