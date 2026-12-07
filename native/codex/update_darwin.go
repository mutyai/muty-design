//go:build desktop && darwin

package main

/*
#cgo CFLAGS: -fblocks -x objective-c
#cgo LDFLAGS: -framework Cocoa
#import <Cocoa/Cocoa.h>
#include <stdlib.h>

static int showUpdate(const char *title, const char *detail, const char *accept, const char *later, int confirm) {
 __block BOOL accepted = NO;
 dispatch_sync(dispatch_get_main_queue(), ^{
  @autoreleasepool {
   NSAlert *alert = [NSAlert new];

   alert.messageText = [NSString stringWithUTF8String:title];
   alert.informativeText = [NSString stringWithUTF8String:detail];
   [alert addButtonWithTitle:[NSString stringWithUTF8String:accept]];
   if (confirm) [alert addButtonWithTitle:[NSString stringWithUTF8String:later]];
   [NSApp activateIgnoringOtherApps:YES];
   accepted = [alert runModal] == NSAlertFirstButtonReturn;
  }
 });
 return accepted;
}
*/
import "C"

import (
	"os/exec"
	"unsafe"
)

func updateDialog(title, detail, action string) bool {
	accept := desktopText("connector.ok")
	if action != "" {
		accept = desktopText(action)
	}
	a, b, c, d := C.CString(title), C.CString(detail), C.CString(accept), C.CString(desktopText("connector.later"))
	defer C.free(unsafe.Pointer(a))
	defer C.free(unsafe.Pointer(b))
	defer C.free(unsafe.Pointer(c))
	defer C.free(unsafe.Pointer(d))
	var buttons C.int
	if action != "" {
		buttons = 1
	}
	return C.showUpdate(a, b, c, d, buttons) != 0
}

func launchInstaller(path string) error {
	return exec.Command("/usr/bin/open", "-a", "Installer", path).Run()
}
