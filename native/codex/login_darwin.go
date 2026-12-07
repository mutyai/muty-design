//go:build desktop && darwin

package main

/*
#cgo CFLAGS: -fblocks -x objective-c -mmacosx-version-min=13.0
#cgo LDFLAGS: -framework ServiceManagement -framework Foundation
#import <Cocoa/Cocoa.h>
#include <stdlib.h>
#import <ServiceManagement/ServiceManagement.h>
static NSInteger effectiveLoginStartupStatus(SMAppService *service) {
 SMAppServiceStatus status = service.status;
 // An installed main application can be registered even when there is no
 // service record to query yet.
 if (status == SMAppServiceStatusNotFound &&
     [NSBundle.mainBundle.bundleIdentifier isEqualToString:@"com.mutyai.connector"] &&
     [NSBundle.mainBundle.bundleURL.pathExtension isEqualToString:@"app"]) {
  return SMAppServiceStatusNotRegistered;
 }
 return status;
}

static NSInteger loginStartupStatus(void) {
 @autoreleasepool {
  return effectiveLoginStartupStatus(SMAppService.mainAppService);
 }
}

static BOOL registerLoginStartup(void) {
 @autoreleasepool {
  SMAppService *service = SMAppService.mainAppService;
  SMAppServiceStatus status = effectiveLoginStartupStatus(service);
  if (status == SMAppServiceStatusEnabled || status == SMAppServiceStatusRequiresApproval) return YES;
  NSError *error = nil;
  BOOL changed = [service registerAndReturnError:&error];
  if (service.status == SMAppServiceStatusRequiresApproval) return YES;
  if (!changed) {
   NSLog(@"Muty login item: %@", error);
  }
  return changed;
 }
}

static void showLoginStartupSettings(void) {
 dispatch_async(dispatch_get_main_queue(), ^{ [SMAppService openSystemSettingsLoginItems]; });
}

static void showLoginStartupSetup(const char *title, const char *detail, const char *label,
                                 const char *next, const char *failure, const char *ok) {
 @autoreleasepool {
  NSString *heading = [NSString stringWithUTF8String:title];
  NSString *body = [NSString stringWithUTF8String:detail];
  NSString *checkboxLabel = [NSString stringWithUTF8String:label];
  NSString *continueLabel = [NSString stringWithUTF8String:next];
  NSString *failureMessage = [NSString stringWithUTF8String:failure];
  NSString *okLabel = [NSString stringWithUTF8String:ok];
  dispatch_async(dispatch_get_main_queue(), ^{
   @autoreleasepool {
    NSUserDefaults *prefs = NSUserDefaults.standardUserDefaults;
    if (loginStartupStatus() != SMAppServiceStatusNotRegistered || [prefs boolForKey:@"askedLoginPreference"]) return;
    NSAlert *alert = [NSAlert new];
    alert.messageText = heading;
    alert.informativeText = body;
    NSButton *checkbox = [NSButton checkboxWithTitle:checkboxLabel target:nil action:nil];
    checkbox.state = NSControlStateValueOn;
    [checkbox sizeToFit];
    alert.accessoryView = checkbox;
    [alert addButtonWithTitle:continueLabel];
    [NSApp activateIgnoringOtherApps:YES];
    [prefs setBool:YES forKey:@"askedLoginPreference"];
    NSModalResponse response = [alert runModal];
    BOOL enable = response == NSAlertFirstButtonReturn && checkbox.state == NSControlStateValueOn;
    [alert release];
    if (!enable) return;
    if (!registerLoginStartup()) {
     NSAlert *error = [NSAlert new];
     error.messageText = failureMessage;
     [error addButtonWithTitle:okLabel];
     [error runModal];
     [error release];
    } else if (loginStartupStatus() == SMAppServiceStatusRequiresApproval) {
     showLoginStartupSettings();
    }
   }
  });
 }
}
*/
import "C"

import "unsafe"

func openLoginStartupSettings() { C.showLoginStartupSettings() }

func setupLoginItem() {
	title := C.CString(desktopText("connector.welcome_to_muty_connector"))
	detail := C.CString(desktopText("connector.change_this_later_from_login_startup_settings_in"))
	label := C.CString(desktopText("connector.start_muty_connector_when_i_sign_in"))
	next := C.CString(desktopText("connector.continue"))
	failure := C.CString(desktopText("connector.could_not_change_the_sign_in_startup_setting"))
	ok := C.CString(desktopText("connector.ok"))
	defer C.free(unsafe.Pointer(title))
	defer C.free(unsafe.Pointer(detail))
	defer C.free(unsafe.Pointer(label))
	defer C.free(unsafe.Pointer(next))
	defer C.free(unsafe.Pointer(failure))
	defer C.free(unsafe.Pointer(ok))
	C.showLoginStartupSetup(title, detail, label, next, failure, ok)
}
